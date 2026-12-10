"use client";

// The dialog that creates a data space: a name, an optional display name, a
// capacity and the Container/VM type.
//
// It validates with the same functions the route uses (lib/dataspaces/validate),
// so the form refuses what the API would refuse rather than letting the user
// submit into an opaque 400.

import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from "@mui/material";
import { useState } from "react";

import { validationMessage, type ValidationErrorBody } from "@/lib/api-error";
import { apiFetch } from "@/lib/base-path";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { DISPLAY_NAME_MAX } from "@/lib/dataspaces/meta";
import { DATA_SPACE_TYPES, type DataSpaceType, type DataSpaceSummary } from "@/lib/dataspaces/types";
import { normalizeCreate } from "@/lib/dataspaces/validate";

/** The type labels, spelled out so a missing key is a type error rather than a
 * sentence that silently renders as its own key. */
const TYPE_KEY: Record<DataSpaceType, MessageKey> = {
  container: "ds.type.container",
  vm: "ds.type.vm",
};

export interface CreateSpaceDialogProps {
  open: boolean;
  /** The namespace the page is on: a space is created where it is listed. */
  namespace: string;
  onCancel: () => void;
  /** Called with the created space, so the list can add it without refetching. */
  onCreated: (space: DataSpaceSummary) => void;
}

export function CreateSpaceDialog({ open, namespace, onCancel, onCreated }: CreateSpaceDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [capacity, setCapacity] = useState("20Gi");
  const [type, setType] = useState<DataSpaceType>("container");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setName("");
    setDisplayName("");
    setCapacity("20Gi");
    setType("container");
    setError(null);
    setBusy(false);
    onCancel();
  };

  const submit = async () => {
    const parsed = normalizeCreate({ namespace, name, displayName, capacity, type });
    if ("failure" in parsed) {
      setError(validationMessage(t, { error: parsed.failure.code, params: parsed.failure.params }, 400, "ds"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch("/api/data-spaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.input),
      });
      const body: unknown = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(validationMessage(t, body as ValidationErrorBody, res.status, "ds"));
        return;
      }
      const created = (body as { space?: DataSpaceSummary }).space;
      if (created) onCreated(created);
      close();
    } catch {
      // The request itself failed: there is no body to read a code off.
      setError(t("ds.create.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : close} maxWidth="sm" fullWidth>
      <DialogTitle>{t("ds.create.title")}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
          <TextField
            autoFocus
            label={t("ds.create.name")}
            helperText={t("ds.create.nameHint")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            slotProps={{ htmlInput: { "data-od-id": "dataspace-name" } }}
          />
          <TextField
            label={t("ds.create.displayName")}
            helperText={t("ds.create.displayNameHint", { max: DISPLAY_NAME_MAX })}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            disabled={busy}
            slotProps={{ htmlInput: { maxLength: DISPLAY_NAME_MAX, "data-od-id": "dataspace-display-name" } }}
          />
          <TextField
            label={t("ds.create.capacity")}
            helperText={t("ds.create.capacityHint")}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            disabled={busy}
            slotProps={{ htmlInput: { "data-od-id": "dataspace-capacity" } }}
          />
          <FormControl>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {t("ds.create.typeHint")}
            </Typography>
            <RadioGroup
              row
              value={type}
              onChange={(e) => setType(e.target.value as DataSpaceType)}
            >
              {DATA_SPACE_TYPES.map((value) => (
                <FormControlLabel
                  key={value}
                  value={value}
                  disabled={busy}
                  control={<Radio />}
                  // The label is what ties the type to the file owner a mounted
                  // environment will see, which is the whole of the choice.
                  label={t(TYPE_KEY[value])}
                  data-od-id={`dataspace-type-${value}`}
                />
              ))}
            </RadioGroup>
          </FormControl>
          {error ? (
            <Typography color="error" variant="body2" data-od-id="dataspace-create-error">
              {error}
            </Typography>
          ) : null}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          {t("ds.create.cancel")}
        </Button>
        <Button onClick={submit} variant="contained" disabled={busy} data-od-id="dataspace-create-submit">
          {busy ? t("ds.create.creating") : t("ds.create.submit")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
