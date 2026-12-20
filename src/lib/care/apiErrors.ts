// Errors from the Care Edge Functions, reduced to what the store's pages need:
// the HTTP status, an allowlisted code, the custom field a care_attribute_*
// error is about and how long to wait after a rate limit. Framework-free.

const SAFE_CODE = /^[a-z][a-z0-9_]{0,63}$/;
const SAFE_FIELD = /^[a-z][a-z0-9_]{0,63}$/;

export class CareApiError extends Error {
  status: number;
  code: string;
  field?: string;
  retryAfter?: number;

  constructor(status: number, code: string, field?: string, retryAfter?: number) {
    super(`care_api_${code}`);
    this.name = "CareApiError";
    this.status = status;
    this.code = code;
    if (field !== undefined) this.field = field;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

/** status 0 means the request never got an answer (offline, blocked, timed out). */
export function careApiError(status: number, body: unknown): CareApiError {
  if (status === 0) return new CareApiError(0, "network");
  const value =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const code =
    typeof value.error === "string" && SAFE_CODE.test(value.error)
      ? value.error
      : "temporarily_unavailable";
  const field =
    code.startsWith("care_attribute_") &&
    typeof value.field === "string" &&
    SAFE_FIELD.test(value.field)
      ? value.field
      : undefined;
  const retryAfter =
    code === "rate_limited" &&
    typeof value.retry_after === "number" &&
    Number.isInteger(value.retry_after) &&
    value.retry_after > 0
      ? value.retry_after
      : undefined;
  return new CareApiError(status, code, field, retryAfter);
}
