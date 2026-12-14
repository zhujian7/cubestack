"use client";

// The space's browser: the directory at `?path=`, the entries in it, and the
// way into a subdirectory or a file's preview.
//
// The URL is the single source of truth for the path: a directory link is an
// href (so it opens in a new tab and survives a reload), and the component
// re-reads the search param rather than mirroring it into state. The listing
// itself comes from the file service through the BFF; nothing here reads the
// cluster.

import {
  Box,
  Breadcrumbs,
  Button,
  Chip,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { apiFetch, withBasePath } from "@/lib/base-path";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { failureOf, failureText, type SpaceFailure } from "@/lib/dataspaces/failure";
import { formatAge, formatBytes } from "@/lib/dataspaces/format";
import type { DataSpaceSummary, DataSpaceType, FileEntry, FileListing, ListingStatus } from "@/lib/dataspaces/types";

import { DeleteDialog } from "./DeleteDialog";
import { NewFolderDialog } from "./NewFolderDialog";
import { PreviewDrawer } from "./PreviewDrawer";
import { RenameDialog } from "./RenameDialog";
import { UploadButtons, UploadReport, useUpload } from "./Upload";

/** The space root, as the file service names it. */
const ROOT = ".";

/** The type chips, spelled out so a missing dictionary key is a type error. */
const TYPE_KEY: Record<DataSpaceType, MessageKey> = {
  container: "ds.type.container",
  vm: "ds.type.vm",
};

/** What one directory page produced, tagged with the path it belongs to so a
 * answer for the directory the user just left cannot be shown in the new one.
 * Tagging it is also what makes "loading" derived instead of a second flag. */
type Listing =
  | { path: string; ok: true; entries: FileEntry[]; cursor: string | null; status: ListingStatus }
  | { path: string; ok: false; failure: SpaceFailure };

function segmentsOf(path: string): string[] {
  return path === ROOT ? [] : path.split("/").filter(Boolean);
}

function joinPath(parent: string, name: string): string {
  return parent === ROOT ? name : `${parent}/${name}`;
}

/** The href for a directory: an href rather than a click handler keeps the page
 * linkable and the browser's own new-tab behaviour intact. */
function linkTo(pathname: string, path: string): string {
  return path === ROOT ? pathname : `${pathname}?path=${encodeURIComponent(path)}`;
}

export interface FileBrowserProps {
  namespace: string;
  name: string;
}

export function FileBrowser({ namespace, name }: FileBrowserProps) {
  const { t } = useI18n();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const path = searchParams.get("path")?.trim() || ROOT;

  const [listing, setListing] = useState<Listing | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [space, setSpace] = useState<DataSpaceSummary | null>(null);
  /** Bumped by a write that changed the directory, to re-read it. */
  const [revision, setRevision] = useState(0);
  const [newFolder, setNewFolder] = useState(false);
  /** The entry a rename is open on: its space-relative path and its name. */
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null);
  /** The entry a delete is open on; only a directory can hold anything. */
  const [deleting, setDeleting] = useState<{ path: string; name: string; isDir: boolean } | null>(null);

  const upload = useUpload({
    namespace,
    name,
    path,
    onUploaded: () => setRevision((count) => count + 1),
  });

  const base = `/api/data-spaces/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
  const downloadHref = (target: string) => withBasePath(`${base}/download?path=${encodeURIComponent(target)}`);

  useEffect(() => {
    let cancelled = false;
    // The header is decoration: a failure here leaves the namespace and name on
    // screen rather than blocking the directory the user came for.
    apiFetch(base)
      .then(async (res) => (res.ok ? ((await res.json()) as { space?: DataSpaceSummary }) : null))
      .then((body) => {
        if (!cancelled && body?.space) setSpace(body.space);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [base]);

  const fetchPage = useCallback(
    async (target: string, after: string | null) => {
      const query = new URLSearchParams({ path: target });
      if (after) query.set("after", after);
      try {
        const res = await apiFetch(`${base}/files?${query}`);
        const body: unknown = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false as const, failure: failureOf(body, res.status) };
        return { ok: true as const, listing: body as FileListing };
      } catch {
        // Nothing answered, so there is no body to read a code off.
        return { ok: false as const, failure: { status: 0 } as SpaceFailure };
      }
    },
    [base],
  );

  useEffect(() => {
    let cancelled = false;
    void fetchPage(path, null)
      .then((result) => {
        if (cancelled) return;
        setListing(
          result.ok
            ? { path, ok: true, entries: result.listing.entries, cursor: result.listing.nextCursor ?? null, status: result.listing.status }
            : { path, ...result },
        );
      })
      .catch(() => {
        if (!cancelled) setListing({ path, ok: false, failure: { status: 0 } });
      });
    return () => {
      cancelled = true;
    };
  }, [path, fetchPage, revision]);

  const loadMore = async () => {
    if (!listing?.ok || !listing.cursor) return;
    setLoadingMore(true);
    const result = await fetchPage(path, listing.cursor);
    if (result.ok) {
      // Pages are appended: a name cursor means a later page never repeats one.
      setListing({
        path,
        ok: true,
        entries: [...listing.entries, ...result.listing.entries],
        cursor: result.listing.nextCursor ?? null,
        status: result.listing.status,
      });
    } else {
      setListing({ path, ...result });
    }
    setLoadingMore(false);
  };

  const segments = segmentsOf(path);
  const loading = listing === null || listing.path !== path;

  const directory = () => {
    if (loading || !listing.ok) return null;
    if (listing.entries.length === 0) {
      return (
        <Box
          sx={{ p: 4, textAlign: "center", border: "1px dashed", borderColor: "divider", borderRadius: 1 }}
          data-od-id="dataspace-browse-empty"
        >
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {t("ds.browse.empty")}
          </Typography>
        </Box>
      );
    }
    return (
      <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
        <Table size="small" data-od-id="dataspace-file-table">
          <TableHead>
            <TableRow>
              {/* The name takes whatever is left; the three narrow columns are
                  sized to their contents, so the row's actions sit in one block
                  at the right rather than floating in the middle of a gap. */}
              <TableCell sx={{ width: "100%" }}>{t("ds.col.name")}</TableCell>
              <TableCell align="right" sx={{ whiteSpace: "nowrap", width: "1%" }}>
                {t("ds.col.size")}
              </TableCell>
              <TableCell align="right" sx={{ whiteSpace: "nowrap", width: "1%" }}>
                {t("ds.col.modified")}
              </TableCell>
              <TableCell align="right" sx={{ whiteSpace: "nowrap", width: "1%" }}>
                {t("ds.col.actions")}
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {listing.entries.map((entry) => {
              const target = joinPath(path, entry.name);
              return (
                <TableRow key={entry.name} hover data-od-id={`file-row-${entry.name}`}>
                  <TableCell>
                    {entry.isDir ? (
                      <Link href={linkTo(pathname, target)} style={{ textDecoration: "none" }}>
                        <Typography variant="body2" component="span" data-od-id={`file-enter-${entry.name}`}>
                          📁 {entry.name}
                        </Typography>
                      </Link>
                    ) : (
                      <Typography
                        variant="body2"
                        component="span"
                        onClick={() => setPreview(target)}
                        sx={{ cursor: "pointer" }}
                        data-od-id={`file-preview-${entry.name}`}
                      >
                        📄 {entry.name}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    {entry.isDir ? "—" : formatBytes(entry.size)}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    {formatAge(entry.modTime)}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                    <Button size="small" href={downloadHref(target)} data-od-id={`file-download-${entry.name}`}>
                      {t("ds.action.download")}
                    </Button>
                    <Button size="small" onClick={() => setRenaming({ path: target, name: entry.name })} data-od-id={`file-rename-${entry.name}`}>
                      {t("ds.action.rename")}
                    </Button>
                    <Button
                      size="small"
                      color="error"
                      onClick={() => setDeleting({ path: target, name: entry.name, isDir: entry.isDir })}
                      data-od-id={`file-delete-${entry.name}`}
                    >
                      {t("ds.action.delete")}
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    );
  };

  return (
    <Box sx={{ p: 3, display: "flex", flexDirection: "column", gap: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        <Box sx={{ flex: 1, minWidth: 260 }}>
          <Typography variant="h5" data-od-id="dataspace-browse-title">
            {space?.displayName ?? name}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5, flexWrap: "wrap" }}>
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {namespace}/{name}
            </Typography>
            {space?.type ? <Chip size="small" variant="outlined" label={t(TYPE_KEY[space.type])} /> : null}
            {space?.requestedStorage ? <Chip size="small" variant="outlined" label={space.requestedStorage} /> : null}
            {space?.phase ? <Chip size="small" variant="outlined" label={space.phase} /> : null}
          </Box>
        </Box>
        {/* One row of actions: the three that change this directory, then the
            one that hands the whole of it over as an archive. */}
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Button variant="outlined" onClick={() => setNewFolder(true)} data-od-id="dataspace-new-folder">
            {t("ds.action.newFolder")}
          </Button>
          <UploadButtons upload={upload} />
          <Button variant="outlined" href={downloadHref(path)} sx={{ ml: 1 }} data-od-id="dataspace-download-dir">
            {t("ds.browse.downloadDir")}
          </Button>
        </Box>
      </Box>

      <Breadcrumbs separator="/" data-od-id="dataspace-breadcrumb">
        <Link href={linkTo(pathname, ROOT)} style={{ textDecoration: "none" }}>
          <Typography variant="body2" component="span">
            {space?.displayName ?? name}
          </Typography>
        </Link>
        {segments.map((segment, index) => {
          const target = segments.slice(0, index + 1).join("/");
          return index === segments.length - 1 ? (
            <Typography key={target} variant="body2" color="text.primary">
              {segment}
            </Typography>
          ) : (
            <Link key={target} href={linkTo(pathname, target)} style={{ textDecoration: "none" }}>
              <Typography variant="body2" component="span">
                {segment}
              </Typography>
            </Link>
          );
        })}
      </Breadcrumbs>

      {/* Feedback about this directory sits with the directory, not in the row
          of controls above it. */}
      <UploadReport upload={upload} />

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", p: 4 }}>
          <CircularProgress size={28} />
        </Box>
      ) : listing.ok ? (
        directory()
      ) : (
        <Box sx={{ p: 3, border: "1px solid", borderColor: "divider", borderRadius: 1 }} data-od-id="dataspace-browse-error">
          <Typography color="error" variant="body2">
            {failureText(t, listing.failure)}
          </Typography>
        </Box>
      )}

      {/* A listing that ran out of its scan window is not an error, but the user
          must know the directory may hold more than they can see. */}
      {!loading && listing.ok && listing.cursor && listing.status !== "windowExhausted" ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Button variant="outlined" onClick={loadMore} disabled={loadingMore} data-od-id="dataspace-load-more">
            {loadingMore ? t("ds.browse.loading") : t("ds.browse.more")}
          </Button>
          {listing.status === "moreWindowLimited" ? (
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              {t("ds.browse.windowLimited")}
            </Typography>
          ) : null}
        </Box>
      ) : null}
      {!loading && listing.ok && listing.status === "windowExhausted" ? (
        <Typography variant="caption" sx={{ color: "text.secondary" }} data-od-id="dataspace-window-exhausted">
          {t("ds.browse.windowExhausted")}
        </Typography>
      ) : null}

      <PreviewDrawer
        open={preview !== null}
        namespace={namespace}
        name={name}
        path={preview ?? ""}
        downloadHref={preview ? downloadHref(preview) : "#"}
        onClose={() => setPreview(null)}
      />

      <NewFolderDialog
        open={newFolder}
        namespace={namespace}
        name={name}
        path={path}
        onCancel={() => setNewFolder(false)}
        onCreated={() => setRevision((count) => count + 1)}
      />

      {/* Keyed by the entry: the field opens on that entry's name, which is a
          prop, so the dialog has to be built again for each one. */}
      <RenameDialog
        key={renaming?.path ?? "closed"}
        open={renaming !== null}
        namespace={namespace}
        name={name}
        entry={renaming?.path ?? ""}
        currentName={renaming?.name ?? ""}
        onCancel={() => setRenaming(null)}
        onRenamed={() => setRevision((count) => count + 1)}
      />

      <DeleteDialog
        open={deleting !== null}
        namespace={namespace}
        name={name}
        entry={deleting?.path ?? ""}
        entryName={deleting?.name ?? ""}
        isDir={deleting?.isDir ?? false}
        onCancel={() => setDeleting(null)}
        onChanged={() => setRevision((count) => count + 1)}
      />
    </Box>
  );
}
