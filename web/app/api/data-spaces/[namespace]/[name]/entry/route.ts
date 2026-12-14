import { writeRoute } from "@/lib/dataspaces/file-route";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE /api/data-spaces/<namespace>/<name>/entry?path=&recursive= — a file or
 * empty directory by default; a whole subtree only when the caller says so. */
export const DELETE = writeRoute("entry", "DELETE");
