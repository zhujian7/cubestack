"use client";

// 数据空间 — the list page's body: the namespace it is scoped to, the managed
// spaces in it, and the create entry.
//
// Everything comes from /api/data-spaces, which reads the claims in the cluster
// directly; the console never invents a space or a uid.

import {
  Box,
  Button,
  Chip,
  CircularProgress,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import Link from "next/link";
import { useEffect, useState } from "react";

import type { DataSpaceListResponse } from "@/app/api/data-spaces/route";
import type { NamespaceListResponse } from "@/app/api/namespaces/route";
import { validationMessage, type ValidationErrorBody } from "@/lib/api-error";
import { apiFetch } from "@/lib/base-path";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { formatAge } from "@/lib/dataspaces/format";
import type { DataSpaceType, DataSpaceSummary } from "@/lib/dataspaces/types";

import { CreateSpaceDialog } from "./CreateSpaceDialog";

/** The type chips, spelled out so a missing dictionary key is a type error. */
const TYPE_KEY: Record<DataSpaceType, MessageKey> = {
  container: "ds.type.container",
  vm: "ds.type.vm",
};

/** A refusal kept as its body rather than as a sentence: the state stays
 * locale-independent, so `t` is not a dependency of the fetch effects. */
interface Refusal {
  body: ValidationErrorBody;
  status: number;
}

/** One namespace's listing, tagged with the namespace it was read for. */
type Listing =
  | { namespace: string; ok: true; spaces: DataSpaceSummary[] }
  | { namespace: string; ok: false; body: ValidationErrorBody; status: number };

export function DataSpacesPage() {
  const { t } = useI18n();
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [namespace, setNamespace] = useState<string | null>(null);
  const [loadingNamespaces, setLoadingNamespaces] = useState(true);
  const [namespaceFailure, setNamespaceFailure] = useState<Refusal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  // The last listing, tagged with the namespace it belongs to: an answer for the
  // namespace the user just left is never shown under the new one, and "loading"
  // is derived from that tag rather than kept as a second flag.
  const [listing, setListing] = useState<Listing | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/namespaces")
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error("namespaces"), { body, status: res.status });
        return body as NamespaceListResponse;
      })
      .then((body) => {
        if (cancelled) return;
        setNamespaces(body.namespaces ?? []);
        setNamespace(body.default);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const shaped = err as { body?: ValidationErrorBody; status?: number };
        setNamespaceFailure({ body: shaped.body ?? { error: "namespaceListFailed" }, status: shaped.status ?? 500 });
      })
      .finally(() => {
        if (!cancelled) setLoadingNamespaces(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!namespace) return;
    let cancelled = false;
    apiFetch(`/api/data-spaces?namespace=${encodeURIComponent(namespace)}`)
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error("spaces"), { body, status: res.status });
        return body as DataSpaceListResponse;
      })
      .then((body) => {
        if (!cancelled) setListing({ namespace, ok: true, spaces: body.spaces ?? [] });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const shaped = err as { body?: ValidationErrorBody; status?: number };
        // A fetch that never answered has no body to read a code off.
        setListing({
          namespace,
          ok: false,
          body: shaped.body ?? { error: "spaceListFailed" },
          status: shaped.status ?? 500,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [namespace]);

  const loadingSpaces = namespace !== null && (listing === null || listing.namespace !== namespace);
  const spaces = listing?.ok ? listing.spaces : [];
  const listingFailure: Refusal | null =
    listing && !listing.ok && listing.namespace === namespace ? { body: listing.body, status: listing.status } : null;
  const failure = namespaceFailure ?? listingFailure;

  return (
    <Box sx={{ p: 3, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2, flexWrap: "wrap" }}>
        <Box sx={{ flex: 1, minWidth: 260 }}>
          <Typography variant="h5">{t("ds.title")}</Typography>
          <Typography variant="body2" sx={{ color: "text.secondary", mt: 0.5 }}>
            {t("ds.subtitle")}
          </Typography>
        </Box>
        <Select
          size="small"
          value={namespace ?? ""}
          onChange={(e) => setNamespace(e.target.value)}
          disabled={loadingNamespaces || namespaces.length === 0}
          displayEmpty
          data-od-id="dataspace-namespace"
          sx={{ minWidth: 200 }}
        >
          {namespaces.length === 0 ? <MenuItem value="">{t("ds.namespaceNone")}</MenuItem> : null}
          {namespaces.map((ns) => (
            <MenuItem key={ns} value={ns}>
              {ns}
            </MenuItem>
          ))}
        </Select>
        <Button variant="contained" onClick={() => setDialogOpen(true)} disabled={!namespace} data-od-id="dataspace-new">
          {t("ds.new")}
        </Button>
      </Box>

      {loadingNamespaces || loadingSpaces ? (
        <Box sx={{ display: "flex", justifyContent: "center", p: 4 }}>
          <CircularProgress size={28} />
        </Box>
      ) : failure ? (
        <Box sx={{ p: 3, border: "1px solid", borderColor: "divider", borderRadius: 1 }} data-od-id="dataspace-error">
          <Typography color="error" variant="body2">
            {validationMessage(t, failure.body, failure.status, "ds")}
          </Typography>
        </Box>
      ) : spaces.length === 0 ? (
        <Box
          sx={{ p: 4, textAlign: "center", border: "1px dashed", borderColor: "divider", borderRadius: 1 }}
          data-od-id="dataspace-empty"
        >
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {t("ds.empty")}
          </Typography>
        </Box>
      ) : (
        <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
          <Table size="small" data-od-id="dataspace-table">
            <TableHead>
              <TableRow>
                <TableCell>{t("ds.col.name")}</TableCell>
                <TableCell>{t("ds.col.type")}</TableCell>
                <TableCell>{t("ds.col.capacity")}</TableCell>
                <TableCell>{t("ds.col.status")}</TableCell>
                <TableCell>{t("ds.col.age")}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {spaces.map((space) => (
                <TableRow key={space.uid || `${space.namespace}/${space.name}`} hover data-od-id={`dataspace-row-${space.name}`}>
                  <TableCell>
                    <Link href={`/data-spaces/${space.namespace}/${space.name}`} style={{ textDecoration: "none" }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {space.displayName}
                      </Typography>
                      <Typography variant="caption" sx={{ color: "text.secondary" }}>
                        {space.name}
                      </Typography>
                    </Link>
                  </TableCell>
                  <TableCell>
                    {/* An unknown type is shown as unknown: the console must not
                        guess a file owner for a claim that never stated one. */}
                    <Chip size="small" label={space.type ? t(TYPE_KEY[space.type]) : t("ds.type.unknown")} variant="outlined" />
                  </TableCell>
                  <TableCell>{space.requestedStorage || "—"}</TableCell>
                  <TableCell>{space.phase ?? "—"}</TableCell>
                  <TableCell>{formatAge(space.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {namespace ? (
        <CreateSpaceDialog
          open={dialogOpen}
          namespace={namespace}
          onCancel={() => setDialogOpen(false)}
          onCreated={(created) =>
            setListing((current) =>
              current?.ok && current.namespace === namespace ? { ...current, spaces: [...current.spaces, created] } : current,
            )
          }
        />
      ) : null}
    </Box>
  );
}
