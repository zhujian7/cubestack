// Wire shapes shared by the data-space routes and the console components.
// Everything here crosses the BFF boundary, so it stays free of Kubernetes
// types: a component never sees a V1PersistentVolumeClaim.

/** The two kinds of data space. The type fixes the file owner the file service
 * maps (container → 1000:1000, vm → 107:107, design §5.4); it is never
 * something the console sends per request. */
export const DATA_SPACE_TYPES = ["container", "vm"] as const;
export type DataSpaceType = (typeof DATA_SPACE_TYPES)[number];

/** One managed PVC, projected for the console list. */
export interface DataSpaceSummary {
  name: string;
  namespace: string;
  /** The claim's metadata.uid: the console's space id, and what the file
   * service checks a request against. */
  uid: string;
  displayName: string;
  /** Null when the annotation is missing or not one of DATA_SPACE_TYPES. The
   * space is still listed (it carries the label); the console says its type is
   * unknown rather than guessing from the name or the files' owner. */
  type: DataSpaceType | null;
  /** spec.resources.requests.storage, verbatim ("20Gi"). */
  requestedStorage: string;
  /** status.phase — Bound once CSI has provisioned the volume. */
  phase: string | null;
  createdAt: string | null;
}

/** One directory entry, as the file service answers it. */
export interface FileEntry {
  name: string;
  isDir: boolean;
  /** Zero for a directory: the file service zeroes an inode's meaningless size. */
  size: number;
  modTime: string;
}

/** The file service's paging vocabulary, passed through unchanged. A listing
 * never fails for being large; a clipped window is this status, not an error. */
export const LISTING_STATUSES = ["complete", "more", "moreWindowLimited", "windowExhausted"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export interface FileListing {
  path: string;
  entries: FileEntry[];
  status: ListingStatus;
  /** Opaque; hand it back as `after` for the next page. Absent on a terminal page. */
  nextCursor: string | null;
}
