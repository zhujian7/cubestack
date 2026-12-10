"use client";

// The preview drawer: one text file's source, read through the BFF.
//
// Nothing is rendered as markup — the file service answers the source as
// text/plain by contract (design §8) — and a file it refuses (binary, or over
// the preview cap) says which, with the download offered in its place.

import { Box, Button, CircularProgress, Drawer, IconButton, Typography } from "@mui/material";
import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/base-path";
import { useI18n } from "@/lib/i18n";
import { failureOf, failureText, type SpaceFailure } from "@/lib/dataspaces/failure";

/** The drawer's one piece of state: which path the answer belongs to, so a slow
 * answer for the file the user just left is never shown under the new one. It
 * is also what makes "loading" derived rather than a second flag to keep in
 * step. */
type Preview = { path: string } & ({ ok: true; text: string } | { ok: false; failure: SpaceFailure });

export interface PreviewDrawerProps {
  open: boolean;
  namespace: string;
  name: string;
  /** The file's path inside the space; empty when nothing is selected. */
  path: string;
  /** The file's download URL, already carrying the deployment base path. */
  downloadHref: string;
  onClose: () => void;
}

export function PreviewDrawer({ open, namespace, name, path, downloadHref, onClose }: PreviewDrawerProps) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<Preview | null>(null);
  const loading = preview === null || preview.path !== path;

  useEffect(() => {
    if (!open || !path) return;
    let cancelled = false;
    const query = new URLSearchParams({ path });
    apiFetch(`/api/data-spaces/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/preview?${query}`)
      .then(async (res) => {
        if (res.ok) return { ok: true as const, text: await res.text() };
        return { ok: false as const, failure: failureOf(await res.json().catch(() => ({})), res.status) };
      })
      .then((result) => {
        if (!cancelled) setPreview({ path, ...result });
      })
      // Nothing answered, so there is no body to read a code off.
      .catch(() => {
        if (!cancelled) setPreview({ path, ok: false, failure: { status: 0 } });
      });
    return () => {
      cancelled = true;
    };
  }, [open, path, namespace, name]);

  return (
    <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: "100%", sm: 520 } } } }}>
      <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 1.5, height: "100%" }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <Typography variant="subtitle1" sx={{ flex: 1, wordBreak: "break-all" }}>
            {path}
          </Typography>
          <Button size="small" href={downloadHref} data-od-id="dataspace-preview-download">
            {t("ds.action.download")}
          </Button>
          <IconButton size="small" onClick={onClose} aria-label={t("ds.preview.close")} data-od-id="dataspace-preview-close">
            ✕
          </IconButton>
        </Box>

        {loading ? (
          <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
            <CircularProgress size={22} />
          </Box>
        ) : !preview.ok ? (
          <Typography color="error" variant="body2" data-od-id="dataspace-preview-error">
            {failureText(t, preview.failure)}
          </Typography>
        ) : (
          <Box
            component="pre"
            sx={{
              flex: 1,
              m: 0,
              p: 1.5,
              overflow: "auto",
              border: "1px solid",
              borderColor: "divider",
              borderRadius: 1,
              fontFamily: "monospace",
              fontSize: 12,
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
              bgcolor: "action.hover",
            }}
            data-od-id="dataspace-preview-body"
          >
            {preview.text}
          </Box>
        )}
      </Box>
    </Drawer>
  );
}
