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
const URL = "http://localhost/api/data-spaces/research-a/data-7c91f2/rename";
const SERVICE = "http://cubestack-api.cubestack-system.svc";
const BODY = JSON.stringify({ path: "notes/hello.txt", newName: "hello-v2.txt" });

function callArgs(fetch_: ReturnType<typeof vi.fn>, index = 0) {
  return fetch_.mock.calls[index] as unknown as [string, RequestInit];
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  delete process.env.CUBESTACK_FILE_API_URL;
  delete process.env.POD_NAMESPACE;
});

describe("POST /api/data-spaces/<namespace>/<name>/rename", () => {
  it("forwards the body as the file service's rename contract", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue({
      metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels: { "ai.cubestack.io/data-space": "true" } },
    });
    const fetch_ = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch_);

    const res = await POST(
      await authedRequest({ method: "POST", body: BODY, headers: { "content-type": "application/json" } }, URL),
      ctx("research-a", "data-7c91f2"),
    );

    const [target, init] = callArgs(fetch_);
    expect(target).toBe(`${SERVICE}/internal/v1/namespaces/research-a/pvcs/data-7c91f2/rename`);
    expect(init.body).toBe(BODY);
    expect(res.status).toBe(204);
  });

  it("keeps the refusal of a name that is already taken", async () => {
    process.env.CUBESTACK_FILE_API_URL = SERVICE;
    readNamespacedPersistentVolumeClaim.mockResolvedValue({
      metadata: { name: "data-7c91f2", namespace: "research-a", uid: "uid-1", labels: { "ai.cubestack.io/data-space": "true" } },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ code: "FILE_ALREADY_EXISTS", message: "already exists" }), { status: 409, headers: { "content-type": "application/json" } })),
    );

    const res = await POST(
      await authedRequest({ method: "POST", body: BODY, headers: { "content-type": "application/json" } }, URL),
      ctx("research-a", "data-7c91f2"),
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ code: "FILE_ALREADY_EXISTS", message: "already exists" });
  });
});
