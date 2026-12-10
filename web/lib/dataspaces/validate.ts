// Validation for the create form, as pure functions: the route and the dialog
// both call these, so the form cannot accept something the API would refuse.

import { DATA_SPACE_TYPES, type DataSpaceType } from "./types";
import { DISPLAY_NAME_MAX, type DataSpaceCreate } from "./meta";

/** A code the console renders from its dictionaries (see lib/api-error.ts).
 * `params` travels with it because the sentences interpolate. */
export interface ValidationFailure {
  code: string;
  params?: Record<string, string | number>;
}

/** A DNS-1123 label, which is also what `kubectl create pvc` enforces. */
const DNS_LABEL_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;

/** The capacity forms the console offers: a whole number with an optional
 * binary suffix, or plain bytes. Anything else is a unit the API server would
 * have to interpret for us, and Kubernetes quantifies parses more than we do. */
const CAPACITY_RE = /^[1-9][0-9]*(\.[0-9]+)?(Ki|Mi|Gi|Ti|Pi|Ei)?$/;

export function isDnsLabel(value: string): boolean {
  return DNS_LABEL_RE.test(value);
}

/**
 * The create form's input, or the first reason it is refused.
 *
 * Refusing on the first failure rather than collecting all of them is what the
 * sibling wizards do: the console shows one line under the dialog.
 */
export function normalizeCreate(body: unknown): { input: DataSpaceCreate } | { failure: ValidationFailure } {
  if (typeof body !== "object" || body === null) return { failure: { code: "requestInvalid" } };
  const raw = body as Record<string, unknown>;

  const namespace = typeof raw.namespace === "string" ? raw.namespace.trim() : "";
  if (!isDnsLabel(namespace)) return { failure: { code: "namespaceInvalid" } };

  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!isDnsLabel(name)) return { failure: { code: "nameInvalid" } };

  // The display name is optional: a space the user does not name is shown by
  // the claim's own name, which is what the projection falls back to anyway.
  const displayName = (typeof raw.displayName === "string" ? raw.displayName.trim() : "") || name;
  if (displayName.length > DISPLAY_NAME_MAX) {
    return { failure: { code: "displayNameInvalid", params: { max: DISPLAY_NAME_MAX } } };
  }

  const capacity = typeof raw.capacity === "string" ? raw.capacity.trim() : "";
  if (!CAPACITY_RE.test(capacity)) return { failure: { code: "capacityInvalid" } };

  const type = typeof raw.type === "string" ? (raw.type as DataSpaceType) : ("" as DataSpaceType);
  if (!DATA_SPACE_TYPES.includes(type)) {
    return { failure: { code: "typeInvalid", params: { types: DATA_SPACE_TYPES.join(" / ") } } };
  }

  return { input: { namespace, name, displayName, capacity, type } };
}
