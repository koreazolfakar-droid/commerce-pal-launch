/**
 * Product reviews & Q&A ship as a database draft (supabase/drafts/product_feedback.sql)
 * that is not installed yet. Until it is, PostgREST answers every feedback RPC with
 * PGRST202 ("function not found"). That is "not switched on", not an outage.
 *
 * Pure module (no imports) so it can be tested with `node --test`.
 */
export const FEEDBACK_NOT_RELEASED_CODE = "PGRST202";

export function isFeedbackNotReleasedError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === FEEDBACK_NOT_RELEASED_CODE;
}

// Storefront: once the product page learned that feedback is not released, later product
// views in the same page session skip the request (no repeated 404 per product view).
// A full page reload asks again, so the section appears once the functions are installed.
let storefrontFeedbackUnreleased = false;

export function rememberStorefrontFeedbackUnreleased(): void {
  storefrontFeedbackUnreleased = true;
}

export function isStorefrontFeedbackKnownUnreleased(): boolean {
  return storefrontFeedbackUnreleased;
}

/** Test helper. */
export function resetStorefrontFeedbackReleaseCache(): void {
  storefrontFeedbackUnreleased = false;
}
