import { withAuth } from "@/lib/auth/guard";
import { findSpace, refusal, statusForCode } from "@/lib/dataspaces/fileapi";
import { summaryOf } from "@/lib/dataspaces/meta";
import { isDnsLabel } from "@/lib/dataspaces/validate";

// The handler reads the claim through @kubernetes/client-node, so it needs Node
// APIs (TLS, fs), not the Edge runtime, and must not be prerendered.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/data-spaces/<namespace>/<name>
 *
 * The space's own summary, for the browser page's header: its display name, its
 * type (which is what decides the file owner an environment will see) and its
 * capacity. The list route answers the same shape for a whole namespace.
 */
export const GET = withAuth<{ params: Promise<{ namespace: string; name: string }> }>(async (_req, _session, ctx) => {
  const { namespace, name } = await ctx.params;
  if (!isDnsLabel(namespace) || !isDnsLabel(name)) return refusal({ code: "requestInvalid" }, 400);

  const space = await findSpace(namespace, name);
  if (!space.ok) return refusal(space.failure, statusForCode(space.failure.code));

  return Response.json({ space: summaryOf(space.claim) }, { headers: { "Cache-Control": "no-store" } });
});
