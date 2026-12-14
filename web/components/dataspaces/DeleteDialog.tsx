"use client";

// The dialog that deletes one entry: a file, an empty directory, or — with the
// box ticked — a directory and everything inside it.
//
// A recursive delete can stop partway, and the service marks that answer
// `partial` (design §8.2). It is not like the other refusals: the directory has
// already changed, so the browser is told to re-read it even though the answer
// was an error, and the user is told the listing is no longer trustworthy.

import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Typography,
} from "@mui/material";
import { useState } from "react";

import { failureOf, failureText } from "@/lib/dataspaces/failure";
import { spaceWrites } from "@/lib/dataspaces/mutations";
import { useI18n } from "@/lib/i18n";

export interface DeleteDialogProps {
  open: boolean;
  namespace: string;
  name: string;
  /** The entry, space-relative: what the service deletes. */
  entry: string;
  /** Its name, for the question. */
  entryName: string;
  /** Only a directory can hold anything, so only one offers recursion. */
  isDir: boolean;
  onCancel: () => void;
  /** Called when the entry is gone — or may be partly gone. */
  onChanged: () => void;
}

export function DeleteDialog({
  open,
  namespace,
  name,
  entry,
  entryName,
  isDir,
  onCancel,
  onChanged,
}: DeleteDialogProps) {
  const { t } = useI18n();
  const [recursive, setRecursive] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const close = () => {
    // Never remembered: the next delete starts from "just this one entry".
    setRecursive(false);
    setProblems([]);
    setBusy(false);
    onCancel();
  };

  const submit = async () => {
    setBusy(true);
    setProblems([]);
    const result = await spaceWrites(namespace, name).remove(entry, isDir && recursive);
    setBusy(false);
    if (result.ok) {
      onChanged();
      close();
      return;
    }
    const partial = (result.body as { partial?: unknown } | null)?.partial === true;
    if (partial) onChanged();
    const problems = [failureText(t, failureOf(result.body, result.status))];
    if (partial) problems.push(t("ds.delete.partial"));
    setProblems(problems);
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : close} maxWidth="xs" fullWidth>
      <DialogTitle>{t("ds.delete.title")}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1, pt: 1 }}>
          <Typography variant="body2">
            {t(isDir ? "ds.delete.confirmDir" : "ds.delete.confirmFile", { name: entryName })}
          </Typography>
          {isDir ? (
            <>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={recursive}
                    onChange={(event) => setRecursive(event.target.checked)}
                    disabled={busy}
                  />
                }
                label={t("ds.delete.recursive")}
                data-od-id="dataspace-delete-recursive"
              />
              <Typography variant="caption" sx={{ color: "text.secondary" }}>
                {t("ds.delete.recursiveHint")}
              </Typography>
            </>
          ) : null}
          {problems.map((problem) => (
            <Typography key={problem} color="error" variant="body2" data-od-id="dataspace-delete-error">
              {problem}
            </Typography>
          ))}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          {t("ds.action.cancel")}
        </Button>
        <Button
          onClick={submit}
          variant="contained"
          color="error"
          disabled={busy}
          data-od-id="dataspace-delete-submit"
        >
          {busy ? t("ds.delete.busy") : t("ds.action.delete")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
