import { writeRoute } from "@/lib/dataspaces/file-route";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/data-spaces/<namespace>/<name>/directories — one level per call;
 * a directory of that name already being there is success. */
export const POST = writeRoute("directories", "POST");
