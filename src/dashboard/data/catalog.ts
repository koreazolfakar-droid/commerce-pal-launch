import type { ProductCsvError, ProductCsvRow } from "@/dashboard/lib/productCsvImport";
import { customSpecificationsForSave, readCatalogDetails, type CatalogDetails } from "@/lib/advancedProduct";
import {
  DEFAULT_PRODUCT_KIND,
  isProductKind,
  normalizeProductAttributes,
  type ProductAttributes,
} from "@/lib/productKinds";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { removeProductImageFileIfUnused } from "@/dashboard/lib/productImageFiles";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import {
  createEphemeralPasskeyClient,
  createPasswordRecoveryClient,
  supabase,
} from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { assertDashboardPasswordNotPwned } from "@/dashboard/security/pwnedPassword";
import { parseDashboardThrottleDecision, type DashboardThrottleDecision } from "@/dashboard/security/loginThrottleDecision";
import type { User } from "@supabase/supabase-js";
import type { Tables } from "@/integrations/supabase/types";
import { broadcastStorefrontRefresh, invalidateNativeStoreCache } from "@/lib/nativeStore";
import { planServiceGalleryImage } from "@/lib/servicePackages";
import {
  convertProductImageToWebp,
  convertProductThumbnailToWebp,
  type ProductImageConversionResult,
  type ProductImageResolution,
} from "@/dashboard/lib/imageProcessing";
import {
  normalizeProductSpecifications,
  normalizeSpecificationTemplate,
  productSpecificationsToJson,
  type ProductSpecificationTemplate,
  type ProductSpecificationValues,
} from "@/lib/productSpecifications";

type ProductRow = Tables<"store_products">;
type VariantRow = Tables<"store_product_variants">;
type ImageRow = Tables<"store_product_images">;

type ProductListRow = Pick<
  ProductRow,
  | "id"
  | "handle"
  | "title"
  | "description"
  | "brand_id"
  | "category_id"
  | "product_type"
  | "base_price"
  | "compare_at_price"
  | "stock_quantity"
  | "status"
  | "sku"
  | "barcode"
  | "seo_title"
  | "seo_description"
>;
type ProductDetailRow = ProductListRow &
  Pick<ProductRow, "specifications" | "tags" | "title_ar" | "description_ar" | "average_cost" | "catalog_details" | "serial_tracking" | "updated_at"> &
  Partial<Pick<ProductRow, "product_kind" | "attributes">>;
type VariantListRow = Pick<
  VariantRow,
  "product_id" | "price" | "compare_at_price" | "sku" | "barcode" | "sort_order" | "options"
>;
type ImageListRow = Pick<ImageRow, "product_id" | "url" | "is_primary" | "sort_order">;
type ProductSearchRow = Pick<
  ProductRow,
  "id" | "title" | "brand_id" | "category_id" | "product_type" | "sku"
>;
type VariantSearchRow = Pick<VariantRow, "product_id" | "sku" | "sort_order">;

export type DashboardRole = "admin" | "editor";

export const dashboardTurnstileSiteKey =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() ?? "";
export const isDashboardTurnstileConfigured = Boolean(dashboardTurnstileSiteKey);

export type DashboardSecurityEvent = {
  id: string;
  eventType: string;
  userAgent: string;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type DashboardSecuritySnapshot = {
  email: string;
  expiresAt: string | null;
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  mfaRequired: boolean;
  mfaEnrolledAt: string | null;
  passkeyStepUpReady: boolean;
  turnstileConfigured: boolean;
  events: DashboardSecurityEvent[];
};

export type DashboardMfaStatus = {
  role: DashboardRole;
  required: boolean;
  enrolledAt: string | null;
  authenticatedAt: string | null;
  currentLevel: "aal1" | "aal2" | null;
  nextLevel: "aal1" | "aal2" | null;
  verifiedFactorId: string | null;
  passkeyStepUpReady: boolean;
  ready: boolean;
};

export type DashboardTotpEnrollment = {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
};

type DashboardMfaFactor = {
  id: string;
  status?: "verified" | "unverified";
  factor_type?: "totp" | "phone";
  friendly_name?: string | null;
};

export type DashboardBrand = {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  logo: string | null;
  website: string | null;
};

export type DashboardCategory = {
  id: string;
  name: string;
  /** Arabic name, shown on the Arabic dashboard when it is set. */
  nameAr?: string;
  slug: string;
  active: boolean;
  specTemplate: ProductSpecificationTemplate;
};

export type DashboardCollection = {
  id: string;
  title: string;
  handle: string;
  active: boolean;
};

export type ProductOrganization = {
  productType: string;
  tags: string[];
  titleAr: string;
  descriptionAr: string;
};

export type DashboardProduct = {
  id: string;
  handle: string;
  name: string;
  description: string;
  brand: string;
  brandId: string | null;
  category: string;
  /** Arabic category name, when the category has one. */
  categoryAr?: string;
  categoryId: string | null;
  price: number;
  compareAt: number | null;
  stock: number;
  status: "Active" | "Draft" | "Archived";
  sku: string;
  barcode: string;
  image: string;
  seoTitle: string;
  seoDescription: string;
  specifications: ProductSpecificationValues;
  variantCount: number;
  /** Different colours among the versions; 0 when no version names one. */
  colorCount?: number;
  organization?: ProductOrganization;
  averageCost?: number;
  catalogDetails?: CatalogDetails;
  expectedCost?: number | null;
  serialTracking?: boolean;
  /** When the product row last changed on the server. */
  updatedAt?: string;
  /** Product kind from src/lib/productKinds.ts and its fields. */
  productKind?: string;
  attributes?: ProductAttributes;
};

export type DashboardProductSearchItem = {
  id: string;
  name: string;
  brand: string;
  category: string;
  sku: string;
};

export type DashboardProductInput = {
  id?: string;
  title: string;
  description: string;
  brandId: string | null;
  categoryId: string | null;
  status: DashboardProduct["status"];
  price: number;
  compareAt: number | null;
  sku: string;
  barcode: string;
  stock: number;
  expectedStock: number | null;
  imageUrl: string;
  seoTitle: string;
  seoDescription: string;
  specifications: ProductSpecificationValues;
  collectionIds: string[];
  organization?: ProductOrganization;
  advanced?: { details: CatalogDetails; expectedCost: number | null; slug: string; serialTracking?: boolean };
  /** Kind and only the fields of that kind the form shows; saved with the product. */
  kind?: { id: string; attributes: ProductAttributes };
};

const PRODUCT_DETAIL_COLUMNS =
  "id,handle,title,description,brand_id,category_id,product_type,base_price,compare_at_price,stock_quantity,status,sku,barcode,seo_title,seo_description,specifications,tags,title_ar,description_ar,average_cost,catalog_details,serial_tracking,updated_at";

/** The kind columns are missing until migration 20261216090000 is applied. */
function isProductKindUnavailable(error: { message?: string; code?: string } | null | undefined) {
  if (!error) return false;
  return error.code === "42703" || /product_kind|attributes/i.test(error.message ?? "");
}

// null until checked; false while migration 20261216090000 is not applied.
let productKindsAvailableCache: boolean | null = null;

/**
 * Whether the database has the kind columns. Until the migration is applied
 * the editor keeps its previous fields, so nothing typed into kind fields is lost.
 */
export async function productKindsAvailable(): Promise<boolean> {
  if (productKindsAvailableCache !== null) return productKindsAvailableCache;
  const { error } = await looseSupabase
    .from("store_products")
    // A GET, not HEAD: a HEAD error has no body, so the missing column could not be told apart.
    .select("product_kind,attributes")
    .limit(0);
  if (isProductKindUnavailable(error)) {
    productKindsAvailableCache = false;
    return false;
  }
  // Another error (offline, expired session) says nothing about the columns: ask again next time.
  if (error) return true;
  productKindsAvailableCache = true;
  return true;
}

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

function statusFromDb(status: string): DashboardProduct["status"] {
  if (status === "active") return "Active";
  if (status === "archived") return "Archived";
  return "Draft";
}

function statusToDb(status: DashboardProduct["status"]) {
  return status.toLowerCase() as "active" | "draft" | "archived";
}

const DASHBOARD_ROLE_CACHE_TTL_MS = 15_000;
const DASHBOARD_USER_VALIDATION_CACHE_TTL_MS = 5_000;
const DASHBOARD_ACCESS_TOKEN_REFRESH_SKEW_MS = 5_000;
const DASHBOARD_VERIFIED_ENTRY_TTL_MS = 10_000;
// The server accepts a passkey ticket for five minutes.
const DASHBOARD_PASSKEY_TICKET_REUSE_MS = 4 * 60 * 1000;

// Edge Functions run in the region closest to the visitor by default. The login
// functions make up to ten sequential database calls, so they must run in the
// database region. Use the documented query parameter: the SDK `region` option
// also sends an x-region header, which these functions do not allow through CORS.
const DASHBOARD_SECURITY_FUNCTION_REGION = "ap-southeast-2";

function invokeDashboardSecurityFunction(
  name: "dashboard-auth-throttle" | "dashboard-passkey-stepup",
  options: { body: Record<string, unknown> },
) {
  return supabase.functions.invoke(
    `${name}?forceFunctionRegion=${DASHBOARD_SECURITY_FUNCTION_REGION}`,
    options,
  );
}

export const DASHBOARD_AUTH_REQUIRED_EVENT = "spacecall:dashboard-auth-required";

let dashboardRoleCache: { userId: string; role: DashboardRole; expiresAt: number } | null = null;
let dashboardRoleRequest: {
  userId: string;
  promise: Promise<{ role: DashboardRole | null; failed: boolean }>;
} | null = null;
let dashboardValidatedUserCache: { user: User; expiresAt: number } | null = null;
let dashboardUserValidationRequest: { userId: string; promise: Promise<User | null> } | null = null;
let dashboardSessionRefreshRequest: Promise<boolean> | null = null;
let dashboardVerifiedEntry: {
  status: DashboardMfaStatus;
  accessToken: string;
  expiresAt: number;
} | null = null;
let dashboardPasskeyTicket: { request: Promise<string | null>; expiresAt: number } | null = null;

function clearDashboardRoleCache() {
  dashboardRoleCache = null;
  dashboardRoleRequest = null;
}

function clearDashboardUserValidationCache() {
  dashboardValidatedUserCache = null;
  dashboardUserValidationRequest = null;
}

function clearDashboardAuthCaches() {
  clearDashboardRoleCache();
  clearDashboardUserValidationCache();
  dashboardVerifiedEntry = null;
  dashboardPasskeyTicket = null;
}

// Only for a user object that Auth itself has just returned.
function rememberValidatedDashboardUser(user: User) {
  dashboardValidatedUserCache = {
    user,
    expiresAt: Date.now() + DASHBOARD_USER_VALIDATION_CACHE_TTL_MS,
  };
}

function notifyDashboardAuthRequired() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(DASHBOARD_AUTH_REQUIRED_EVENT));
}

