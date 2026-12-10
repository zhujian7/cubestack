// The three file routes (listing, preview, download) differ only in which file
// service endpoint they address and what they answer. They share every check
// that matters — session, claim identity, managed label — so the handler is
// built once here and each route file stays an export.

import { withAuth } from "@/lib/auth/guard";

import { findSpace, refusal, requestFile, statusForCode } from "./fileapi";
import { isDnsLabel } from "./validate";

type SpaceCtx = { params: Promise<{ namespace: string; name: string }> };

/** The route handler for one file service endpoint. */
export function fileRoute(kind: "files" | "preview" | "download") {
  return withAuth<SpaceCtx>(async (req, _session, ctx) => {
    const { namespace, name } = await ctx.params;
    if (!isDnsLabel(namespace) || !isDnsLabel(name)) return refusal({ code: "requestInvalid" }, 400);

    const space = await findSpace(namespace, name);
    if (!space.ok) return refusal(space.failure, statusForCode(space.failure.code));

    // The caller's query goes through untouched: `path`, `after` and `limit` are
    // the file service's vocabulary, and it is the one that polices them.
    return requestFile({ kind, namespace, name, uid: space.uid, query: new URL(req.url).search.slice(1) });
  });
}
