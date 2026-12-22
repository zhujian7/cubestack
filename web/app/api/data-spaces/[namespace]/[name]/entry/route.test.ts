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

import { DELETE } from "./route";

const ctx = (namespace: string, name: string) => ({ params: Promise.resolve({ namespace, name }) });
const URL = "http://localhost/api/data-spaces/research-a/data-7c91f2/entry?path=notes&recursive=true";
const SERVICE = "http://cubestack-api.cubestack-system.svc";

function managed() {
  return { metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels: { "ai.cubestack.io/data-space": "true" } } };
}

function callArgs(fetch_: ReturnType<typeof vi.fn>, index = 0) {
  return fetch_.mock.calls[index] as unknown as [string, RequestInit];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.CUBESTACK_FILE_API_URL;
  delete process.env.POD_NAMESPACE;
});

describe("DELETE /api/data-spaces/<namespace>/<name>/entry", () => {
  it("forwards the query and sends no body", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(managed());
    const fetch_ = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch_);

    const res = await DELETE(await authedRequest({ method: "DELETE" }, URL), ctx("research-a", "data-7c91f2"));

    const [target, init] = callArgs(fetch_);
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/entry?path=notes&recursive=true`);
    expect(init.method).toBe("DELETE");
    expect(init.body).toBeUndefined();
    expect(res.status).toBe(204);
  });

  it("keeps partial in a bounded recursive delete's refusal", async () => {
    // The console renders "it failed and it removed some of it" from this flag;
    // dropping it here would turn a partial delete into a plain failure.
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue(managed());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ code: "DIRECTORY_LIMIT_EXCEEDED", message: "too many entries", partial: true }), {
          status: 422,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    const res = await DELETE(await authedRequest({ method: "DELETE" }, URL), ctx("research-a", "data-7c91f2"));

    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ code: "DIRECTORY_LIMIT_EXCEEDED", message: "too many entries", partial: true });
  });

  it("refuses an unauthenticated caller before any cluster call", async () => {
    const res = await DELETE(await bareGet(), ctx("research-a", "data-7c91f2"));
    expect(res.status).toBe(401);
    expect(readNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });
});