function dashboardSessionNeedsRefresh(session: { expires_at?: number | null }) {
  const expiresAtMs = Number(session.expires_at ?? 0) * 1000;
  return (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= Date.now() + DASHBOARD_ACCESS_TOKEN_REFRESH_SKEW_MS
  );
}

async function refreshDashboardSessionOnce() {
  if (dashboardSessionRefreshRequest) return dashboardSessionRefreshRequest;

  const request = (async () => {
    try {
      const {
        data: { session },
        error,
      } = await supabase.auth.refreshSession();
      if (error || !session?.user) return false;
      clearDashboardAuthCaches();
      return true;
    } catch {
      return false;
    }
  })();

  dashboardSessionRefreshRequest = request;
  try {
    return await request;
  } finally {
    if (dashboardSessionRefreshRequest === request) {
      dashboardSessionRefreshRequest = null;
    }
  }
}

async function getServerValidatedDashboardUser(userId: string): Promise<User | null> {
  if (
    dashboardValidatedUserCache?.user.id === userId &&
    dashboardValidatedUserCache.expiresAt > Date.now()
  ) {
    return dashboardValidatedUserCache.user;
  }

  if (dashboardUserValidationRequest?.userId === userId) {
    return dashboardUserValidationRequest.promise;
  }

  const request = (async () => {
    const userResult = await supabase.auth.getUser();
    const user = userResult.data.user;
    if (userResult.error || !user || user.id !== userId) return null;

    rememberValidatedDashboardUser(user);
    return user;
  })();

  dashboardUserValidationRequest = { userId, promise: request };
  try {
    return await request;
  } finally {
    if (dashboardUserValidationRequest?.promise === request) {
      dashboardUserValidationRequest = null;
    }
  }
}

async function getValidatedDashboardUser() {
  let refreshed = false;
  const refresh = async () => {
    if (refreshed) return false;
    refreshed = true;
    return refreshDashboardSessionOnce();
  };

  let sessionResult = await supabase.auth.getSession();
  let session = sessionResult.data.session;

  if (sessionResult.error || !session?.user || dashboardSessionNeedsRefresh(session)) {
    if (!(await refresh())) {
      clearDashboardAuthCaches();
      notifyDashboardAuthRequired();
      return null;
    }
    sessionResult = await supabase.auth.getSession();
    session = sessionResult.data.session;
  }

  if (sessionResult.error || !session?.user) {
    clearDashboardAuthCaches();
    notifyDashboardAuthRequired();
    return null;
  }

  let user = await getServerValidatedDashboardUser(session.user.id);
  if (!user) {
    if (!(await refresh())) {
      clearDashboardAuthCaches();
      notifyDashboardAuthRequired();
      return null;
    }

    sessionResult = await supabase.auth.getSession();
    session = sessionResult.data.session;
    if (sessionResult.error || !session?.user) {
      clearDashboardAuthCaches();
      notifyDashboardAuthRequired();
      return null;
    }

    user = await getServerValidatedDashboardUser(session.user.id);
    if (!user) {
      clearDashboardAuthCaches();
      notifyDashboardAuthRequired();
      return null;
    }
  }

  return user;
}

supabase.auth.onAuthStateChange((event) => {
  if (
    event === "SIGNED_IN" ||
    event === "SIGNED_OUT" ||
    event === "TOKEN_REFRESHED" ||
    event === "USER_UPDATED"
  ) {
    clearDashboardAuthCaches();
  }
});

