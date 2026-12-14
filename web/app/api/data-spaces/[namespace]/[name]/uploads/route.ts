import { writeRoute } from "@/lib/dataspaces/file-route";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/data-spaces/<namespace>/<name>/uploads?path=<with the file name> —
 * the body streamed straight to the file service, which counts its bytes. */
export const POST = writeRoute("uploads", "POST");
