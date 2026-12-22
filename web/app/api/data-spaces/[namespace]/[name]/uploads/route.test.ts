// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { authedRequest, bareGet } from "@/test/auth";

const { readNamespacedPersistentVolumeClaim } = vi.hoisted(() => ({
  readNamespacedPersistentVolumeClaim: vi.fn(),
}));

vi.mock("@/lib/kubernetes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kubernetes")>()),
  getCoreClient: () => ({ readNamespacedPersistentVolumeClaim }),
}));

import { POST } from "./route";

const ctx = (namespace: string, name: string) => ({ params: Promise.resolve({ namespace, name }) });
// The console encodes the path, and the BFF forwards the query exactly as it
// arrived rather than re-encoding what the page already decided.
const URL = "http://localhost/api/data-spaces/research-a/data-7c91f2/uploads?path=notes%2Fhello.txt";
const SERVICE = "http://cubestack-api.cubestack-system.svc";

function claim(labels: Record<string, string> = { "ai.cubestack.io/data-space": "true" }) {
  return { metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels } };
}

function upstream(body: string, init: ResponseInit = {}) {
  return new Response(body, { status: 201, headers: { "content-type": "application/json" }, ...init });
}

function callArgs(fetch_: ReturnType<typeof vi.fn>, index = 0) {
  return fetch_.mock.calls[index] as unknown as [string, RequestInit & { duplex?: string }];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.CUBESTACK_FILE_API_URL;
  delete process.env.POD_NAMESPACE;
});

describe("POST /api/data-spaces/<namespace>/<name>/uploads", () => {
  it("forwards the request's own body stream, with the claim's uid", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    const fetch_ = vi.fn(async () => upstream(JSON.stringify({ path: "notes/hello.txt", size: 5 })));
    vi.stubGlobal("fetch", fetch_);

    const req = await authedRequest(
      { method: "POST", body: "hello", headers: { "content-type": "application/octet-stream" } },
      URL,
    );
    const res = await POST(req, ctx("research-a", "data-7c91f2"));

    expect(fetch_).toHaveBeenCalledTimes(1);
    const [target, init] = callArgs(fetch_);
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/uploads?path=notes%2Fhello.txt`);
    expect((init.headers as Record<string, string>)["X-PVC-UID"]).toBe("uid-1");
    // The body handed to the file service is the request's own object, not a
    // re-encoded copy: a gigabyte must not become a gigabyte of portal heap.
    expect(init.body).toBe(req.body);
    // Node's fetch requires this for a streamed body.
    expect(init.duplex).toBe("half");

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ path: "notes/hello.txt", size: 5 });
  });

  it("passes the file service's refusal through untouched", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    vi.stubGlobal("fetch", vi.fn(async () => upstream(JSON.stringify({ code: "FILE_ALREADY_EXISTS", message: "already exists" }), { status: 409 })));

    const res = await POST(await authedRequest({ method: "POST", body: "x" }, URL), ctx("research-a", "data-7c91f2"));

    expect(res.status).toBe(409);
    // The two vocabularies are the console's to tell apart; the BFF keeps the
    // file service's own code and message as they arrived.
    expect(await res.json()).toEqual({ code: "FILE_ALREADY_EXISTS", message: "already exists" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("refuses a claim that is not a data space, without calling the service", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim({}));
    const fetch_ = vi.fn();
    vi.stubGlobal("fetch", fetch_);

    const res = await POST(await authedRequest({ method: "POST", body: "x" }, URL), ctx("research-a", "data-7c91f2"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "spaceMissing", params: { name: "data-7c91f2" } });
    expect(fetch_).not.toHaveBeenCalled();
  });

  it("states that it has no file service rather than failing obscurely", async () => {
    readNamespacedPersistentVolumeClaim.mockResolvedValue(claim());
    const fetch_ = vi.fn();
    vi.stubGlobal("fetch", fetch_);

    const res = await POST(await authedRequest({ method: "POST", body: "x" }, URL), ctx("research-a", "data-7c91f2"));

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "fileServiceUnavailable" });
    expect(fetch_).not.toHaveBeenCalled();
  });

  it("refuses an unauthenticated caller before any cluster call", async () => {
    const res = await POST(await bareGet(), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(401);
    expect(readNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });
});
