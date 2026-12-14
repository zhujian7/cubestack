// The file service's routes differ only in which endpoint they address and what
// they answer. They share every check that matters — session, claim identity,
// managed label — so each handler is built once here and every route file stays
// an export.

import { withAuth } from "@/lib/auth/guard";

import { findSpace, refusal, requestFile, requestWrite, statusForCode, type WriteKind } from "./fileapi";
import { isDnsLabel } from "./validate";

type SpaceCtx = { params: Promise<{ namespace: string; name: string }> };

/** The route handler for one file service endpoint. */
export function fileRoute(kind: "files" | "preview" | "download") {
  return withAuth<SpaceCtx>(async (req, _session, ctx) => {
    const { namespace, name } = await ctx.params;
    if (!isDnsLabel(namespace) || !isDnsLabel(name)) return refusal({ code: "requestInvalid" }, 400);

    const space = await findSpace(namespace, name);
    if (!space.ok) return refusal(space.failure, statusForCode(space.failure.code));

    // The caller's query goes through untouched: `path`, `after` and `limit` are
    // the file service's vocabulary, and it is the one that polices them.
    return requestFile({ kind, namespace, name, uid: space.uid, query: new URL(req.url).search.slice(1) });
  });
}

/**
 * The route handler for one write endpoint. Same checks as the reads, and one
 * extra decision: an upload's body is handed over as the request's own stream,
 * while the JSON endpoints are small and are read whole.
 */
export function writeRoute(kind: WriteKind, method: "POST" | "DELETE") {
  return withAuth<SpaceCtx>(async (req, _session, ctx) => {
    const { namespace, name } = await ctx.params;
    if (!isDnsLabel(namespace) || !isDnsLabel(name)) return refusal({ code: "requestInvalid" }, 400);

    const space = await findSpace(namespace, name);
    if (!space.ok) return refusal(space.failure, statusForCode(space.failure.code));

    const input = {
      kind,
      method,
      namespace,
      name,
      uid: space.uid,
      query: new URL(req.url).search,
    } as const;

    if (kind === "uploads") {
      return requestWrite({
        ...input,
        body: req.body,
        contentType: req.headers.get("content-type") ?? "application/octet-stream",
      });
    }
    if (kind === "entry") return requestWrite(input);
    return requestWrite({ ...input, body: await req.text(), contentType: "application/json" });
  });
}
