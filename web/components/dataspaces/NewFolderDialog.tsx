"use client";

// The dialog that makes one directory in the directory on screen.
//
// One level is what the service makes per call (design §10.2), so the field
// takes a name and nothing else: a slash would name a level that does not exist
// yet, which is refused here rather than sent to be refused.

import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { useState } from "react";

import { failureOf, failureText } from "@/lib/dataspaces/failure";
import { spaceWrites } from "@/lib/dataspaces/mutations";
import { useI18n } from "@/lib/i18n";

/** The space root, as the file service names it. */
const ROOT = ".";

export interface NewFolderDialogProps {
  open: boolean;
  namespace: string;
  name: string;
  /** The directory the browser is on: where the new one is made. */
  path: string;
  onCancel: () => void;
  onCreated: () => void;
}

export function NewFolderDialog({ open, namespace, name, path, onCancel, onCreated }: NewFolderDialogProps) {
  const { t } = useI18n();
  const [folder, setFolder] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setFolder("");
    setError(null);
    setBusy(false);
    onCancel();
  };

  const submit = async () => {
    const wanted = folder.trim();
    if (!wanted || wanted.includes("/")) {
      setError(t("ds.folder.invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const target = path === ROOT ? wanted : `${path}/${wanted}`;
    const result = await spaceWrites(namespace, name).createDirectory(target);
    setBusy(false);
    if (!result.ok) {
      setError(failureText(t, failureOf(result.body, result.status)));
      return;
    }
    onCreated();
    close();
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : close} maxWidth="xs" fullWidth>
      <DialogTitle>{t("ds.folder.title")}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <TextField
            autoFocus
            label={t("ds.folder.name")}
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            disabled={busy}
            slotProps={{ htmlInput: { "data-od-id": "dataspace-folder-name" } }}
          />
          {error ? (
            <Typography color="error" variant="body2" data-od-id="dataspace-folder-error">
              {error}
            </Typography>
          ) : null}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          {t("ds.action.cancel")}
        </Button>
        <Button onClick={submit} variant="contained" disabled={busy} data-od-id="dataspace-folder-submit">
          {t("ds.action.create")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
