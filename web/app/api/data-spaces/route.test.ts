// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { authedRequest, bareGet } from "@/test/auth";

const { listNamespacedPersistentVolumeClaim, createNamespacedPersistentVolumeClaim } = vi.hoisted(() => ({
  listNamespacedPersistentVolumeClaim: vi.fn(),
  createNamespacedPersistentVolumeClaim: vi.fn(),
}));

// The clients are stubbed; isConflict and isNotFound stay real, so the conflict
// and 404 answers are tested against the functions the route actually calls.
vi.mock("@/lib/kubernetes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/kubernetes")>()),
  getCoreClient: () => ({ listNamespacedPersistentVolumeClaim, createNamespacedPersistentVolumeClaim }),
}));

import { GET, POST } from "./route";

const LIST_URL = "http://localhost/api/data-spaces?namespace=research-a";

/** A claim in the cluster, carrying the managed marker. */
function claim(overrides: Record<string, unknown> = {}) {
  return {
    metadata: {
      name: "data-7c91f2",
      namespace: "research-a",
      uid: "uid-1",
      creationTimestamp: "2026-12-01T06:00:00Z",
      labels: { "ai.cubestack.io/data-space": "true" },
      annotations: { "ai.cubestack.io/data-space-type": "container", "ai.cubestack.io/display-name": "实验数据" },
    },
    spec: { resources: { requests: { storage: "20Gi" } } },
    status: { phase: "Bound" },
    ...overrides,
  };
}

/** A failed k8s client call, as @kubernetes/client-node 2.x raises it. */
function httpError(code: number) {
  return Object.assign(new Error(`HTTP-Code: ${code}`), { code });
}

function post(body: unknown) {
  return authedRequest({ method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }, "http://localhost/api/data-spaces");
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/data-spaces", () => {
  it("lists the managed claims of the namespace, and only those", async () => {
    // The label is the whole of the filter: a workspace claim in the same
    // namespace is a PVC with no marker, and it must not be listed as a space.
    listNamespacedPersistentVolumeClaim.mockResolvedValue({ items: [claim()] });

    const res = await GET(await authedRequest({ method: "GET" }, LIST_URL), undefined);
    expect(res.status).toBe(200);
    expect(listNamespacedPersistentVolumeClaim).toHaveBeenCalledWith({
      namespace: "research-a",
      labelSelector: "ai.cubestack.io/data-space=true",
    });

    const body = (await res.json()) as { spaces: Array<Record<string, unknown>> };
    expect(body.spaces).toEqual([
      {
        name: "data-7c91f2",
        namespace: "research-a",
        uid: "uid-1",
        displayName: "实验数据",
        type: "container",
        requestedStorage: "20Gi",
        phase: "Bound",
        createdAt: "2026-12-01T06:00:00.000Z",
      },
    ]);
  });

  it("refuses a request that names no namespace or an illegal one", async () => {
    for (const url of ["http://localhost/api/data-spaces", "http://localhost/api/data-spaces?namespace=Research%20A"]) {
      const res = await GET(await authedRequest({ method: "GET" }, url), undefined);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "namespaceInvalid" });
    }
    expect(listNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });

  it("answers 404 when the namespace itself is gone", async () => {
    listNamespacedPersistentVolumeClaim.mockRejectedValue(httpError(404));
    const res = await GET(await authedRequest({ method: "GET" }, LIST_URL), undefined);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "namespaceUnknown", params: { namespace: "research-a" } });
  });

  it("refuses an unauthenticated caller before any cluster call", async () => {
    const res = await GET(await bareGet(), undefined);
    expect(res.status).toBe(401);
    expect(listNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });

  it("never caches a listing", async () => {
    listNamespacedPersistentVolumeClaim.mockResolvedValue({ items: [] });
    const res = await GET(await authedRequest({ method: "GET" }, LIST_URL), undefined);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("POST /api/data-spaces", () => {
  it("creates the claim the file service and the IAM reconciler expect", async () => {
    // The API server keeps what the client does not state — the uid above all,
    // which is what the file service checks a request against.
    createNamespacedPersistentVolumeClaim.mockImplementation(async (param: { body: { metadata: Record<string, unknown> } }) => ({
      ...claim(),
      metadata: { ...claim().metadata, ...param.body.metadata },
    }));

    const res = await POST(await post({ namespace: "research-a", name: "data-7c91f2", displayName: "实验数据", capacity: "20Gi", type: "vm" }), undefined);
    expect(res.status).toBe(201);

    const param = createNamespacedPersistentVolumeClaim.mock.calls[0][0] as { namespace: string; body: Record<string, unknown> };
    expect(param.namespace).toBe("research-a");
    expect(param.body).toEqual({
      metadata: {
        name: "data-7c91f2",
        labels: { "ai.cubestack.io/data-space": "true" },
        annotations: { "ai.cubestack.io/data-space-type": "vm", "ai.cubestack.io/display-name": "实验数据" },
      },
      spec: {
        storageClassName: "cephfs-ephemeral",
        accessModes: ["ReadWriteMany"],
        volumeMode: "Filesystem",
        resources: { requests: { storage: "20Gi" } },
      },
    });

    // The summary the console shows is the API server's own answer, so the uid
    // it will hand the file service is the real one from the first render.
    const body = (await res.json()) as { space?: Record<string, unknown> };
    expect(body.space?.uid).toBe("uid-1");
    expect(body.space?.type).toBe("vm");
  });

  it("refuses a body the form should never have submitted", async () => {
    const cases: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ namespace: "research-a", name: "Data", capacity: "20Gi", type: "container" }, { error: "nameInvalid" }],
      [{ namespace: "research-a", name: "data-1", capacity: "20 GB", type: "container" }, { error: "capacityInvalid" }],
      [{ namespace: "research-a", name: "data-1", capacity: "20Gi", type: "disk" }, { error: "typeInvalid", params: { types: "container / vm" } }],
    ];
    for (const [body, expected] of cases) {
      const res = await POST(await post(body), undefined);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual(expected);
    }
    expect(createNamespacedPersistentVolumeClaim).not.toHaveBeenCalled();
  });

  it("refuses to take over a name that is already there", async () => {
    // A space of the same name is a different space with its own uid: reusing it
    // silently would hand the user someone else's data.
    createNamespacedPersistentVolumeClaim.mockRejectedValue(httpError(409));
    const res = await POST(await post({ namespace: "research-a", name: "data-7c91f2", capacity: "20Gi", type: "container" }), undefined);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "nameTaken", params: { name: "data-7c91f2" } });
  });

  it("passes the API server's own reason back when the create fails", async () => {
    // A missing storage class or a quota the request exceeds is the useful
    // sentence here, and it is the API server's, not one this route invents.
    createNamespacedPersistentVolumeClaim.mockRejectedValue(new Error("no StorageClass named cephfs-ephemeral"));
    const res = await POST(await post({ namespace: "research-a", name: "data-7c91f2", capacity: "20Gi", type: "container" }), undefined);
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; params: Record<string, string> };
    expect(body.error).toBe("spaceCreateFailed");
    expect(body.params.reason).toContain("cephfs-ephemeral");
  });
});
