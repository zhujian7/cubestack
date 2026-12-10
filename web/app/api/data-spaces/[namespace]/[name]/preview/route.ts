import { fileRoute } from "@/lib/dataspaces/file-route";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/data-spaces/<namespace>/<name>/preview?path= */
export const GET = fileRoute("preview");
