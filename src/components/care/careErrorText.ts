import type { CareCopy } from "@/lib/care/copy";
import { CareApiError } from "@/lib/care/apiErrors";

/** One sentence for a failed Care call. `notFound` replaces the generic not-found text. */
export function careErrorText(copy: CareCopy, error: unknown, notFound: string): string {
  const code = error instanceof CareApiError ? error.code : "temporarily_unavailable";
  if (code === "not_found") return notFound;
  if (code === "network") return copy["error.network"];
  if (code === "rate_limited") return copy["error.rateLimited"];
  if (code === "not_available") return copy["error.notAvailable"];
  if (code === "invalid_session" || code === "authentication_required") {
    return copy["error.sessionExpired"];
  }
  return copy["error.generic"];
}
