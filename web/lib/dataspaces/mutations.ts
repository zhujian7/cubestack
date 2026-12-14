// The browser's half of the write path: planning a directory upload, and
// running it one file at a time.
//
// Everything here addresses the console's own routes (lib/base-path), never the
// file service — the BFF is the only side that knows the claim's UID. Serial by
// design: a page uploads one file at a time (design §1), and a directory upload
// is that same queue with the directories made first.

import { apiFetch } from "@/lib/base-path";

/** One file to send, and where in the space it belongs. */
export interface UploadItem {
  readonly file: File;
  /** Space-relative, the file's own name included. */
  readonly path: string;
}

/** What became of one file. `body` is the refusal as it arrived, so the caller
 * can read the file service's own code off it. */
export interface UploadOutcome {
  path: string;
  ok: boolean;
  status: number;
  body: unknown;
}

export interface DirectoryResult {
  /** How many the service accepted; a directory that was already there counts,
   * because the service answers one the same way (design §8.2). */
  created: number;
  failed: string[];
}

export interface UploadRun {
  /** One level per call, parents before children. */
  makeDirectories(paths: string[]): Promise<DirectoryResult>;
  /** Serial; a cancel stops the queue and keeps what was already sent. */
  upload(
    items: UploadItem[],
    onProgress: (done: number, total: number, current: string) => void,
    signal: AbortSignal,
  ): Promise<UploadOutcome[]>;
}

/** Shallowest first: a directory is made one level per call, so its parent has
 * to exist before it does. */
function byDepth(a: string, b: string): number {
  return a.split("/").length - b.split("/").length;
}

/**
 * The directories a picked tree needs, and the files to send afterwards.
 *
 * A directory pick hands over a flat list of files, each carrying its path
 * inside the picked directory. No empty directory ever appears in that list,
 * which is the one case the design leaves to the "new directory" button.
 */
export function planDirectoryUpload(files: File[]): { directories: string[]; items: UploadItem[] } {
  const directories = new Set<string>();
  const items: UploadItem[] = [];
  for (const file of files) {
    const path = (file.webkitRelativePath || file.name).replace(/^\/+/, "");
    if (!path) continue;
    const segments = path.split("/");
    segments.pop();
    let parent = "";
    for (const segment of segments) {
      parent = parent ? `${parent}/${segment}` : segment;
      directories.add(parent);
    }
    items.push({ file, path });
  }
  return { directories: [...directories].sort(byDepth), items };
}

/** The write calls this page makes on one space. */
export function spaceUploads(namespace: string, name: string): UploadRun {
  const base = `/api/data-spaces/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;

  async function send(item: UploadItem, signal: AbortSignal): Promise<UploadOutcome | null> {
    try {
      const res = await apiFetch(`${base}/uploads?path=${encodeURIComponent(item.path)}`, {
        method: "POST",
        body: item.file,
        signal,
      });
      const body: unknown = await res.json().catch(() => ({}));
      return { path: item.path, ok: res.ok, status: res.status, body };
    } catch {
      // A cancel is the caller's own doing and says nothing about the file, so
      // it is reported as unsent. Anything else is this file's failure, and the
      // queue moves on to the next one.
      if (signal.aborted) return null;
      return { path: item.path, ok: false, status: 0, body: null };
    }
  }

  return {
    async makeDirectories(paths) {
      const result: DirectoryResult = { created: 0, failed: [] };
      for (const path of [...new Set(paths)].sort(byDepth)) {
        // A directory that could not be asked for is one that will not exist,
        // and the files under it are about to say so anyway.
        const res = await apiFetch(`${base}/directories`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path }),
        }).catch(() => null);
        if (res?.ok) result.created += 1;
        else result.failed.push(path);
      }
      return result;
    },

    async upload(items, onProgress, signal) {
      const outcomes: UploadOutcome[] = [];
      for (const item of items) {
        if (signal.aborted) break;
        onProgress(outcomes.length, items.length, item.path);
        const outcome = await send(item, signal);
        if (!outcome) break;
        outcomes.push(outcome);
      }
      return outcomes;
    },
  };
}
