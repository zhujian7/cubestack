import type { V1PersistentVolumeClaim } from "@kubernetes/client-node";

import { withAuth } from "@/lib/auth/guard";
import { getCoreClient, isConflict, isNotFound } from "@/lib/kubernetes";
import { DATA_SPACE_LABEL, claimBodyFor, summaryOf, type DataSpaceClaim } from "@/lib/dataspaces/meta";
import { refusal, statusForCode } from "@/lib/dataspaces/fileapi";
import { isDnsLabel, normalizeCreate } from "@/lib/dataspaces/validate";
import type { DataSpaceSummary } from "@/lib/dataspaces/types";

// @kubernetes/client-node needs Node APIs (TLS, fs), not the Edge runtime.
export const runtime = "nodejs";

// This handler talks to the live cluster, so it must not be prerendered.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** The console's list, as this route answers it. */
export interface DataSpaceListResponse {
  spaces: DataSpaceSummary[];
}

/**
 * GET /api/data-spaces?namespace=<ns>
 *
 * The managed claims in one namespace, which is the whole of the scope this
 * phase offers: the console picks the namespace, the platform's authorization
 * (still to come) will decide which ones a caller may pick.
 *
 * The label does the filtering, and it is also what keeps a workspace claim or
 * any other PVC in the same namespace out of the list.
 */
export const GET = withAuth(async (req) => {
  const namespace = (new URL(req.url).searchParams.get("namespace") ?? "").trim();
  if (!isDnsLabel(namespace)) return refusal({ code: "namespaceInvalid" }, 400);

  try {
    const res = await getCoreClient().listNamespacedPersistentVolumeClaim({
      namespace,
      labelSelector: `${DATA_SPACE_LABEL}=true`,
    });
    const body: DataSpaceListResponse = { spaces: ((res.items ?? []) as DataSpaceClaim[]).map(summaryOf) };
    return Response.json(body, { headers: NO_STORE });
  } catch (err) {
    if (isNotFound(err)) return refusal({ code: "namespaceUnknown", params: { namespace } }, 404);
    console.error("Failed to list data spaces:", err);
    return refusal({ code: "spaceListFailed" }, 500);
  }
});

/**
 * POST /api/data-spaces
 *
 * Creates the claim behind a new space. The returned summary is projected from
 * the API server's own answer, so the console shows the uid it must use from the
 * first render rather than a value it invented.
 */
export const POST = withAuth(async (req) => {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return refusal({ code: "requestInvalid" }, 400);
  }

  const parsed = normalizeCreate(body);
  if ("failure" in parsed) return refusal(parsed.failure, statusForCode(parsed.failure.code));
  const { input } = parsed;

  try {
    const created = await getCoreClient().createNamespacedPersistentVolumeClaim({
      namespace: input.namespace,
      body: claimBodyFor(input) as V1PersistentVolumeClaim,
    });
    return Response.json({ space: summaryOf(created as DataSpaceClaim) }, { status: 201, headers: NO_STORE });
  } catch (err) {
    // A claim of that name is already there: the console says so and does not
    // silently reuse it, because the existing one has its own uid and owner.
    if (isConflict(err)) return refusal({ code: "nameTaken", params: { name: input.name } }, 409);
    console.error("Failed to create the data space:", err);
    // The API server's own message is the useful one (a missing cephfs-ephemeral
    // class, a quota the request exceeds), so it is passed to the console as a
    // value rather than swallowed into a generic failure.
    return refusal(
      { code: "spaceCreateFailed", params: { reason: err instanceof Error ? err.message : String(err) } },
      500,
    );
  }
});
