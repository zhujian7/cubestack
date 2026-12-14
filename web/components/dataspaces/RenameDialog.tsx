"use client";

// The dialog that renames one entry where it already is.
//
// A rename is within one directory (design §10.2), so the field takes a file
// name: a slash would name a move, which the service does not offer and this
// dialog does not promise. The name it has now is prefilled, because the usual
// rename is a small edit rather than a new name.

import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from "@mui/material";
import { useState } from "react";

import { failureOf, failureText } from "@/lib/dataspaces/failure";
import { spaceWrites } from "@/lib/dataspaces/mutations";
import { useI18n } from "@/lib/i18n";

export interface RenameDialogProps {
  open: boolean;
  namespace: string;
  name: string;
  /** The entry, space-relative: the path the service renames. */
  entry: string;
  /** Its current name, which is what the field opens on. */
  currentName: string;
  onCancel: () => void;
  onRenamed: () => void;
}

export function RenameDialog({ open, namespace, name, entry, currentName, onCancel, onRenamed }: RenameDialogProps) {
  const { t } = useI18n();
  const [wanted, setWanted] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setWanted(currentName);
    setError(null);
    setBusy(false);
    onCancel();
  };

  const submit = async () => {
    const next = wanted.trim();
    if (!next || next.includes("/")) {
      setError(t("ds.rename.invalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await spaceWrites(namespace, name).rename(entry, next);
    setBusy(false);
    if (!result.ok) {
      setError(failureText(t, failureOf(result.body, result.status)));
      return;
    }
    onRenamed();
    close();
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : close} maxWidth="xs" fullWidth>
      <DialogTitle>{t("ds.rename.title")}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <TextField
            autoFocus
            label={t("ds.rename.newName")}
            value={wanted}
            onChange={(event) => setWanted(event.target.value)}
            disabled={busy}
            slotProps={{ htmlInput: { "data-od-id": "dataspace-rename-name" } }}
          />
          {error ? (
            <Typography color="error" variant="body2" data-od-id="dataspace-rename-error">
              {error}
            </Typography>
          ) : null}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          {t("ds.action.cancel")}
        </Button>
        <Button onClick={submit} variant="contained" disabled={busy} data-od-id="dataspace-rename-submit">
          {t("ds.action.rename")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
