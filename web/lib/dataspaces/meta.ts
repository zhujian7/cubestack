// The metadata a data space is made of, in one place: its label, the two
// annotations the console reads and writes, and the projection from a claim to
// the summary the console shows.

import { DATA_SPACE_TYPES, type DataSpaceSummary, type DataSpaceType } from "./types";

/** Marks a PVC as a data space. Written here at creation; the file service and
 * the IAM reconciler trust the same label, and a claim without it is not a
 * space even when it sits in the same namespace. */
export const DATA_SPACE_LABEL = "ai.cubestack.io/data-space";

/** The use convention whose file owner the file service maps. Container and VM
 * spaces never mount each other's (design §5.4). */
export const DATA_SPACE_TYPE_ANNOTATION = "ai.cubestack.io/data-space-type";

/** What the console shows in place of the claim's name. */
export const DISPLAY_NAME_ANNOTATION = "ai.cubestack.io/display-name";

/** The only class a new space may use. Delete is what reclaims it with the
 * claim; a retained workspace keeps the claim, not the class. */
export const DATA_SPACE_STORAGE_CLASS = "cephfs-ephemeral";

/** The longest display name the console accepts, matching the settings page's
 * bound on branding text. */
export const DISPLAY_NAME_MAX = 64;

/**
 * The claim fields this module reads.
 *
 * Stated structurally rather than importing the client's generated model: the
 * payload crosses into the console and only these fields leave. `uid` is absent
 * on a claim that has been read but not yet registered by the API server.
 */
export interface DataSpaceClaim {
  metadata?: {
    name?: string;
    namespace?: string;
    uid?: string;
    creationTimestamp?: string | Date;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
  };
  spec?: {
    resources?: { requests?: { storage?: string } };
  };
  status?: { phase?: string };
}

/** Whether a claim carries the managed marker. */
export function isDataSpace(claim: DataSpaceClaim): boolean {
  return claim.metadata?.labels?.[DATA_SPACE_LABEL] === "true";
}

/** The space's type, or null when the annotation is absent or not in the enum.
 * Guessing from the claim's name or the files' owner is what the design forbids. */
export function dataSpaceTypeOf(claim: DataSpaceClaim): DataSpaceType | null {
  const raw = claim.metadata?.annotations?.[DATA_SPACE_TYPE_ANNOTATION];
  return DATA_SPACE_TYPES.includes(raw as DataSpaceType) ? (raw as DataSpaceType) : null;
}

/** A claim as the console lists it. */
export function summaryOf(claim: DataSpaceClaim): DataSpaceSummary {
  const meta = claim.metadata ?? {};
  const name = meta.name ?? "";
  const createdAt = meta.creationTimestamp ? new Date(meta.creationTimestamp) : null;
  return {
    name,
    namespace: meta.namespace ?? "",
    uid: meta.uid ?? "",
    displayName: (meta.annotations?.[DISPLAY_NAME_ANNOTATION] ?? "").trim() || name,
    type: dataSpaceTypeOf(claim),
    requestedStorage: claim.spec?.resources?.requests?.storage ?? "",
    phase: claim.status?.phase ?? null,
    // An invalid timestamp would throw here, and a claim the API server did
    // report must still be listed: it becomes "unknown" instead.
    createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toISOString() : null,
  };
}

/** What the create route needs to write a claim. */
export interface DataSpaceCreate {
  namespace: string;
  name: string;
  displayName: string;
  capacity: string;
  type: DataSpaceType;
}

/**
 * The claim body for a new space.
 *
 * The platform's ownership labels (`project-id`, `owner-id`) are deliberately
 * absent: they carry an IAM principal id, and this phase has no IAM to supply
 * one — writing the login name there would be data the reconciliation phase has
 * to correct rather than add.
 */
export function claimBodyFor(input: DataSpaceCreate) {
  return {
    metadata: {
      name: input.name,
      labels: { [DATA_SPACE_LABEL]: "true" },
      annotations: {
        [DATA_SPACE_TYPE_ANNOTATION]: input.type,
        [DISPLAY_NAME_ANNOTATION]: input.displayName,
      },
    },
    spec: {
      storageClassName: DATA_SPACE_STORAGE_CLASS,
      accessModes: ["ReadWriteMany"],
      volumeMode: "Filesystem",
      resources: { requests: { storage: input.capacity } },
    },
  };
}
