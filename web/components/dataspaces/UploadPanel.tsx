"use client";

// The browser's upload half: pick files or a whole directory, watch them go up
// one at a time, and see which ones did not make it.
//
// The panel holds no listing of its own. A batch that put something in the space
// says so, and the browser re-reads the directory — which is also how a file the
// service refused at the commit point gets its true answer (design §8.1).

import { Box, Button, LinearProgress, List, ListItem, ListItemText, Typography } from "@mui/material";
import { useRef, useState } from "react";

import { failureOf, failureText } from "@/lib/dataspaces/failure";
import { planDirectoryUpload, spaceUploads, type UploadOutcome } from "@/lib/dataspaces/mutations";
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

export interface UploadPanelProps {
  namespace: string;
  name: string;
  /** The directory on screen: where everything picked here lands. */
  path: string;
  /** Called when a batch put at least one file in the space. */
  onUploaded: () => void;
}

export function UploadPanel({ namespace, name, path, onUploaded }: UploadPanelProps) {
  const { t } = useI18n();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const directory = useRef<HTMLInputElement>(null);

  const start = async (picked: FileList | null) => {
    const chosen = picked ? Array.from(picked) : [];
    if (busy || chosen.length === 0) return;

    // A picked path is relative to what was picked; the batch lands in the
    // directory the browser is on.
    const plan = planDirectoryUpload(chosen);
    const under = (relative: string) => (path === ROOT ? relative : `${path}/${relative}`);
    const items = plan.items.map((item) => ({ file: item.file, path: under(item.path) }));
    const run = spaceUploads(namespace, name);
    const stopped = new AbortController();
    cancel.current = stopped;

    setBusy(true);
    setBatch(null);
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
      setBatch({ ok, failed, pending: items.length - outcomes.length, dirsFailed: dirs.failed.length });
      if (ok > 0) onUploaded();
    } finally {
      setBusy(false);
      setProgress(null);
      cancel.current = null;
      // So picking the same file twice in one visit still fires a change.
      if (files.current) files.current.value = "";
      if (directory.current) directory.current.value = "";
    }
  };

  /** A refusal in the upload's own words. FILE_TOO_LARGE is the one code that
   * means two things — the preview's 1 MiB on the read path, the upload cap
   * here — so the code alone cannot say which sentence is true. */
  const reason = (outcome: UploadOutcome) => {
    const failure = failureOf(outcome.body, outcome.status);
    if (failure.service === "FILE_TOO_LARGE") return t("ds.upload.tooLarge");
    return failureText(t, failure);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 240 }} data-od-id="dataspace-upload">
      <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Button
          variant="outlined"
          disabled={busy}
          onClick={() => files.current?.click()}
          data-od-id="dataspace-upload-files"
        >
          {t("ds.action.upload")}
        </Button>
        <Button
          variant="outlined"
          disabled={busy}
          onClick={() => directory.current?.click()}
          data-od-id="dataspace-upload-directory"
        >
          {t("ds.action.uploadDir")}
        </Button>
        {busy ? (
          <Button onClick={() => cancel.current?.abort()} data-od-id="dataspace-upload-cancel">
            {t("ds.action.cancel")}
          </Button>
        ) : null}
      </Box>

      {/* One picker each, hidden behind the buttons above. A directory pick is
          the same input with the browser's own directory attribute, and the
          relative paths it fills in are the whole of planDirectoryUpload. */}
      <input
        ref={files}
        type="file"
        multiple
        hidden
        data-od-id="dataspace-upload-input"
        onChange={(event) => void start(event.target.files)}
      />
      <input
        ref={directory}
        type="file"
        hidden
        data-od-id="dataspace-upload-dir-input"
        onChange={(event) => void start(event.target.files)}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />

      {progress ? (
        <Box data-od-id="dataspace-upload-progress">
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            {t("ds.upload.progress", { done: progress.done, total: progress.total, name: progress.current })}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={progress.total === 0 ? 0 : (progress.done / progress.total) * 100}
          />
        </Box>
      ) : null}

      {batch ? (
        <Box data-od-id="dataspace-upload-result">
          <Typography variant="body2">
            {t("ds.upload.counts", { ok: batch.ok, failed: batch.failed.length, pending: batch.pending })}
          </Typography>
          {batch.dirsFailed > 0 ? (
            <Typography variant="caption" sx={{ color: "text.secondary" }} data-od-id="dataspace-upload-dirs-failed">
              {t("ds.upload.dirFailed", { count: batch.dirsFailed })}
            </Typography>
          ) : null}
          {batch.failed.length > 0 ? (
            <Box data-od-id="dataspace-upload-failures">
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {t("ds.upload.failed")}
              </Typography>
              <List dense disablePadding>
                {batch.failed.map((outcome) => (
                  <ListItem key={outcome.path} disableGutters sx={{ display: "block" }}>
                    <ListItemText primary={outcome.path} secondary={reason(outcome)} />
                  </ListItem>
                ))}
              </List>
            </Box>
          ) : null}
        </Box>
      ) : null}
    </Box>
  );
}
