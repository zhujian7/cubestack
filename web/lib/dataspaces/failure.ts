// A refusal, as either of the two vocabularies the console meets.
//
// The file service answers {code, message} (design §10.2) and the BFF answers
// {error, params} (lib/api-error.ts). The wire shape is what distinguishes them,
// so one component can render either without guessing which service spoke.

import { fileServiceMessage, validationMessage, type ValidationErrorBody } from "@/lib/api-error";
import type { MessageKey } from "@/lib/i18n";

export interface SpaceFailure {
  /** The console's own code, when the BFF refused before reaching the service. */
  console?: ValidationErrorBody;
  /** The file service's code, when it answered. */
  service?: string;
  status: number;
}

interface RefusalBody {
  code?: unknown;
  error?: unknown;
  params?: unknown;
}

/** Read a refusal body into whichever vocabulary it carries. A body that is
 * neither (an empty or non-JSON answer) leaves both absent, and the caller says
 * so with its own sentence. */
export function failureOf(body: unknown, status: number): SpaceFailure {
  const raw = (typeof body === "object" && body !== null ? body : {}) as RefusalBody;
  const console = typeof raw.error === "string" ? { error: raw.error, params: raw.params as Record<string, string | number> } : undefined;
  const service = typeof raw.code === "string" ? raw.code : undefined;
  return { console, service, status };
}

/** The sentence for a refusal, in the user's own language. A refusal that
 * carried neither vocabulary — the request never reached either service — says
 * that much rather than showing an empty line. */
export function failureText(
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
  failure: SpaceFailure,
): string {
  if (failure.console) return validationMessage(t, failure.console, failure.status, "ds");
  if (failure.service) return fileServiceMessage(t, failure.service);
  return t("ds.failure.unreachable");
}
