// The BFF's side of the file service: where it lives, how a request is
// addressed, and how a failure comes back.
//
// The BFF owns exactly one thing the file service cannot know: the claim's
// metadata.uid, which it must send as X-PVC-UID because a name can be reused by
// a recreated claim. Everything about paths — traversal, symlinks, the space's
// extent — belongs to the file service, so its query string is forwarded
// verbatim rather than second-guessed here.

import { getCoreClient, isNotFound } from "@/lib/kubernetes";

import { isDataSpace, type DataSpaceClaim } from "./meta";
import type { ValidationFailure } from "./validate";

/** Optional override; absent falls back to the in-cluster Service below. */
export const FILE_API_URL_ENV = "CUBESTACK_FILE_API_URL";
/** Pod namespace injected by the chart via the downward API. */
export const POD_NAMESPACE_ENV = "POD_NAMESPACE";

const FILE_SERVICE_NAME = "cubestack-api";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** The file service's base URL, or null when neither an override nor the
 * portal's namespace is known (which the console shows as a state rather than a
 * broken page). */
export function fileApiBaseUrl(): string | null {
  const url = (process.env[FILE_API_URL_ENV] ?? "").trim().replace(/\/+$/, "");
  if (url) return url;
  const namespace = (process.env[POD_NAMESPACE_ENV] ?? "").trim();
  return namespace ? `http://${FILE_SERVICE_NAME}.${namespace}.svc` : null;
}

/** The internal API prefix for one space (design §10.2). Both segments are
 * labels, but they still travel encoded: they are user-supplied strings. */
export function spacePath(namespace: string, name: string): string {
  return `/internal/v1/namespaces/${encodeURIComponent(namespace)}/pvcs/${encodeURIComponent(name)}`;
}

/** A refusal the console renders from its dictionaries (see lib/api-error.ts). */
export function refusal(failure: ValidationFailure, status: number): Response {
  return Response.json(
    failure.params ? { error: failure.code, params: failure.params } : { error: failure.code },
    { status, headers: NO_STORE },
  );
}

/**
 * The status a refusal code answers with. The console shows one sentence
 * whatever the number, but a wrong number misleads every other client (and the
 * logs), so the codes carry their own.
 */
export function statusForCode(code: string): number {
  switch (code) {
    case "spaceMissing":
      return 404;
    case "fileServiceUnavailable":
      return 503;
    case "spaceUnreadable":
      return 500;
    default:
      return 400;
  }
}

/** A managed claim this request may be served from. */
export type SpaceLookup = { ok: true; uid: string; claim: DataSpaceClaim } | { ok: false; failure: ValidationFailure };

/**
 * Read the claim behind a space, and refuse anything that is not one.
 *
 * Two reasons this is not optional: the UID header can only be filled from here,
 * and a claim without the managed label must not be served even when its name is
 * right — the console lists it from `/api/data-spaces`, and a route is a second
 * way in.
 */
export async function findSpace(namespace: string, name: string): Promise<SpaceLookup> {
  try {
    const claim = (await getCoreClient().readNamespacedPersistentVolumeClaim({ namespace, name })) as DataSpaceClaim;
    const uid = claim.metadata?.uid ?? "";
    if (!isDataSpace(claim) || !uid) {
      return { ok: false, failure: { code: "spaceMissing", params: { name } } };
    }
    return { ok: true, uid, claim };
  } catch (err) {
    // A missing claim and a claim that is not a space answer alike: which one it
    // is tells the caller whether the name exists, which is not theirs to learn.
    if (isNotFound(err)) return { ok: false, failure: { code: "spaceMissing", params: { name } } };
    console.error("Failed to read the data space:", err);
    return { ok: false, failure: { code: "spaceUnreadable", params: { name } } };
  }
}

/** The headers a file response carries across the BFF. Content-Length is kept:
 * a browser download shows progress from it, and the file service streams
 * exactly the bytes it declares. */
const PASSTHROUGH_HEADERS = ["content-type", "content-disposition", "content-length"] as const;

/**
 * One file request, forwarded to the file service.
 *
 * The upstream body is handed to the caller as a stream — a directory archive or
 * a large file is never buffered in the BFF. That is also why nothing here
 * imposes a deadline: a download is legitimately long-lived, and the file
 * service already bounds what it will serve.
 */
export async function requestFile(input: {
  kind: "files" | "preview" | "download";
  namespace: string;
  name: string;
  uid: string;
  query: string;
}): Promise<Response> {
  const base = fileApiBaseUrl();
  if (!base) return refusal({ code: "fileServiceUnavailable" }, 503);

  const target = `${base}${spacePath(input.namespace, input.name)}/${input.kind}${input.query ? `?${input.query}` : ""}`;
  let upstream: Response;
  try {
    upstream = await fetch(target, { headers: { "X-PVC-UID": input.uid }, cache: "no-store" });
  } catch (err) {
    // The service being down or unreachable is a state the console names, not a
    // 500 that reads as a portal fault.
    console.error("File service request failed:", err);
    return refusal({ code: "fileServiceUnavailable" }, 503);
  }

  const headers = new Headers(NO_STORE);
  for (const key of PASSTHROUGH_HEADERS) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}

/** The write endpoints the console's BFF proxies (design §10.2). */
export const WRITE_KINDS = ["uploads", "directories", "rename", "entry"] as const;
export type WriteKind = (typeof WRITE_KINDS)[number];

/**
 * One write request, forwarded to the file service.
 *
 * The status and the body come back as they arrived: telling the file service's
 * `{code,message}` from the BFF's own `{error,params}` is the console's job. An
 * upload's body is the caller's own stream — nothing here reads it, so a
 * gigabyte cannot become a gigabyte of portal heap.
 */
export async function requestWrite(input: {
  kind: WriteKind;
  method: "POST" | "DELETE";
  namespace: string;
  name: string;
  uid: string;
  /** The caller's query, forwarded verbatim: the file service polices it. */
  query: string;
  body?: BodyInit | null;
  contentType?: string;
}): Promise<Response> {
  const base = fileApiBaseUrl();
  if (!base) return refusal({ code: "fileServiceUnavailable" }, 503);

  const target = `${base}${spacePath(input.namespace, input.name)}/${input.kind}${input.query}`;
  const headers: Record<string, string> = { "X-PVC-UID": input.uid };
  if (input.contentType) headers["content-type"] = input.contentType;
  const init: RequestInit & { duplex?: "half" } = {
    method: input.method,
    headers,
    body: input.body,
    cache: "no-store",
  };
  if (input.kind === "uploads") {
    // Node's fetch requires this whenever the body is a stream.
    init.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, init);
  } catch (err) {
    console.error("File service write request failed:", err);
    return refusal({ code: "fileServiceUnavailable" }, 503);
  }

  const out = new Headers(NO_STORE);
  const contentType = upstream.headers.get("content-type");
  if (contentType) out.set("content-type", contentType);
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
