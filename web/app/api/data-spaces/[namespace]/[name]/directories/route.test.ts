// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { authedRequest } from "@/test/auth";

const { readNamespacedPersistentVolumeClaim } = vi.hoisted(() => ({
  readNamespacedPersistentVolumeClaim: vi.fn(),
}));

vi.mock("@/lib/kubernetes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kubernetes")>()),
  getCoreClient: () => ({ readNamespacedPersistentVolumeClaim }),
}));

import { POST } from "./route";

const ctx = (namespace: string, name: string) => ({ params: Promise.resolve({ namespace, name }) });
const URL = "http://localhost/api/data-spaces/research-a/data-7c91f2/directories";
const SERVICE = "http://cubestack-api.cubestack-system.svc";

function callArgs(fetch_: ReturnType<typeof vi.fn>, index = 0) {
  return fetch_.mock.calls[index] as unknown as [string, RequestInit];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.CUBESTACK_FILE_API_URL;
  delete process.env.POD_NAMESPACE;
});

describe("POST /api/data-spaces/<namespace>/<name>/directories", () => {
  it("forwards the JSON body as JSON", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue({
      metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels: { "ai.cubestack.io/data-space": "true" } },
    });
    const fetch_ = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch_);

    const res = await POST(
      await authedRequest({ method: "POST", body: JSON.stringify({ path: "notes" }), headers: { "content-type": "application/json" } }, URL),
      ctx("research-a", "data-7c91f2"),
    );

    const [target, init] = callArgs(fetch_);
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/directories`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify({ path: "notes" }));
    expect(res.status).toBe(204);
  });

  it("passes a name that is taken by a file through as the conflict it is", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue({
      metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels: { "ai.cubestack.io/data-space": "true" } },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ code: "NOT_A_DIRECTORY", message: "not a directory" }), { status: 409, headers: { "content-type": "application/json" } })),
    );

    const res = await POST(
      await authedRequest({ method: "POST", body: JSON.stringify({ path: "notes.txt" }), headers: { "content-type": "application/json" } }, URL),
      ctx("research-a", "data-7c91f2"),
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "NOT_A_DIRECTORY", message: "not a directory" });
  });
});