async function requireDashboardRole(): Promise<DashboardRole> {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

type DashboardRoleLookup = { role: DashboardRole | null; failed: boolean };

function readDashboardRoleCache(userId: string) {
  return dashboardRoleCache?.userId === userId && dashboardRoleCache.expiresAt > Date.now()
    ? dashboardRoleCache.role
    : null;
}

function cacheDashboardRole(userId: string, role: DashboardRole) {
  dashboardRoleCache = {
    userId,
    role,
    expiresAt: Date.now() + DASHBOARD_ROLE_CACHE_TTL_MS,
  };
}

function lookupDashboardRole(userId: string): Promise<DashboardRoleLookup> {
  if (dashboardRoleRequest?.userId === userId) return dashboardRoleRequest.promise;

  const request = (async (): Promise<DashboardRoleLookup> => {
    // RLS remains the authorization boundary for every data query. This cache
    // only removes duplicate role round-trips fired by parallel dashboard loaders.
    // A user may hold more than one user_roles row (PK is user_id+role). Pick the highest role
    // ("admin" sorts before "editor") so .maybeSingle() never fails with several rows (SEC-04).
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .order("role", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) return { role: null, failed: true };
    if (!data) return { role: null, failed: false };
    const role = data.role === "admin" || data.role === "editor" ? data.role : null;
    return { role, failed: false };
  })();

  dashboardRoleRequest = { userId, promise: request };
  void request.finally(() => {
    if (dashboardRoleRequest?.promise === request) dashboardRoleRequest = null;
  });
  return request;
}

export async function getDashboardRole(): Promise<DashboardRole | null> {
  // Start the role read together with the server-side session check instead of
  // after it: from Lebanon each one is a ~300 ms round trip to the database.
  // The role is only used once getValidatedDashboardUser() has confirmed the
  // same user, so nothing is trusted earlier than before.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const sessionUserId =
    session?.user?.id && !dashboardSessionNeedsRefresh(session) ? session.user.id : null;
  const early =
    sessionUserId && !readDashboardRoleCache(sessionUserId)
      ? lookupDashboardRole(sessionUserId)
      : null;

  const user = await getValidatedDashboardUser();
  if (!user) return null;

  const userId = user.id;
  const cached = readDashboardRoleCache(userId);
  if (cached) return cached;

  let lookup = early && sessionUserId === userId ? await early : null;
  // A failed early read (for example a token refreshed meanwhile) is retried
  // once with the validated session, exactly as the sequential path did.
  if (!lookup || lookup.failed) {
    if (early && dashboardRoleRequest?.promise === early) dashboardRoleRequest = null;
    lookup = await lookupDashboardRole(userId);
  }
  if (lookup.failed) return null;

  if (lookup.role) {
    cacheDashboardRole(userId, lookup.role);
  } else {
    notifyDashboardAuthRequired();
  }
  return lookup.role;
}

/** The server-validated dashboard user (shares the short validation cache). */
export async function getDashboardUser(): Promise<User | null> {
  return getValidatedDashboardUser();
}

async function dashboardLoginThrottle(
  email: string,
  outcome: "attempt" | "success",
): Promise<DashboardThrottleDecision> {
  const normalizedEmail = email.trim().toLowerCase();
  if (
    !normalizedEmail ||
    normalizedEmail.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
  ) {
    if (outcome === "attempt") throw new Error("Enter a valid dashboard email address.");
    return { allowed: true, retryAfter: 0 };
  }

  try {
    const { data, error } = await invokeDashboardSecurityFunction("dashboard-auth-throttle", {
      body: { email: normalizedEmail, outcome },
    });
    if (error) throw error;

    const decision = parseDashboardThrottleDecision(data);
    if (!decision) throw new Error("invalid_throttle_response");
    return decision;
  } catch {
    // Never permit password authentication when the pre-auth check cannot be
    // verified. A post-auth cleanup failure must not revoke a valid login.
    if (outcome === "success") {
      console.warn("[dashboard-security] throttle cleanup unavailable");
      return { allowed: true, retryAfter: 0 };
    }
    console.warn("[dashboard-security] pre-auth throttle unavailable");
    throw new Error("Sign-in security check is temporarily unavailable. Try again shortly.");
  }
}

function throttleMessage(retryAfter: number) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return `Too many failed sign-in attempts. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

const DASHBOARD_SIGNIN_DENIED_MESSAGE = "Unable to sign in with those credentials.";

type DashboardAuthFailure = {
  code?: string;
  status?: number;
};

function dashboardSignInErrorMessage(error: DashboardAuthFailure) {
  const code = typeof error.code === "string" ? error.code.toLowerCase() : "";
  const status = typeof error.status === "number" ? error.status : 0;

  if (code === "captcha_failed") {
    return "Security verification expired or failed. Complete it again.";
  }
  if (status === 429 || code.includes("rate_limit")) {
    return "Too many authentication requests. Wait a moment and try again.";
  }
  if (status >= 500) {
    return "Sign-in service is temporarily unavailable. Try again shortly.";
  }

  return DASHBOARD_SIGNIN_DENIED_MESSAGE;
}

export async function signInDashboard(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<DashboardMfaStatus> {
  if (isDashboardTurnstileConfigured && !captchaToken) {
    throw new Error("Complete the security verification before signing in.");
  }

  const throttle = await dashboardLoginThrottle(email, "attempt");
  if (!throttle.allowed) {
    throw new Error(throttleMessage(throttle.retryAfter));
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });

  if (error) {
    throw new Error(dashboardSignInErrorMessage(error));
  }

  // A new password session must not reuse identity or role data from an older session.
  clearDashboardAuthCaches();

  // One validated authorization/MFA round-trip replaces two sequential role lookups.
  // This still verifies the session with Auth, the staff role, AAL, MFA factors and
  // any server-side passkey step-up before deciding which screen may be shown.
  rememberValidatedDashboardUser(data.user);
  const mfaStatus = await getDashboardMfaStatus();
  if (!mfaStatus) {
    await supabase.auth.signOut({ scope: "local" });
    throw new Error(DASHBOARD_SIGNIN_DENIED_MESSAGE);
  }

  // Cleanup is best-effort and must not delay the mandatory second-factor screen.
  // The pre-auth throttle above remains fail-closed and is still awaited.
  void dashboardLoginThrottle(email, "success").catch(() => undefined);
  await rememberDashboardVerifiedEntry(mfaStatus);
  return mfaStatus;
}

export type DashboardPasskey = {
  id: string;
  friendlyName: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

type DashboardPasskeyAction = "signin" | "register" | "manage";

function dashboardPasskeyErrorMessage(error: DashboardAuthFailure, action: DashboardPasskeyAction) {
  const code = typeof error.code === "string" ? error.code.toLowerCase() : "";
  const status = typeof error.status === "number" ? error.status : 0;

  if (code === "passkey_disabled") {
    return "Passkey authentication is not available for this dashboard yet.";
  }
  if (code === "too_many_passkeys") {
    return "This account has reached the maximum number of registered passkeys.";
  }
  if (code === "webauthn_credential_exists") {
    return "This passkey is already registered to the account.";
  }
  if (code === "webauthn_credential_not_found") {
    return "No matching passkey could be verified.";
  }
  if (code === "webauthn_challenge_not_found" || code === "webauthn_challenge_expired") {
    return "The passkey request expired. Try again.";
  }
  if (code === "webauthn_verification_failed") {
    return "Passkey verification failed. Try again.";
  }
  if (status === 429 || code.includes("rate_limit")) {
    return "Too many passkey requests. Wait a moment and try again.";
  }
  if (status >= 500) {
    return "Passkey service is temporarily unavailable. Try again shortly.";
  }

  if (action === "register") return "Passkey could not be registered. Try again.";
  if (action === "manage") return "Passkey settings could not be updated.";
  return "Passkey sign-in could not be completed.";
}

function dashboardPasskeyThrownErrorMessage(cause: unknown, action: DashboardPasskeyAction) {
  if (cause instanceof DOMException) {
    if (cause.name === "NotAllowedError" || cause.name === "AbortError") {
      return "Passkey request was cancelled or timed out.";
    }
    if (cause.name === "SecurityError") {
      return "Passkey authentication is not available on this site origin.";
    }
  }

  if (action === "register") return "Passkey could not be registered. Try again.";
  if (action === "manage") return "Passkey settings could not be updated.";
  return "Passkey sign-in could not be completed.";
}

export function isDashboardPasskeySupported() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext === true &&
    "PublicKeyCredential" in window &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.credentials)
  );
}

async function getDashboardPasskeyStepUpReady(): Promise<boolean> {
  const { data, error } = await invokeDashboardSecurityFunction("dashboard-passkey-stepup", {
    body: { action: "status" },
  });
  if (error) {
    console.warn("[dashboard-security] passkey step-up status unavailable", error.message);
    return false;
  }
  return data?.ready === true;
}

async function requestDashboardPasskeyTicket(): Promise<string | null> {
  const { data, error } = await invokeDashboardSecurityFunction("dashboard-passkey-stepup", {
    body: { action: "begin" },
  });
  return error || typeof data?.ticketId !== "string" ? null : data.ticketId;
}

// Called when the fingerprint choice appears, so the prompt opens sooner after a tap.
export function prepareDashboardPasskeySecondFactor() {
  if (!isDashboardPasskeySupported()) return;
  if (dashboardPasskeyTicket && dashboardPasskeyTicket.expiresAt > Date.now()) return;
  dashboardPasskeyTicket = {
    request: requestDashboardPasskeyTicket().catch(() => null),
    expiresAt: Date.now() + DASHBOARD_PASSKEY_TICKET_REUSE_MS,
  };
}

// A ticket is single-use on the server, so a retry always asks for a new one.
async function takeDashboardPasskeyTicket(): Promise<string | null> {
  const prepared = dashboardPasskeyTicket;
  dashboardPasskeyTicket = null;
  const ticketId = prepared && prepared.expiresAt > Date.now() ? await prepared.request : null;
  return ticketId ?? requestDashboardPasskeyTicket();
}

async function completeDashboardPasskeyStepUp(ticketId: string, passkeyAccessToken: string) {
  const { data: completeData, error: completeError } = await invokeDashboardSecurityFunction(
    "dashboard-passkey-stepup",
    {
      body: {
        action: "complete",
        ticketId,
        passkeyAccessToken,
      },
    },
  );
  if (completeError || completeData?.ok !== true) {
    throw new Error("Passkey verification could not be confirmed.");
  }
  return true;
}

export async function verifyDashboardPasskeySecondFactor(): Promise<DashboardMfaStatus> {
  if (!isDashboardPasskeySupported()) {
    throw new Error("Passkeys are not supported by this browser or secure context.");
  }

  const ticketId = await takeDashboardPasskeyTicket();
  if (!ticketId) {
    throw new Error("Passkey verification could not be started. Sign in again and try once more.");
  }

  const verifier = createEphemeralPasskeyClient();
  let passkeyAccessToken = "";
  let status: DashboardMfaStatus | null = null;
  try {
    const result = await verifier.auth.signInWithPasskey();
    if (result.error) {
      throw new Error(dashboardPasskeyErrorMessage(result.error, "signin"));
    }
    passkeyAccessToken = result.data?.session?.access_token ?? "";
    if (!passkeyAccessToken) {
      throw new Error("Passkey verification did not produce a valid proof.");
    }

    // The server's confirmation is the step-up proof. Role and factors are read
    // alongside it, and nothing is granted until all of them have succeeded.
    clearDashboardRoleCache();
    const stepUp = completeDashboardPasskeyStepUp(ticketId, passkeyAccessToken);
    [status] = await Promise.all([readDashboardMfaStatus(stepUp), stepUp]);
  } catch (cause) {
    if (cause instanceof Error) throw cause;
    throw new Error(dashboardPasskeyThrownErrorMessage(cause, "signin"));
  } finally {
    // Closing the temporary passkey session does not affect the main session.
    void verifier.auth.signOut({ scope: "local" }).catch(() => undefined);
    passkeyAccessToken = "";
  }

  if (!status?.ready || !status.passkeyStepUpReady) {
    throw new Error("Passkey verification did not unlock this dashboard session.");
  }
  await rememberDashboardVerifiedEntry(status);
  return status;
}

export async function registerDashboardPasskey(): Promise<DashboardPasskey> {
  if (!isDashboardPasskeySupported()) {
    throw new Error("Passkeys are not supported by this browser or secure context.");
  }

  const mfaStatus = await getDashboardMfaStatus();
  if (
    !mfaStatus ||
    mfaStatus.currentLevel !== "aal2" ||
    !mfaStatus.verifiedFactorId ||
    mfaStatus.required !== true
  ) {
    throw new Error("Fresh authenticator verification is required before adding a passkey.");
  }

  let result: Awaited<ReturnType<typeof supabase.auth.registerPasskey>>;
  try {
    result = await supabase.auth.registerPasskey();
  } catch (cause) {
    throw new Error(dashboardPasskeyThrownErrorMessage(cause, "register"));
  }

  if (result.error) {
    throw new Error(dashboardPasskeyErrorMessage(result.error, "register"));
  }

  if (!result.data?.id) {
    throw new Error("Passkey could not be registered. Try again.");
  }

  const passkey: DashboardPasskey = {
    id: result.data.id,
    friendlyName: result.data.friendly_name ?? null,
    createdAt: result.data.created_at,
    lastUsedAt: null,
  };
  await logDashboardSecurityEvent("passkey_registered", { passkeyId: passkey.id });
  return passkey;
}

async function requireDashboardPasskeyReadSession() {
  const status = await getDashboardMfaStatus();
  if (!status?.ready) {
    throw new Error("Complete second-factor verification before viewing passkeys.");
  }
  return status;
}

async function requireDashboardPasskeySensitiveSession() {
  const status = await getDashboardMfaStatus();
  if (
    !status ||
    status.currentLevel !== "aal2" ||
    !status.verifiedFactorId ||
    status.required !== true
  ) {
    throw new Error("Fresh authenticator verification is required before changing passkeys.");
  }
  return status;
}

function mapDashboardPasskey(passkey: {
  id: string;
  friendly_name?: string | null;
  created_at: string;
  last_used_at?: string | null;
}): DashboardPasskey {
  return {
    id: passkey.id,
    friendlyName: passkey.friendly_name ?? null,
    createdAt: passkey.created_at,
    lastUsedAt: passkey.last_used_at ?? null,
  };
}

export async function listDashboardPasskeys(): Promise<DashboardPasskey[]> {
  await requireDashboardPasskeyReadSession();
  const { data, error } = await supabase.auth.passkey.list();
  if (error) throw new Error(dashboardPasskeyErrorMessage(error, "manage"));
  return (data ?? []).map(mapDashboardPasskey);
}

export async function renameDashboardPasskey(
  passkeyId: string,
  friendlyName: string,
): Promise<void> {
  await requireDashboardPasskeyReadSession();
  const normalizedName = friendlyName.trim();
  if (!normalizedName || normalizedName.length > 120) {
    throw new Error("Passkey name must be between 1 and 120 characters.");
  }

  const { error } = await supabase.auth.passkey.update({
    passkeyId,
    friendlyName: normalizedName,
  });
  if (error) throw new Error(dashboardPasskeyErrorMessage(error, "manage"));
  await logDashboardSecurityEvent("passkey_renamed", { passkeyId });
}

export async function deleteDashboardPasskey(passkeyId: string): Promise<void> {
  await requireDashboardPasskeySensitiveSession();
  const { error } = await supabase.auth.passkey.delete({ passkeyId });
  if (error) throw new Error(dashboardPasskeyErrorMessage(error, "manage"));
  await logDashboardSecurityEvent("passkey_deleted", { passkeyId });
}

export async function getDashboardMfaStatus(): Promise<DashboardMfaStatus | null> {
  return readDashboardMfaStatus();
}

// `confirmedStepUp` is the server's own answer to a passkey step-up that is being
// completed right now; without it the step-up state is read from the server.
async function readDashboardMfaStatus(
  confirmedStepUp?: Promise<boolean>,
): Promise<DashboardMfaStatus | null> {
  const user = await getValidatedDashboardUser();
  if (!user) return null;

  // All checks are independently server-backed and can run together after the
  // session user is validated. Never grant access until the staff-role result
  // and both MFA assurance/factor results have been checked.
  const [roleResult, aalResult, factorsResult, passkeyStepUpReady] = await Promise.all([
    // Highest role first ("admin" < "editor"); limit(1) keeps .maybeSingle() safe when a user
    // holds several user_roles rows (SEC-04).
    supabase
      .from("user_roles")
      .select("role,mfa_required,mfa_enrolled_at")
      .eq("user_id", user.id)
      .order("role", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
    confirmedStepUp ?? getDashboardPasskeyStepUpReady(),
  ]);

  const { data: roleRow, error: roleError } = roleResult;
  if (roleError || !roleRow) return null;
  if (roleRow.role !== "admin" && roleRow.role !== "editor") return null;
  // The gate just read this validated user's role: let the identity provider
  // and the first page reuse it instead of reading user_roles again.
  cacheDashboardRole(user.id, roleRow.role);

  throwIfError(aalResult.error, "Checking MFA assurance failed");
  throwIfError(factorsResult.error, "Loading MFA factors failed");

  const totpFactors = (factorsResult.data?.totp ?? []) as DashboardMfaFactor[];
  const verifiedFactor =
    totpFactors.find((factor) => factor.status === "verified") ??
    totpFactors.find((factor) => !factor.status) ??
    null;

  const currentLevel = (aalResult.data?.currentLevel ?? null) as "aal1" | "aal2" | null;
  const nextLevel = (aalResult.data?.nextLevel ?? null) as "aal1" | "aal2" | null;

  return {
    role: roleRow.role,
    required: roleRow.mfa_required,
    enrolledAt: roleRow.mfa_enrolled_at,
    authenticatedAt: user.last_sign_in_at ?? null,
    currentLevel,
    nextLevel,
    verifiedFactorId: verifiedFactor?.id ?? null,
    passkeyStepUpReady,
    ready:
      roleRow.mfa_required === true &&
      ((currentLevel === "aal2" && Boolean(verifiedFactor?.id)) || passkeyStepUpReady),
  };
}

// Entering the dashboard right after sign-in mounts its gate. Let it reuse the
// server-verified result for a few seconds instead of repeating the same checks.
// RLS still authorizes every query, and returning to the tab always revalidates.
async function rememberDashboardVerifiedEntry(status: DashboardMfaStatus) {
  if (!status.ready) return;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return;
  dashboardVerifiedEntry = {
    status,
    accessToken: session.access_token,
    expiresAt: Date.now() + DASHBOARD_VERIFIED_ENTRY_TTL_MS,
  };
}

export async function getDashboardEntryStatus(): Promise<DashboardMfaStatus | null> {
  const verified = dashboardVerifiedEntry;
  if (verified && verified.expiresAt > Date.now()) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token === verified.accessToken) return verified.status;
  }
  return getDashboardMfaStatus();
}

export async function beginDashboardTotpEnrollment(): Promise<DashboardTotpEnrollment> {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard staff access is required before MFA enrollment.");

  const factorsResult = await supabase.auth.mfa.listFactors();
  throwIfError(factorsResult.error, "Loading MFA factors failed");

  const allFactors = (factorsResult.data?.all ?? []) as DashboardMfaFactor[];
  const verifiedTotp = allFactors.find(
    (factor) => factor.factor_type === "totp" && factor.status === "verified",
  );

  if (verifiedTotp) {
    throw new Error("A verified authenticator factor already exists for this account.");
  }

  const staleUnverified = allFactors.filter(
    (factor) => factor.factor_type === "totp" && factor.status === "unverified",
  );
  for (const factor of staleUnverified) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Space Call Dashboard",
  });
  throwIfError(error, "Starting MFA enrollment failed");

  const totp = data?.totp as { qr_code?: string; secret?: string; uri?: string } | undefined;

  if (!data?.id || !totp?.qr_code || !totp.secret || !totp.uri) {
    throw new Error("Supabase did not return a complete TOTP enrollment.");
  }

  return {
    factorId: data.id,
    qrCode: totp.qr_code,
    secret: totp.secret,
    uri: totp.uri,
  };
}

async function activateDashboardMfaRequirement() {
  const { error } = await supabase.rpc("activate_dashboard_mfa");
  throwIfError(error, "Activating dashboard MFA requirement failed");
}

export async function verifyDashboardTotp(
  factorId: string,
  code: string,
): Promise<DashboardMfaStatus> {
  const normalizedCode = code.replace(/\s+/g, "");
  if (!/^\d{6,10}$/.test(normalizedCode)) {
    throw new Error("Enter the numeric code from your authenticator app.");
  }

  const { data: verified, error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code: normalizedCode,
  });
  if (error) {
    const authError = error as { code?: string; status?: number };
    const codeValue = typeof authError.code === "string" ? authError.code.toLowerCase() : "";
    const status = typeof authError.status === "number" ? authError.status : 0;

    if (status === 429 || codeValue.includes("rate_limit")) {
      throw new Error("Too many verification attempts. Wait a moment and try again.");
    }
    if (status >= 500) {
      throw new Error("Verification service is temporarily unavailable. Try again shortly.");
    }
    throw new Error("Verification code could not be confirmed.");
  }

  const assurance = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  throwIfError(assurance.error, "Checking MFA assurance failed");
  if (assurance.data?.currentLevel !== "aal2") {
    throw new Error("MFA verification did not promote this session to AAL2.");
  }

  rememberValidatedDashboardUser(verified.user);
  let status = await getDashboardMfaStatus();
  const wasRequired = status?.required === true;
  // Only a first enrollment has something to activate and re-check.
  if (!status?.required || !status.enrolledAt) {
    await activateDashboardMfaRequirement();
    status = await getDashboardMfaStatus();
  }
  if (!status?.ready) {
    throw new Error("Dashboard MFA activation is incomplete.");
  }
  await rememberDashboardVerifiedEntry(status);
  // The audit trail keeps its order but must not hold back a verified sign-in.
  void logDashboardTotpSignIn(status.currentLevel, !wasRequired).catch(() => undefined);
  return status;
}

async function logDashboardTotpSignIn(aal: DashboardMfaStatus["currentLevel"], enabled: boolean) {
  if (enabled) await logDashboardSecurityEvent("mfa_enabled", { aal });
  await logDashboardSecurityEvent("mfa_verified", { aal });
  await logDashboardSecurityEvent("login_success", { aal, mfa: true });
}

export async function ensureDashboardMfaActivated(): Promise<DashboardMfaStatus> {
  const status = await getDashboardMfaStatus();
  if (!status) throw new Error("Dashboard authentication is required.");

  if (status.currentLevel === "aal2" && status.verifiedFactorId) {
    if (!status.required) await activateDashboardMfaRequirement();
    const refreshed = await getDashboardMfaStatus();
    if (refreshed?.ready) return refreshed;
  }

  throw new Error("Multi-factor authentication is required.");
}

async function logDashboardSecurityEvent(
  eventType: string,
  metadata: Record<string, unknown> = {},
) {
  const { error } = await supabase.rpc(
    "log_dashboard_security_event",
    rpcArgs({
      p_event_type: eventType,
      p_metadata: metadata,
    }),
  );
  if (error) console.warn("[dashboard-security] event log failed", error.message);
}

export async function signOutDashboard() {
  clearDashboardRoleCache();
  await logDashboardSecurityEvent("signout_local");
  const { error } = await supabase.auth.signOut({ scope: "local" });
  throwIfError(error, "Sign out failed");
}

export async function signOutOtherDashboardSessions() {
  clearDashboardRoleCache();
  await logDashboardSecurityEvent("signout_others");
  const { error } = await supabase.auth.signOut({ scope: "others" });
  throwIfError(error, "Signing out other sessions failed");
}

export async function signOutAllDashboardSessions() {
  clearDashboardRoleCache();
  await logDashboardSecurityEvent("signout_global");
  const { error } = await supabase.auth.signOut({ scope: "global" });
  throwIfError(error, "Signing out all sessions failed");
}

export async function listDashboardSecurityEvents(limit = 30): Promise<DashboardSecurityEvent[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const { data, error } = await supabase
    .from("dashboard_security_events")
    .select("id,event_type,user_agent,metadata,created_at")
    .order("created_at", { ascending: false })
    .limit(safeLimit);
  throwIfError(error, "Loading security activity failed");

  return (data ?? []).map((row) => ({
    id: row.id,
    eventType: row.event_type,
    userAgent: row.user_agent ?? "",
    metadata:
      row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : {},
    createdAt: row.created_at,
  }));
}

export async function getDashboardSecuritySnapshot(): Promise<DashboardSecuritySnapshot> {
  const [{ data: sessionData, error: sessionError }, mfaStatus, events] = await Promise.all([
    supabase.auth.getSession(),
    getDashboardMfaStatus(),
    listDashboardSecurityEvents(30),
  ]);
  throwIfError(sessionError, "Loading dashboard session failed");
  if (!sessionData.session || !mfaStatus) {
    throw new Error("Dashboard security session is unavailable.");
  }

  return {
    email: sessionData.session.user.email ?? "",
    expiresAt: sessionData.session.expires_at
      ? new Date(sessionData.session.expires_at * 1000).toISOString()
      : null,
    currentLevel: mfaStatus.currentLevel,
    nextLevel: mfaStatus.nextLevel,
    mfaRequired: mfaStatus.required,
    mfaEnrolledAt: mfaStatus.enrolledAt,
    passkeyStepUpReady: mfaStatus.passkeyStepUpReady,
    turnstileConfigured: isDashboardTurnstileConfigured,
    events,
  };
}

export async function requestDashboardPasswordReset(email: string, captchaToken?: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) throw new Error("Enter your dashboard email first.");
  if (normalizedEmail.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("Enter a valid dashboard email address.");
  }
  if (isDashboardTurnstileConfigured && !captchaToken) {
    throw new Error("Complete the security verification before requesting a reset.");
  }

  const redirectTo =
    typeof window !== "undefined"
      ? `${window.location.origin}/dashboard/login?mode=recovery`
      : undefined;

  const { error } = await createPasswordRecoveryClient().auth.resetPasswordForEmail(
    normalizedEmail,
    {
      ...(redirectTo ? { redirectTo } : {}),
      ...(captchaToken ? { captchaToken } : {}),
    },
  );
  throwIfError(error, "Password reset request failed");
}

let dashboardRecoveryRequest: { code: string; promise: Promise<void> } | null = null;

/** Turns the code of an emailed recovery link into this tab's session. MFA still follows. */
export function openDashboardRecoveryLink(code: string): Promise<void> {
  // The code works once, so a repeated call shares the first request.
  if (dashboardRecoveryRequest?.code === code) return dashboardRecoveryRequest.promise;

  const promise = (async () => {
    const { data, error } = await createPasswordRecoveryClient().auth.exchangeCodeForSession(code);
    throwIfError(error, "Password recovery link failed");
    if (!data.session) throw new Error("Password recovery link failed.");

    clearDashboardAuthCaches();
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    throwIfError(sessionError, "Password recovery session failed");
  })();
  dashboardRecoveryRequest = { code, promise };
  return promise;
}

export async function updateDashboardPassword(password: string) {
  if (password.length < 10) {
    throw new Error("Use at least 10 characters for the new password.");
  }

  const mfaStatus = await getDashboardMfaStatus();
  if (!mfaStatus?.ready || mfaStatus.currentLevel !== "aal2") {
    throw new Error("AAL2 multi-factor verification is required before changing the password.");
  }

  // Keep the browser-side k-anonymity check for fast UX, but do not trust it as
  // the security boundary. The Edge Function repeats HIBP screening server-side.
  await assertDashboardPasswordNotPwned(password);

  const { data, error } = await supabase.functions.invoke("dashboard-update-password", {
    body: { password },
  });
  if (error) {
    throw new Error(
      "Secure password update was rejected. Verify MFA and try a different password.",
    );
  }

  const payload = data as { ok?: boolean; error?: string } | null;
  if (!payload?.ok) {
    if (payload?.error === "compromised_password") {
      throw new Error(
        "This password appears in known breach data. Choose a unique password that you have never used elsewhere.",
      );
    }
    if (payload?.error === "breach_screening_unavailable") {
      throw new Error(
        "Security check is temporarily unavailable. Your password was not changed. Try again shortly.",
      );
    }
    throw new Error("Secure password update failed.");
  }

  // The Edge Function records the authoritative password_changed security event.

  // Supabase may already revoke sessions after a security-sensitive password
  // change. Still request a global sign-out, then always clear the local session.
  const { error: signOutError } = await supabase.auth.signOut({ scope: "global" });
  if (signOutError) {
    console.warn(
      "[dashboard-security] global sign out after password change failed",
      signOutError.message,
    );
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}

export async function listDashboardBrands(): Promise<DashboardBrand[]> {
  await requireDashboardRole();
  const { data, error } = await loadAllRows(
    supabase
      .from("cms_brands")
      .select("id,name,slug,is_visible,logo_url,href")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  );
  throwIfError(error, "Loading brands failed");
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    active: row.is_visible,
    logo: row.logo_url,
    website: row.href,
  }));
}

export async function listDashboardCategories(): Promise<DashboardCategory[]> {
  await requireDashboardRole();
  const { data, error } = await loadAllRows(
    supabase
      .from("store_categories")
      .select("id,name,name_ar,slug,is_active,spec_template")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
  );
  throwIfError(error, "Loading categories failed");
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    nameAr: row.name_ar ?? "",
    slug: row.slug,
    active: row.is_active,
    specTemplate: normalizeSpecificationTemplate(row.spec_template),
  }));
}

export async function listDashboardCollections(): Promise<DashboardCollection[]> {
  await requireDashboardRole();
  const { data, error } = await loadAllRows(
    supabase
      .from("store_collections")
      .select("id,title,handle,is_active")
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true }),
  );
  throwIfError(error, "Loading collections failed");
  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    handle: row.handle,
    active: row.is_active,
  }));
}

function firstImage(images: ImageListRow[]) {
  return [...images].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  )[0];
}

function countColors(variants: VariantListRow[]) {
  const colors = new Set<string>();
  for (const { options } of variants) {
    if (!options || typeof options !== "object" || Array.isArray(options)) continue;
    for (const [name, value] of Object.entries(options))
      if (/^colou?r$/i.test(name) && typeof value === "string" && value.trim())
        colors.add(value.trim().toLowerCase());
  }
  return colors.size;
}

export async function listDashboardProducts(): Promise<DashboardProduct[]> {
  await requireDashboardRole();
  const [productResult, variantResult, imageResult, brandResult, categoryResult] =
    await Promise.all([
      loadAllRows(
        supabase
          .from("store_products")
          .select(
            "id,handle,title,description,brand_id,category_id,product_type,base_price,compare_at_price,stock_quantity,status,sku,barcode,seo_title,seo_description",
          )
          .order("updated_at", { ascending: false }),
      ),
      loadAllRows(
        supabase
          .from("store_product_variants")
          .select("product_id,price,compare_at_price,sku,barcode,sort_order,options")
          .order("sort_order", { ascending: true }),
      ),
      loadAllRows(
        supabase
          .from("store_product_images")
          .select("product_id,url,is_primary,sort_order")
          .order("sort_order", { ascending: true }),
      ),
      loadAllRows(supabase.from("cms_brands").select("id,name")),
      loadAllRows(supabase.from("store_categories").select("id,name,name_ar")),
    ]);
  throwIfError(productResult.error, "Loading products failed");
  throwIfError(variantResult.error, "Loading variants failed");
  throwIfError(imageResult.error, "Loading product images failed");
  throwIfError(brandResult.error, "Loading product brands failed");
  throwIfError(categoryResult.error, "Loading product categories failed");

  const variants = (variantResult.data ?? []) as VariantListRow[];
  const images = (imageResult.data ?? []) as ImageListRow[];
  const variantsByProduct = new Map<string, VariantListRow[]>();
  const imagesByProduct = new Map<string, ImageListRow[]>();
  for (const variant of variants) {
    const current = variantsByProduct.get(variant.product_id) ?? [];
    current.push(variant);
    variantsByProduct.set(variant.product_id, current);
  }
  for (const image of images) {
    const current = imagesByProduct.get(image.product_id) ?? [];
    current.push(image);
    imagesByProduct.set(image.product_id, current);
  }
  const brands = new Map((brandResult.data ?? []).map((row) => [row.id, row.name]));
  const categories = new Map((categoryResult.data ?? []).map((row) => [row.id, row.name]));
  const categoriesAr = new Map(
    (categoryResult.data ?? []).map((row) => [row.id, row.name_ar ?? ""]),
  );

  return ((productResult.data ?? []) as ProductListRow[]).map((row) => {
    const productVariants = variantsByProduct.get(row.id) ?? [];
    const primary = productVariants[0];
    const image = firstImage(imagesByProduct.get(row.id) ?? []);
    return {
      id: row.id,
      handle: row.handle,
      name: row.title,
      description: row.description,
      brand: row.brand_id ? (brands.get(row.brand_id) ?? "") : "",
      brandId: row.brand_id,
      category: row.category_id
        ? (categories.get(row.category_id) ?? row.product_type ?? "")
        : (row.product_type ?? ""),
      categoryAr: row.category_id ? (categoriesAr.get(row.category_id) ?? "") : "",
      categoryId: row.category_id,
      price: primary ? Number(primary.price) : Number(row.base_price),
      compareAt:
        primary?.compare_at_price == null
          ? row.compare_at_price == null
            ? null
            : Number(row.compare_at_price)
          : Number(primary.compare_at_price),
      stock: row.stock_quantity,
      status: statusFromDb(row.status),
      sku: primary?.sku ?? row.sku ?? "",
      barcode: primary?.barcode ?? row.barcode ?? "",
      image: image?.url ?? "",
      seoTitle: row.seo_title ?? "",
      seoDescription: row.seo_description ?? "",
      specifications: {},
      variantCount: productVariants.length,
      colorCount: countColors(productVariants),
    };
  });
}

export type DashboardProductStatusCounts = { all: number; active: number; draft: number; archived: number };

/** How many products the store has per status, counted by the database without loading them. */
export async function loadDashboardProductStatusCounts(): Promise<DashboardProductStatusCounts> {
  await requireDashboardRole();
  const count = async (status: "active" | "draft" | "archived") => {
    const result = await supabase
      .from("store_products")
      .select("id", { count: "exact", head: true })
      .eq("status", status);
    throwIfError(result.error, "Counting products failed");
    return result.count ?? 0;
  };
  const [active, draft, archived] = await Promise.all([count("active"), count("draft"), count("archived")]);
  return { all: active + draft + archived, active, draft, archived };
}

export async function searchDashboardProducts(
  query: string,
  limit = 5,
): Promise<DashboardProductSearchItem[]> {
  await requireDashboardRole();

  const normalizedQuery = query.trim();
  if (normalizedQuery.length < 2) return [];

  const { data, error } = await looseSupabase.rpc(
    "search_dashboard_products",
    rpcArgs({
      p_query: normalizedQuery,
      p_limit: Math.min(25, Math.max(1, Math.trunc(limit))),
    }),
  );
  throwIfError(error, "Searching dashboard products failed");

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    brand: String(row.brand ?? ""),
    category: String(row.category ?? ""),
    sku: String(row.sku ?? ""),
  }));
}

export async function getDashboardProduct(id: string): Promise<DashboardProduct | null> {
  await requireDashboardRole();

  let productResult = await looseSupabase
    .from("store_products")
    .select(`${PRODUCT_DETAIL_COLUMNS},product_kind,attributes`)
    .eq("id", id)
    .maybeSingle();
  if (isProductKindUnavailable(productResult.error)) {
    productResult = await looseSupabase
      .from("store_products")
      .select(PRODUCT_DETAIL_COLUMNS)
      .eq("id", id)
      .maybeSingle();
  }

  throwIfError(productResult.error, "Loading product failed");
  if (!productResult.data) return null;

  const row = productResult.data as ProductDetailRow;
  const [variantResult, imageResult, brandResult, categoryResult, costResult] = await Promise.all([
    supabase
      .from("store_product_variants")
      .select("product_id,price,compare_at_price,sku,barcode,sort_order")
      .eq("product_id", id)
      .order("sort_order", { ascending: true }),
    supabase
      .from("store_product_images")
      .select("product_id,url,is_primary,sort_order")
      .eq("product_id", id)
      .order("sort_order", { ascending: true }),
    row.brand_id
      ? supabase.from("cms_brands").select("name").eq("id", row.brand_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    row.category_id
      ? supabase.from("store_categories").select("name").eq("id", row.category_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  row.catalog_details
      ? looseSupabase.from("store_product_expected_costs").select("expected_cost").eq("product_id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  throwIfError(variantResult.error, "Loading product variants failed");
  throwIfError(imageResult.error, "Loading product images failed");
  throwIfError(brandResult.error, "Loading product brand failed");
  throwIfError(categoryResult.error, "Loading product category failed");
  throwIfError(costResult.error, "Loading expected cost failed");

  const variants = (variantResult.data ?? []) as VariantListRow[];
  const images = (imageResult.data ?? []) as ImageListRow[];
  const primary = variants[0];
  const image = firstImage(images);

  return {
    id: row.id,
    handle: row.handle,
    name: row.title,
    description: row.description,
    brand: row.brand_id ? (brandResult.data?.name ?? "") : "",
    brandId: row.brand_id,
    category: row.category_id
      ? (categoryResult.data?.name ?? row.product_type ?? "")
      : (row.product_type ?? ""),
    categoryId: row.category_id,
    price: primary ? Number(primary.price) : Number(row.base_price),
    compareAt:
      primary?.compare_at_price == null
        ? row.compare_at_price == null
          ? null
          : Number(row.compare_at_price)
        : Number(primary.compare_at_price),
    stock: row.stock_quantity,
    status: statusFromDb(row.status),
    sku: primary?.sku ?? row.sku ?? "",
    barcode: primary?.barcode ?? row.barcode ?? "",
    image: image?.url ?? "",
    seoTitle: row.seo_title ?? "",
    seoDescription: row.seo_description ?? "",
    specifications: normalizeProductSpecifications(row.specifications),
    variantCount: variants.length,
    organization: {
      productType: row.product_type ?? "",
      tags: row.tags ?? [],
      titleAr: row.title_ar ?? "",
      descriptionAr: row.description_ar ?? "",
    },
    averageCost: Number(row.average_cost ?? 0),
    catalogDetails: readCatalogDetails(row.catalog_details),
    serialTracking: row.serial_tracking,
    updatedAt: row.updated_at,
    expectedCost: costResult.data?.expected_cost == null ? null : Number(costResult.data.expected_cost),
    productKind: isProductKind(row.product_kind) ? row.product_kind : DEFAULT_PRODUCT_KIND,
    attributes: normalizeProductAttributes(row.attributes),
  };
}

async function uniqueHandle(title: string, existingId?: string) {
  const base =
    title
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "product";
  let candidate = base;
  let suffix = 2;
  while (true) {
    const { data, error } = await supabase
      .from("store_products")
      .select("id")
      .eq("handle", candidate)
      .maybeSingle();
    throwIfError(error, "Checking product handle failed");
    if (!data || data.id === existingId) return candidate;
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

export async function saveDashboardProduct(input: DashboardProductInput) {
  await requireDashboardRole();

  const editorArgs = {
    p_product_id: input.id ?? null,
    p_title: input.title.trim(),
    p_description: input.description.trim(),
    p_brand_id: input.brandId,
    p_category_id: input.categoryId,
    p_status: statusToDb(input.status),
    p_price: input.price,
    p_compare_at_price: input.compareAt,
    p_sku: input.sku.trim(),
    p_barcode: input.barcode.trim(),
    p_stock: input.stock,
    p_expected_stock: input.expectedStock,
    p_image_url: input.imageUrl.trim(),
    p_seo_title: input.seoTitle.trim(),
    p_seo_description: input.seoDescription.trim(),
    p_specifications: productSpecificationsToJson(
      normalizeProductSpecifications(input.specifications),
    ),
    p_collection_ids: [...new Set(input.collectionIds)],
  };
  const details = input.organization ?? { productType: "", tags: [], titleAr: "", descriptionAr: "" };
  const advancedArgs = input.advanced
    ? {
        p_editor: editorArgs,
        p_details: details,
        // Half-filled custom rows are dropped instead of failing the whole save.
        p_catalog_details: {
          ...input.advanced.details,
          customSpecs: customSpecificationsForSave(input.advanced.details.customSpecs ?? []),
        },
        p_expected_cost: input.advanced.expectedCost,
        p_slug: input.advanced.slug,
        p_serial_tracking: input.advanced.serialTracking ?? false,
      }
    : null;
  // The typed save checks the kind's fields in the same transaction as the
  // product. Until its migration is applied, fall back to the previous save.
  let typed = advancedArgs && input.kind
    ? await looseSupabase.rpc("save_store_typed_product", rpcArgs({
        ...advancedArgs,
        p_kind: input.kind.id,
        p_attributes: input.kind.attributes,
      }))
    : null;
  if (
    typed?.error &&
    (["PGRST202", "42883"].includes(typed.error.code ?? "") ||
      /could not find the function public\.save_store_typed_product/i.test(typed.error.message))
  ) {
    typed = null;
    productKindsAvailableCache = false;
  }
  // False when kind fields were sent but the database cannot keep them yet.
  const kindSaved =
    Boolean(typed) ||
    !input.kind ||
    (input.kind.id === DEFAULT_PRODUCT_KIND && Object.keys(input.kind.attributes).length === 0);
  const { data, error } = typed
    ? typed
    : advancedArgs
    ? await looseSupabase.rpc("save_store_advanced_product", rpcArgs(advancedArgs))
    : await looseSupabase.rpc(
        input.organization ? "save_store_product_editor_details" : "save_store_product_editor",
        rpcArgs(input.organization ? { p_editor: editorArgs, p_details: input.organization } : editorArgs),
      );
  if (error?.message.includes("product_editor_stock_conflict")) {
    throw new Error(
      "Stock changed in another session. Refresh the product before adjusting inventory.",
    );
  }
  throwIfError(error, "Saving product failed");

  const result = data as {
    id?: unknown;
    handle?: unknown;
    variant_managed_separately?: unknown;
    stock?: unknown;
  } | null;

  const productId = typeof result?.id === "string" ? result.id : "";
  const handle = typeof result?.handle === "string" ? result.handle : "";
  const stock = result?.stock;
  if (!productId || !handle || typeof stock !== "number" || !Number.isInteger(stock) || stock < 0) {
    throw new Error("Product save completed without a valid result.");
  }

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return {
    id: productId,
    handle,
    variantManagedSeparately: result?.variant_managed_separately === true,
    stock,
    kindSaved,
  };
}

export async function checkDashboardProductImport(rows: ProductCsvRow[]): Promise<ProductCsvError[]> {
  await requireDashboardRole();
  const { data, error } = await looseSupabase.rpc("check_store_product_csv_conflicts", rpcArgs({ p_rows: rows }));
  throwIfError(error, "CSV validation failed");
  if (!Array.isArray(data)) throw new Error("CSV validation returned an invalid result.");
  return data as ProductCsvError[];
}

export async function importDashboardProducts(rows: ProductCsvRow[]) {
  await requireDashboardRole();
  const { data, error } = await looseSupabase.rpc("import_store_product_drafts", rpcArgs({ p_rows: rows }));
  throwIfError(error, "Import failed");
  const count = Number(data);
  if (!Number.isInteger(count) || count < 1) throw new Error("Import returned an invalid result.");
  return count;
}

export type DashboardProductImage = {
  id: string;
  productId: string;
  url: string;
  thumbnailUrl?: string;
  altText: string;
  sortOrder: number;
  isPrimary: boolean;
  createdAt: string;
};

const PRODUCT_IMAGE_BUCKET = "cms-media";
const PRODUCT_IMAGE_PREFIX = "products";
const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;

function mapProductImage(row: ImageRow): DashboardProductImage {
  return {
    id: row.id,
    productId: row.product_id,
    url: row.url,
    ...(row.thumbnail_url ? { thumbnailUrl: row.thumbnail_url } : {}),
    altText: row.alt_text ?? "",
    sortOrder: row.sort_order,
    isPrimary: row.is_primary,
    createdAt: row.created_at,
  };
}

export async function listDashboardProductImages(
  productId: string,
): Promise<DashboardProductImage[]> {
  await requireDashboardRole();
  const { data, error } = await supabase
    .from("store_product_images")
    .select("*")
    .eq("product_id", productId)
    .order("is_primary", { ascending: false })
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  throwIfError(error, "Loading product images failed");
  return ((data ?? []) as ImageRow[]).map(mapProductImage);
}

function productStoragePathFromUrl(url: string) {
  const marker = `/storage/v1/object/public/${PRODUCT_IMAGE_BUCKET}/`;
  const index = url.indexOf(marker);
  if (index < 0) return null;
  const path = decodeURIComponent(url.slice(index + marker.length));
  return path.startsWith(`${PRODUCT_IMAGE_PREFIX}/`) ? path : null;
}

async function uploadProductImageFile(
  productId: string,
  source: File,
  resolution: ProductImageResolution,
) {
  const [conversion, thumbnailConversion] = await Promise.all([
    convertProductImageToWebp(source, resolution),
    convertProductThumbnailToWebp(source),
  ]);
  const file = conversion.file;
  const thumbnailFile = thumbnailConversion.file;
  if (file.size > MAX_PRODUCT_IMAGE_BYTES || thumbnailFile.size > MAX_PRODUCT_IMAGE_BYTES) {
    throw new Error("Converted product image must be 10 MB or smaller.");
  }

  const unique =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const objectPath = `${PRODUCT_IMAGE_PREFIX}/${productId}/${unique}.webp`;
  const thumbnailObjectPath = `${PRODUCT_IMAGE_PREFIX}/${productId}/thumbnails/${unique}.webp`;

  const { error } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).upload(objectPath, file, {
    cacheControl: "31536000",
    upsert: false,
    contentType: "image/webp",
  });
  throwIfError(error, "Uploading product image failed");

  const { error: thumbnailError } = await supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .upload(thumbnailObjectPath, thumbnailFile, {
      cacheControl: "31536000",
      upsert: false,
      contentType: "image/webp",
    });
  if (thumbnailError) {
    await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .remove([objectPath])
      .catch(() => undefined);
    throw new Error(`Uploading product thumbnail failed: ${thumbnailError.message}`);
  }

  const { data } = supabase.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(objectPath);
  const { data: thumbnailData } = supabase.storage
    .from(PRODUCT_IMAGE_BUCKET)
    .getPublicUrl(thumbnailObjectPath);
  return {
    url: data.publicUrl,
    thumbnailUrl: thumbnailData.publicUrl,
    objectPath,
    thumbnailObjectPath,
    conversion,
  };
}

/** Rows that still use this exact URL; null when any lookup failed (then the file is kept). */
async function countProductImageFileReferences(url: string): Promise<number | null> {
  const [images, thumbnails, variants] = await Promise.all([
    supabase.from("store_product_images").select("id", { count: "exact", head: true }).eq("url", url),
    supabase
      .from("store_product_images")
      .select("id", { count: "exact", head: true })
      .eq("thumbnail_url", url),
    supabase
      .from("store_product_variants")
      .select("id", { count: "exact", head: true })
      .eq("image_url", url),
  ]);
  if (images.error || thumbnails.error || variants.error) return null;
  if (images.count == null || thumbnails.count == null || variants.count == null) return null;
  return images.count + thumbnails.count + variants.count;
}

/**
 * Removes a product image file only when no image row or variant still uses it
 * (Duplicate product shares files between the original and the copy). Callers run
 * this after their own row was deleted or re-pointed, so it is no longer counted.
 */
async function removeOwnedProductImageFile(url?: string) {
  await removeProductImageFileIfUnused(url, {
    storagePath: productStoragePathFromUrl,
    countReferences: countProductImageFileReferences,
    removeObject: async (objectPath) => {
      const { error } = await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([objectPath]);
      throwIfError(error, "Deleting product image file failed");
    },
  });
}

export async function uploadDashboardProductImage(
  productId: string,
  source: File,
  resolution: ProductImageResolution,
  altText: string,
  sortOrder: number,
  isPrimary: boolean,
): Promise<{ image: DashboardProductImage; conversion: ProductImageConversionResult }> {
  await requireDashboardRole();
  const uploaded = await uploadProductImageFile(productId, source, resolution);

  try {
    const { data, error } = await supabase
      .from("store_product_images")
      .insert({
        product_id: productId,
        url: uploaded.url,
        thumbnail_url: uploaded.thumbnailUrl,
        alt_text: altText.trim() || source.name.replace(/\.[^.]+$/, ""),
        sort_order: Math.max(0, Math.trunc(sortOrder)),
        is_primary: isPrimary,
      })
      .select("*")
      .single();
    throwIfError(error, "Saving product image failed");
    if (!data) throw new Error("Saving product image returned no row.");

    invalidateNativeStoreCache();
    broadcastStorefrontRefresh();
    return {
      image: mapProductImage(data as ImageRow),
      conversion: uploaded.conversion,
    };
  } catch (error) {
    await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .remove([uploaded.objectPath, uploaded.thumbnailObjectPath]);
    throw error;
  }
}

/**
 * A digital service has no photo panel: its image is its first package
 * picture. The store publishes only a product with a gallery image, and the
 * product editor adds one only when the product is first created, which for a
 * service is before its package pictures are uploaded. This gives the
 * service's gallery that picture (or points an older package picture at the
 * new one). A photo the merchant uploaded is never replaced, and the package
 * file itself is never copied, moved or deleted.
 */
export async function ensureDashboardServiceProductImage(
  productId: string,
  coverUrl: string,
  altText: string,
): Promise<DashboardProductImage | null> {
  await requireDashboardRole();
  const images = await listDashboardProductImages(productId);
  const plan = planServiceGalleryImage(images, coverUrl, productId);
  if (plan.action === "none") return null;
  const { data, error } =
    plan.action === "insert"
      ? await supabase
          .from("store_product_images")
          .insert({
            product_id: productId,
            url: plan.url,
            alt_text: altText.trim().slice(0, 500),
            sort_order: 0,
            is_primary: !images.some((image) => image.isPrimary),
          })
          .select("*")
          .single()
      : await supabase
          .from("store_product_images")
          .update({ url: plan.url, thumbnail_url: null })
          .eq("id", plan.imageId)
          .eq("product_id", productId)
          .select("*")
          .single();
  throwIfError(error, "Saving the service image failed");
  if (!data) throw new Error("Saving the service image returned no row.");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return mapProductImage(data as ImageRow);
}

export async function replaceDashboardProductImage(
  image: DashboardProductImage,
  source: File,
  resolution: ProductImageResolution,
): Promise<{ image: DashboardProductImage; conversion: ProductImageConversionResult }> {
  await requireDashboardRole();
  const uploaded = await uploadProductImageFile(image.productId, source, resolution);

  try {
    const { data, error } = await supabase
      .from("store_product_images")
      .update({
        url: uploaded.url,
        thumbnail_url: uploaded.thumbnailUrl,
        alt_text: source.name.replace(/\.[^.]+$/, ""),
      })
      .eq("id", image.id)
      .eq("product_id", image.productId)
      .select("*")
      .single();
    throwIfError(error, "Replacing product image failed");
    if (!data) throw new Error("Replacing product image returned no row.");

    await Promise.all([
      removeOwnedProductImageFile(image.url).catch(() => undefined),
      removeOwnedProductImageFile(image.thumbnailUrl).catch(() => undefined),
    ]);
    invalidateNativeStoreCache();
    broadcastStorefrontRefresh();
    return {
      image: mapProductImage(data as ImageRow),
      conversion: uploaded.conversion,
    };
  } catch (error) {
    await supabase.storage
      .from(PRODUCT_IMAGE_BUCKET)
      .remove([uploaded.objectPath, uploaded.thumbnailObjectPath]);
    throw error;
  }
}

export async function updateDashboardProductImageAlt(
  productId: string,
  imageId: string,
  altText: string,
): Promise<DashboardProductImage> {
  await requireDashboardRole();
  if (altText.length > 500) throw new Error("Alternative text must be 500 characters or fewer.");
  const { data, error } = await supabase
    .from("store_product_images")
    .update({ alt_text: altText.trim() })
    .eq("id", imageId)
    .eq("product_id", productId)
    .select("*")
    .single();
  throwIfError(error, "Saving alternative text failed");
  if (!data) throw new Error("Image no longer exists or cannot be edited.");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return mapProductImage(data as ImageRow);
}

export async function setDashboardPrimaryProductImage(
  productId: string,
  imageId: string,
): Promise<void> {
  await requireDashboardRole();

  const { error } = await (supabase.rpc as unknown as LooseRpc)(
    "set_store_product_primary_image",
    rpcArgs({
      p_product_id: productId,
      p_image_id: imageId,
    }),
  );
  throwIfError(error, "Setting primary product image failed");

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

export async function deleteDashboardProductImage(
  image: DashboardProductImage,
): Promise<{ promotedImageId: string | null }> {
  await requireDashboardRole();

  const { data: promotedImageId, error } = await (supabase.rpc as unknown as LooseRpc)(
    "delete_store_product_image",
    rpcArgs({
      p_product_id: image.productId,
      p_image_id: image.id,
    }),
  );
  throwIfError(error, "Deleting product image failed");

  await Promise.all([
    removeOwnedProductImageFile(image.url).catch(() => undefined),
    removeOwnedProductImageFile(image.thumbnailUrl).catch(() => undefined),
  ]);

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return { promotedImageId: typeof promotedImageId === "string" ? promotedImageId : null };
}

export async function reorderDashboardProductImages(
  productId: string,
  orderedIds: string[],
): Promise<void> {
  await requireDashboardRole();

  const { error } = await (supabase.rpc as unknown as LooseRpc)(
    "reorder_store_product_images",
    rpcArgs({
      p_product_id: productId,
      p_image_ids: orderedIds,
    }),
  );
  throwIfError(error, "Reordering product images failed");

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

type LooseRpc = (
  fn: string,
  args: never,
) => Promise<{ data: unknown; error: { message: string } | null }>;
