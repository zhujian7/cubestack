import { writeRoute } from "@/lib/dataspaces/file-route";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/data-spaces/<namespace>/<name>/rename — {"path","newName"}, where
 * newName is a sibling name inside the entry's own directory. */
export const POST = writeRoute("rename", "POST");
