import { describe, expect, it } from "vitest";

import { claimBodyFor, dataSpaceTypeOf, isDataSpace, summaryOf, type DataSpaceClaim } from "./meta";

/** A claim as the API server answers it: a Date creationTimestamp, unlike the
 * string one the fixtures elsewhere use. */
function claim(overrides: DataSpaceClaim = {}): DataSpaceClaim {
  return {
    metadata: {
      name: "data-7c91f2",
      namespace: "research-a",
      uid: "uid-1",
      creationTimestamp: new Date("2026-12-01T06:00:00Z"),
      labels: { "ai.cubestack.io/data-space": "true" },
      annotations: { "ai.cubestack.io/data-space-type": "container", "ai.cubestack.io/display-name": "实验数据" },
    },
    spec: { resources: { requests: { storage: "20Gi" } } },
    status: { phase: "Bound" },
    ...overrides,
  };
}

describe("isDataSpace", () => {
  it("accepts the managed marker", () => {
    expect(isDataSpace(claim())).toBe(true);
  });

  it("refuses a claim the platform did not mark", () => {
    // A workspace claim in the same namespace is a PVC with no label: it must
    // stay out of every data-space route.
    expect(isDataSpace({ metadata: { labels: {} } })).toBe(false);
    expect(isDataSpace({ metadata: { labels: { "ai.cubestack.io/data-space": "yes" } } })).toBe(false);
    expect(isDataSpace({})).toBe(false);
  });
});

describe("dataSpaceTypeOf", () => {
  it("reads the two known types", () => {
    expect(dataSpaceTypeOf(claim())).toBe("container");
    expect(dataSpaceTypeOf({ metadata: { annotations: { "ai.cubestack.io/data-space-type": "vm" } } })).toBe("vm");
  });

  it("answers null rather than guessing for a missing or illegal type", () => {
    // Guessing from the claim's name, or from the files' owner, is what the
    // design forbids: an unknown type is shown as unknown.
    expect(dataSpaceTypeOf({ metadata: { annotations: {} } })).toBeNull();
    expect(dataSpaceTypeOf({ metadata: { annotations: { "ai.cubestack.io/data-space-type": "Container" } } })).toBeNull();
    expect(dataSpaceTypeOf({ metadata: {} })).toBeNull();
  });
});

describe("summaryOf", () => {
  it("projects the fields the console shows", () => {
    expect(summaryOf(claim())).toEqual({
      name: "data-7c91f2",
      namespace: "research-a",
      uid: "uid-1",
      displayName: "实验数据",
      type: "container",
      requestedStorage: "20Gi",
      phase: "Bound",
      createdAt: "2026-12-01T06:00:00.000Z",
    });
  });

  it("falls back to the claim's name when the display name is absent or blank", () => {
    expect(summaryOf({ metadata: { name: "data-7c91f2", annotations: { "ai.cubestack.io/display-name": "  " } } }).displayName).toBe(
      "data-7c91f2",
    );
  });

  it("reads a string creationTimestamp too, and answers null for an unparseable one", () => {
    // The console must still list a claim the API server reported, even when the
    // time it carries cannot be read.
    expect(summaryOf({ metadata: { creationTimestamp: "2026-12-01T06:00:00Z" } }).createdAt).toBe("2026-12-01T06:00:00.000Z");
    expect(summaryOf({ metadata: { creationTimestamp: "not-a-date" } }).createdAt).toBeNull();
    expect(summaryOf({}).createdAt).toBeNull();
  });

  it("states nothing it did not read", () => {
    expect(summaryOf({})).toEqual({
      name: "",
      namespace: "",
      uid: "",
      displayName: "",
      type: null,
      requestedStorage: "",
      phase: null,
      createdAt: null,
    });
  });
});

describe("claimBodyFor", () => {
  it("writes the label and the two annotations the file service and IAM trust", () => {
    // The label and annotation names are load-bearing across components: the
    // file service filters on this label and maps the type to a file owner.
    expect(claimBodyFor({ namespace: "research-a", name: "data-7c91f2", displayName: "实验数据", capacity: "20Gi", type: "container" }))
      .toEqual({
        metadata: {
          name: "data-7c91f2",
          labels: { "ai.cubestack.io/data-space": "true" },
          annotations: {
            "ai.cubestack.io/data-space-type": "container",
            "ai.cubestack.io/display-name": "实验数据",
          },
        },
        spec: {
          storageClassName: "cephfs-ephemeral",
          accessModes: ["ReadWriteMany"],
          volumeMode: "Filesystem",
          resources: { requests: { storage: "20Gi" } },
        },
      });
  });

  it("writes no ownership label", () => {
    // project-id and owner-id carry an IAM principal id. This phase has no IAM,
    // so writing the login name there would be data the next phase must correct.
    const body = claimBodyFor({ namespace: "research-a", name: "n", displayName: "n", capacity: "1Gi", type: "vm" });
    expect(Object.keys(body.metadata.labels)).toEqual(["ai.cubestack.io/data-space"]);
    expect(body.metadata.annotations).not.toHaveProperty("ai.cubestack.io/owner-id");
    expect(body.metadata.annotations).not.toHaveProperty("ai.cubestack.io/project-id");
  });
});
