// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { authedRequest, bareGet } from "@/test/auth";

const { readNamespacedPersistentVolumeClaim } = vi.hoisted(() => ({
  readNamespacedPersistentVolumeClaim: vi.fn(),
}));

// The client is stubbed; isNotFound stays real, so the "no such claim" path is
// tested against the function the route calls.
vi.mock("@/lib/kubernetes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kubernetes")>()),
  getCoreClient: () => ({ readNamespacedPersistentVolumeClaim }),
}));

import { GET } from "./route";

const ctx = (namespace: string, name: string) => ({ params: Promise.resolve({ namespace, name }) });
const URL = "http://localhost/api/data-spaces/research-a/data-7c91f2/files?path=notes.txt&limit=50";
const SERVICE = "http://cubestack-api.cubestack-system.svc";

function claim(labels: Record<string, string> = { "ai.cubestack.io/data-space": "true" }) {
  return { metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels } };
}

function upstream(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 200, headers: { "content-type": "application/json" }, ...init });
}

/** The arguments of one call to the stubbed fetch. The stub takes no parameters
 * of its own — it answers by URL outer-scope — so the calls it records are typed
 * empty and it is the assertions that know the signature. */
function callArgs(fetch_: ReturnType<typeof vi.fn>, index = 0) {
  return fetch_.mock.calls[index] as unknown as [string, RequestInit?];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.CUBESTACK_FILE_API_URL;
  delete process.env.POD_NAMESPACE;
});

describe("GET /api/data-spaces/<namespace>/<name>/files", () => {
  it("forwards the caller's query and the claim's uid to the file service", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    const fetch_ = vi.fn(async () => upstream(JSON.stringify({ path: "notes.txt", entries: [], status: "complete" })));
    vi.stubGlobal("fetch", fetch_);

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));

    expect(fetch_).toHaveBeenCalledTimes(1);
    const [target, init] = callArgs(fetch_);
    // The path, the cursor and the page size are the file service's vocabulary;
    // the BFF hands them straight through rather than policing them a second time.
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/files?path=notes.txt&limit=50`);
    expect((init?.headers as Record<string, string>)["X-PVC-UID"]).toBe("uid-1");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ path: "notes.txt", entries: [], status: "complete" });
  });

  it("refuses a claim that is not a data space, without calling the service", async () => {
    // A route is a second way in: a workspace claim beside a real space must not
    // be servable just because its name was guessed.
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim({}));
    const fetch_ = vi.fn();
    vi.stubGlobal("fetch", fetch_);

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "spaceMissing", params: { name: "data-7c91f2" } });
    expect(fetch_).not.toHaveBeenCalled();
  });

  it("refuses a claim the API server does not have", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockRejectedValue(Object.assign(new Error("HTTP-Code: 404"), { code: 404 }));
    vi.stubGlobal("fetch", vi.fn());

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "spaceMissing", params: { name: "data-7c91f2" } });
  });

  it("passes the file service's own refusal through, code and status", async () => {
    // The console localizes ds.fs.<CODE>; swallowing the code would leave the
    // user with an HTTP number instead of the reason.
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => upstream(JSON.stringify({ code: "DATA_SPACE_DELETING", message: "data space is being deleted" }), { status: 409 })),
    );

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "DATA_SPACE_DELETING", message: "data space is being deleted" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("knows the difference between the service being down and the portal failing", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("ECONNREFUSED"))));

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "fileServiceUnavailable" });
  });

  it("derives the file service FQDN from POD_NAMESPACE when no override is set", async () => {
    process.env.POD_NAMESPACE = "cubestack-system";
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    const fetch_ = vi.fn(async () => upstream(JSON.stringify({ path: "notes.txt", entries: [], status: "complete" })));
    vi.stubGlobal("fetch", fetch_);

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));

    expect(fetch_).toHaveBeenCalledTimes(1);
    const [target] = callArgs(fetch_);
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/files?path=notes.txt&limit=50`);
    expect(res.status).toBe(200);
  });

  it("states that it has no file service, rather than answering an empty listing", async () => {
    // Without the URL there is nothing to ask. An empty listing would read as
    // "this directory is empty", which is a different and wrong fact.
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    const fetch_ = vi.fn();
    vi.stubGlobal("fetch", fetch_);

    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "fileServiceUnavailable" });
    expect(fetch_).not.toHaveBeenCalled();
  });

  it("refuses an illegal namespace or name before reading any claim", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    const res = await GET(await authedRequest({ method: "GET" }, URL), ctx("Research A", "data-7c91f2"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "requestInvalid" });
    expect(readNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });

  it("refuses an unauthenticated caller before any cluster call", async () => {
    const res = await GET(await bareGet(), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(401);
    expect(readNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });
});
