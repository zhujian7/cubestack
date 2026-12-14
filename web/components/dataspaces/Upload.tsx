"use client";

// The browser's upload half: pick files or a whole directory, watch them go up
// one at a time, and read what came of it.
//
// The state is a hook and the two things that show it are separate components on
// purpose: the buttons belong in the page's row of actions, and the report
// belongs under the breadcrumb, where a line of text is not mistaken for a
// control and does not reshape the header.

import { Box, Button, LinearProgress, Typography } from "@mui/material";
import { useRef, useState } from "react";

import { failureOf, failureText } from "@/lib/dataspaces/failure";
import { planDirectoryUpload, spaceWrites, type UploadOutcome } from "@/lib/dataspaces/mutations";
import { useI18n } from "@/lib/i18n";

/** The space root, as the file service names it. */
const ROOT = ".";

/** What a batch left behind once it stopped. */
interface Batch {
  ok: number;
  failed: UploadOutcome[];
  /** Files the queue never sent: the cancel stopped it, or cut one off. */
  pending: number;
  /** Directories the service would not make; their files are in `failed`. */
  dirsFailed: number;
}

interface Progress {
  done: number;
  total: number;
  current: string;
}

export interface UploadState {
  busy: boolean;
  progress: Progress | null;
  batch: Batch | null;
  /** Send a picked batch; resolves when it has stopped, done or cancelled. */
  start(files: File[]): Promise<void>;
  cancel(): void;
}

export interface UploadProps {
  namespace: string;
  name: string;
  /** The directory on screen: where everything picked here lands. */
  path: string;
  /** Called when a batch put at least one file in the space. */
  onUploaded: () => void;
}

export function useUpload({ namespace, name, path, onUploaded }: UploadProps): UploadState {
  const [progress, setProgress] = useState<Progress | null>(null);
  /** The last batch, and the directory it ran in: the report belongs where the
   * files landed, and the breadcrumb above it says which directory that is, so
   * a count from anywhere else must not appear under it. */
  const [report, setReport] = useState<{ path: string; batch: Batch } | null>(null);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<AbortController | null>(null);

  const start = async (chosen: File[]) => {
    if (busy || chosen.length === 0) return;

    // A picked path is relative to what was picked; the batch lands in the
    // directory the browser is on.
    const plan = planDirectoryUpload(chosen);
    const under = (relative: string) => (path === ROOT ? relative : `${path}/${relative}`);
    const items = plan.items.map((item) => ({ file: item.file, path: under(item.path) }));
    const run = spaceWrites(namespace, name);
    const stopped = new AbortController();
    cancel.current = stopped;

    setBusy(true);
    setReport(null);
    setProgress({ done: 0, total: items.length, current: items[0].path });
    try {
      const dirs = await run.makeDirectories(plan.directories.map(under));
      const outcomes = await run.upload(
        items,
        (done, total, current) => setProgress({ done, total, current }),
        stopped.signal,
      );
      const failed = outcomes.filter((outcome) => !outcome.ok);
      const ok = outcomes.length - failed.length;
      setReport({
        path,
        batch: { ok, failed, pending: items.length - outcomes.length, dirsFailed: dirs.failed.length },
      });
      if (ok > 0) onUploaded();
    } finally {
      setBusy(false);
      setProgress(null);
      cancel.current = null;
    }
  };

  return {
    busy,
    progress,
    batch: report?.path === path ? report.batch : null,
    start,
    cancel: () => cancel.current?.abort(),
  };
}

/** The two pickers and their buttons, for the page's row of actions. */
export function UploadButtons({ upload }: { upload: UploadState }) {
  const { t } = useI18n();
  const files = useRef<HTMLInputElement>(null);
  const directory = useRef<HTMLInputElement>(null);

  return (
    <>
      <Button
        variant="contained"
        disabled={upload.busy}
        onClick={() => files.current?.click()}
        data-od-id="dataspace-upload-files"
      >
        {t("ds.action.upload")}
      </Button>
      <Button
        variant="outlined"
        disabled={upload.busy}
        onClick={() => directory.current?.click()}
        data-od-id="dataspace-upload-directory"
      >
        {t("ds.action.uploadDir")}
      </Button>
      {upload.busy ? (
        <Button onClick={upload.cancel} data-od-id="dataspace-upload-cancel">
          {t("ds.action.cancel")}
        </Button>
      ) : null}

      {/* Hidden behind the buttons above. A directory pick is the same input
          with the browser's own directory attribute, and the relative paths it
          fills in are the whole of planDirectoryUpload. Each picker is emptied
          when its batch ends, so picking the same file twice fires a change. */}
      <input
        ref={files}
        type="file"
        multiple
        hidden
        data-od-id="dataspace-upload-input"
        onChange={(event) => {
          const input = event.currentTarget;
          void upload.start(Array.from(input.files ?? [])).then(() => {
            input.value = "";
          });
        }}
      />
      <input
        ref={directory}
        type="file"
        hidden
        data-od-id="dataspace-upload-dir-input"
        onChange={(event) => {
          const input = event.currentTarget;
          void upload.start(Array.from(input.files ?? [])).then(() => {
            input.value = "";
          });
        }}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />
    </>
  );
}

/** What the batch is doing, or did; nothing at all when there is no batch. */
export function UploadReport({ upload }: { upload: UploadState }) {
  const { t } = useI18n();
  const { progress, batch } = upload;
  if (!progress && !batch) return null;

  /** A refusal in the upload's own words. FILE_TOO_LARGE is the one code that
   * means two things — the preview's 1 MiB on the read path, the upload cap
   * here — so the code alone cannot say which sentence is true. */
  const reason = (outcome: UploadOutcome) => {
    const failure = failureOf(outcome.body, outcome.status);
    if (failure.service === "FILE_TOO_LARGE") return t("ds.upload.tooLarge");
    return failureText(t, failure);
  };

  return (
    <Box
      sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1, px: 1.5, py: 1 }}
      data-od-id="dataspace-upload-result"
    >
      {progress ? (
        <Box data-od-id="dataspace-upload-progress">
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {t("ds.upload.progress", { done: progress.done, total: progress.total, name: progress.current })}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={progress.total === 0 ? 0 : (progress.done / progress.total) * 100}
            sx={{ mt: 0.5 }}
          />
        </Box>
      ) : null}

      {batch ? (
        <>
          <Typography variant="body2">
            {t("ds.upload.counts", { ok: batch.ok, failed: batch.failed.length, pending: batch.pending })}
          </Typography>
          {batch.dirsFailed > 0 ? (
            <Typography variant="caption" sx={{ color: "text.secondary", display: "block" }} data-od-id="dataspace-upload-dirs-failed">
              {t("ds.upload.dirFailed", { count: batch.dirsFailed })}
            </Typography>
          ) : null}
          {batch.failed.length > 0 ? (
            <Box data-od-id="dataspace-upload-failures">
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {t("ds.upload.failed")}
              </Typography>
              {batch.failed.map((outcome) => (
                <Typography key={outcome.path} variant="caption" color="error" sx={{ display: "block" }}>
                  {outcome.path} — {reason(outcome)}
                </Typography>
              ))}
            </Box>
          ) : null}
        </>
      ) : null}
    </Box>
  );
}
