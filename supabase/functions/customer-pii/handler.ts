// customer-pii: the only path through which customer PII is decrypted or
// (re-)encrypted outside of checkout.
//
// * Keys come from Edge Function secrets (PII_ENC_KEY_K1..K9,
//   PII_ENC_ACTIVE_KEY_ID, PII_INDEX_KEY) and never leave this function.
// * Reads use the caller's JWT so Postgres RLS decides which rows exist for
//   them; ciphertext is only ever read from those rows. Request bodies may
//   carry row ids and plaintext to encrypt, never ciphertext to decrypt.
// * Writes of ciphertext use the service role with explicit owner filters
//   (customers) or staff-checked RPCs (dashboard).
// * Every decryption and encrypted write is rate limited and recorded in
//   private.pii_access_log (counts only). Nothing here logs PII or keys.
//
// The handler is dependency-injected so it can be tested without Deno.

import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";
import {
  loadPiiKeyring,
  phoneBlindIndex,
  phoneDigits,
  PiiCryptoError,
  type PiiKeyring,
} from "../_shared/piiCrypto.ts";
import {
  ADDRESS_DETAIL_FIELDS,
  ADDRESS_DETAIL_LIMITS,
  decryptAddressRow,
  decryptCustomerRow,
  decryptOrderRow,
  decryptProfileRow,
  decryptSaleRow,
  encryptAddressFields,
  encryptPhone,
} from "../_shared/piiRecords.ts";
import { runPiiMaintenance, type MaintenanceOperation } from "../_shared/piiMaintenance.ts";
import { encryptPii } from "../_shared/piiCrypto.ts";

export type Filter = { column: string; op: "eq" | "in"; value: unknown };
export type DbError = { message?: string; code?: string } | null;
export type DbResult<T = unknown> = { data: T | null; error: DbError };
export type Row = Record<string, unknown>;
export type AuthUser = {
  id: string;
  email: string | null;
  phone: string | null;
  userMetadata: Record<string, unknown>;
};

export interface PiiDb {
  getUser(token: string): Promise<AuthUser | null>;
  /** Without userToken the call uses the service role. */
  rpc(name: string, args: Record<string, unknown>, userToken?: string): Promise<DbResult>;
  select(
    table: string,
    columns: string,
    filters: Filter[],
    options?: {
      userToken?: string;
      order?: Array<{ column: string; ascending: boolean }>;
      limit?: number;
    },
  ): Promise<DbResult<Row[]>>;
  /** Service role. Returns the updated rows projected to `returning`. */
  update(
    table: string,
    values: Row,
    filters: Filter[],
    returning: string,
  ): Promise<DbResult<Row[]>>;
  /** Service role. */
  insert(table: string, values: Row, returning: string): Promise<DbResult<Row[]>>;
}

export type HandlerDeps = {
  db: PiiDb | null;
  env: (name: string) => string | undefined;
};

const PRODUCTION_ORIGINS = new Set([
  "https://spacecallapp.store",
  "https://www.spacecallapp.store",
  "https://app.spacecallapp.store",
]);
const NON_PRODUCTION_ORIGINS = new Set(["http://localhost:3000", "http://localhost:5173"]);
const TRUSTED_PREVIEW_SUFFIXES = [
  ".lovable.app",
  ".lovableproject.com",
  ".lovableproject-dev.com",
  ".gpt-eng.com",
  ".gptengineer.run",
];

const MAX_BODY_BYTES = 64 * 1024;
const MAX_IDS = 100;
const MAX_SUPPORT_IDS = 50;
const RATE_WINDOW_SECONDS = 10 * 60;
const RATE_LIMITS = { customer: 300, staff: 600, search: 120 } as const;
const MAINTENANCE_OPERATIONS = new Set([
  "status",
  "backfill",
  "verify",
  "verify_all",
  "rewrap",
  "restore_plaintext",
]);
const ADDRESS_TYPES = new Set(["apartment", "house_villa", "compound", "office", "hotel", "other"]);

const ADDRESS_COLUMNS = [
  "id",
  "user_id",
  "nickname",
  "address_type",
  ...ADDRESS_DETAIL_FIELDS,
  "phone",
  "latitude",
  "longitude",
  "photo_paths",
  "voice_note_path",
  "editing_address_id",
  "is_default",
  "is_draft",
  "draft_step",
  "created_at",
  "updated_at",
  "phone_enc",
  "address_details_enc",
  "location_enc",
].join(",");
const PROFILE_COLUMNS = "user_id,full_name,phone,email,phone_enc,phone_bidx";
const ORDER_COLUMNS =
  "id,customer_phone,customer_phone_enc,delivery_address,delivery_address_enc,delivery_location,delivery_location_enc";
const CUSTOMER_COLUMNS = "id,phone,phone_enc,default_address,default_address_enc";
const SALE_COLUMNS = "id,customer_phone,customer_phone_enc";

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function allowNonProductionOrigins(env: HandlerDeps["env"]) {
  return env("ALLOW_NON_PRODUCTION_ORIGINS")?.trim().toLowerCase() === "true";
}

export function isAllowedOrigin(origin: string, env: HandlerDeps["env"]) {
  if (!origin) return true;
  if (PRODUCTION_ORIGINS.has(origin)) return true;
  if (!allowNonProductionOrigins(env)) return false;
  if (NON_PRODUCTION_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    return (
      url.protocol === "https:" &&
      TRUSTED_PREVIEW_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

function responseHeaders(req: Request, env: HandlerDeps["env"]) {
  const origin = req.headers.get("origin")?.trim() || "";
  return {
    ...(origin && isAllowedOrigin(origin, env)
      ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
      : {}),
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

function bearerToken(req: Request) {
  const authorization = req.headers.get("authorization")?.trim() || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return "";
  const token = authorization.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return "";
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(
      atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")),
    ) as Row;
    return claims.role === "authenticated" && typeof claims.sub === "string" ? token : "";
  } catch {
    return "";
  }
}

export function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function idList(value: unknown, max = MAX_IDS): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > max || !value.every(isUuid)) {
    throw new HttpError(400, "invalid_ids");
  }
  return [...new Set(value as string[])];
}

function optionalText(value: unknown, max: number, code: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max * 4) throw new HttpError(400, code);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new HttpError(400, code);
  return trimmed || null;
}

function validPhone(value: string | null, minDigits: number) {
  if (value === null) return null;
  const digits = phoneDigits(value).length;
  if (value.length > 32 || digits < minDigits || digits > 20 || !/^[0-9+()\-.\s]+$/.test(value)) {
    throw new HttpError(400, "invalid_phone");
  }
  return value;
}

function expectOk<T>(result: DbResult<T>, code = "temporarily_unavailable"): T {
  if (result.error) {
    // Postgres error text may echo values; log only the error class.
    console.error("customer-pii database call failed", result.error.code ?? "unknown");
    throw new HttpError(503, code);
  }
  return result.data as T;
}

function stripCiphertext(row: Row) {
  const copy = { ...row };
  for (const key of Object.keys(copy)) {
    if (key.endsWith("_enc") || key.endsWith("_bidx")) delete copy[key];
  }
  return copy;
}

async function publicAddress(keyring: PiiKeyring, row: Row) {
  return { ...stripCiphertext(row), ...(await decryptAddressRow(keyring, row)) };
}

async function publicProfile(keyring: PiiKeyring, row: Row) {
  return {
    user_id: row.user_id,
    full_name: row.full_name ?? null,
    email: row.email ?? null,
    ...(await decryptProfileRow(keyring, row)),
  };
}

function metadataName(user: AuthUser) {
  const candidate = user.userMetadata?.full_name ?? user.userMetadata?.name;
  return typeof candidate === "string" ? candidate.trim().slice(0, 120) : "";
}

function crmErrorCode(message: string | undefined) {
  const known = [
    ["customer phone already exists", "customer_phone_exists"],
    ["valid customer phone required", "invalid_phone"],
    ["customer name required", "customer_name_required"],
    ["customer not found", "customer_not_found"],
    ["dashboard staff required", "forbidden"],
  ] as const;
  return known.find(([text]) => message?.includes(text))?.[1] ?? null;
}

type Context = {
  deps: HandlerDeps;
  db: PiiDb;
  keyring: PiiKeyring;
  user: AuthUser;
  token: string;
  body: Row;
};

async function audit(
  db: PiiDb,
  actor: string | null,
  kind: "customer" | "staff" | "admin" | "maintenance",
  operation: string,
  table: string | null,
  rows: number,
  outcome: "ok" | "denied" | "rate_limited" | "error" | "partial",
) {
  const result = await db.rpc("log_pii_access", {
    p_actor_user_id: actor,
    p_actor_kind: kind,
    p_operation: operation,
    p_table_name: table,
    p_row_count: rows,
    p_outcome: outcome,
    p_request_fingerprint: null,
  });
  if (result.error) {
    // Decryption must not proceed unaudited.
    console.error("customer-pii audit log failed", result.error.code ?? "unknown");
    throw new HttpError(503, "temporarily_unavailable");
  }
}

async function enforceRateLimit(db: PiiDb, kind: keyof typeof RATE_LIMITS, userId: string) {
  const result = await db.rpc("consume_edge_rate_limit", {
    _key: `customer-pii:${kind}:${await sha256Hex(userId)}`,
    _window_seconds: RATE_WINDOW_SECONDS,
    _limit: RATE_LIMITS[kind],
  });
  const rows = expectOk(result) as Row[] | Row | null;
  const rate = (Array.isArray(rows) ? rows[0] : rows) as Row | null;
  if (!rate?.allowed) throw new HttpError(429, "rate_limited");
}

async function requireStaff(ctx: Context) {
  const result = await ctx.db.rpc("dashboard_staff_access_ready", {}, ctx.token);
  if (result.error || result.data !== true) {
    await audit(ctx.db, ctx.user.id, "staff", String(ctx.body.op), null, 0, "denied");
    throw new HttpError(403, "forbidden");
  }
}

// ---------------------------------------------------------------------------
// Customer operations (own rows only, enforced by RLS on read)
// ---------------------------------------------------------------------------

async function readOwnProfile(ctx: Context) {
  const rows = expectOk(
    await ctx.db.select(
      "store_customer_profiles",
      PROFILE_COLUMNS,
      [{ column: "user_id", op: "eq", value: ctx.user.id }],
      {
        userToken: ctx.token,
        limit: 1,
      },
    ),
  );
  return rows?.[0] ?? null;
}

async function profileValues(ctx: Context, phone: string | null) {
  if (phone === null)
    return { phone: null, phone_enc: null, phone_bidx: null, phone_matches_auth: null };
  const encrypted = await encryptPhone(ctx.keyring, phone);
  const authDigits = phoneDigits(ctx.user.phone ?? "");
  return {
    phone: null,
    phone_enc: encrypted.enc,
    phone_bidx: encrypted.bidx,
    phone_matches_auth: authDigits.length > 0 && authDigits === phoneDigits(phone),
  };
}

async function profileEnsure(ctx: Context) {
  const current = await readOwnProfile(ctx);
  const filter = [{ column: "user_id", op: "eq" as const, value: ctx.user.id }];
  let row: Row | null = current;
  if (!current) {
    const authPhone = ctx.user.phone ? validPhoneOrNull(ctx.user.phone) : null;
    const inserted = expectOk(
      await ctx.db.insert(
        "store_customer_profiles",
        {
          user_id: ctx.user.id,
          full_name: metadataName(ctx.user) || null,
          email: ctx.user.email?.slice(0, 200) || null,
          ...(await profileValues(ctx, authPhone)),
        },
        PROFILE_COLUMNS,
      ),
    );
    row = inserted?.[0] ?? null;
  } else {
    const decrypted = await decryptProfileRow(ctx.keyring, current);
    const patch: Row = {};
    if (!current.full_name && metadataName(ctx.user)) patch.full_name = metadataName(ctx.user);
    if (!current.email && ctx.user.email) patch.email = ctx.user.email.slice(0, 200);
    if (!decrypted.phone && ctx.user.phone && validPhoneOrNull(ctx.user.phone)) {
      Object.assign(patch, await profileValues(ctx, ctx.user.phone));
    }
    if (Object.keys(patch).length) {
      row =
        expectOk(
          await ctx.db.update("store_customer_profiles", patch, filter, PROFILE_COLUMNS),
        )?.[0] ?? current;
    }
  }
  if (!row) throw new HttpError(503, "temporarily_unavailable");
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "profile.ensure",
    "store_customer_profiles",
    1,
    "ok",
  );
  return { profile: await publicProfile(ctx.keyring, row) };
}

function validPhoneOrNull(value: string) {
  try {
    return validPhone(value, 6);
  } catch {
    return null;
  }
}

async function profileUpdate(ctx: Context) {
  const patch: Row = {};
  if ("full_name" in ctx.body)
    patch.full_name = optionalText(ctx.body.full_name, 120, "invalid_full_name");
  if ("email" in ctx.body) patch.email = optionalText(ctx.body.email, 200, "invalid_email");
  if ("phone" in ctx.body) {
    Object.assign(
      patch,
      await profileValues(ctx, validPhone(optionalText(ctx.body.phone, 32, "invalid_phone"), 6)),
    );
  }
  if (!Object.keys(patch).length) throw new HttpError(400, "empty_update");
  if (!(await readOwnProfile(ctx))) throw new HttpError(404, "profile_not_found");
  const rows = expectOk(
    await ctx.db.update(
      "store_customer_profiles",
      patch,
      [{ column: "user_id", op: "eq", value: ctx.user.id }],
      PROFILE_COLUMNS,
    ),
  );
  if (!rows?.[0]) throw new HttpError(404, "profile_not_found");
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "profile.update",
    "store_customer_profiles",
    1,
    "ok",
  );
  return { profile: await publicProfile(ctx.keyring, rows[0]) };
}

async function profileGet(ctx: Context) {
  const row = await readOwnProfile(ctx);
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "profile.get",
    "store_customer_profiles",
    row ? 1 : 0,
    "ok",
  );
  return { profile: row ? await publicProfile(ctx.keyring, row) : null };
}

async function readOwnAddresses(ctx: Context, filters: Filter[], limit = 50) {
  return (
    expectOk(
      await ctx.db.select(
        "store_customer_addresses",
        ADDRESS_COLUMNS,
        [{ column: "user_id", op: "eq", value: ctx.user.id }, ...filters],
        {
          userToken: ctx.token,
          order: [
            { column: "is_default", ascending: false },
            { column: "updated_at", ascending: false },
          ],
          limit,
        },
      ),
    ) ?? []
  );
}

async function addressesList(ctx: Context) {
  const rows = await readOwnAddresses(ctx, [{ column: "is_draft", op: "eq", value: false }]);
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "addresses.list",
    "store_customer_addresses",
    rows.length,
    "ok",
  );
  return { addresses: await Promise.all(rows.map((row) => publicAddress(ctx.keyring, row))) };
}

async function addressGet(ctx: Context) {
  if (!isUuid(ctx.body.id)) throw new HttpError(400, "invalid_id");
  const [row] = await readOwnAddresses(ctx, [{ column: "id", op: "eq", value: ctx.body.id }], 1);
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "addresses.get",
    "store_customer_addresses",
    row ? 1 : 0,
    "ok",
  );
  return { address: row ? await publicAddress(ctx.keyring, row) : null };
}

async function addressDraft(ctx: Context) {
  const [row] = await readOwnAddresses(ctx, [{ column: "is_draft", op: "eq", value: true }], 1);
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "addresses.draft",
    "store_customer_addresses",
    row ? 1 : 0,
    "ok",
  );
  return { address: row ? await publicAddress(ctx.keyring, row) : null };
}

function mediaPath(value: unknown, userId: string) {
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    !value.startsWith(`${userId}/`) ||
    value.includes("..")
  ) {
    throw new HttpError(400, "invalid_media_path");
  }
  return value;
}

function coordinate(value: unknown, limit: number) {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < -limit || value > limit) {
    throw new HttpError(400, "invalid_location");
  }
  return value;
}

async function addressSaveDraft(ctx: Context) {
  if (!isUuid(ctx.body.id)) throw new HttpError(400, "invalid_id");
  const patch = ctx.body.patch;
  if (!patch || typeof patch !== "object" || Array.isArray(patch))
    throw new HttpError(400, "invalid_patch");
  const input = patch as Row;
  const [draft] = await readOwnAddresses(
    ctx,
    [
      { column: "id", op: "eq", value: ctx.body.id },
      { column: "is_draft", op: "eq", value: true },
    ],
    1,
  );
  if (!draft) throw new HttpError(404, "address_not_found");
  const current = await decryptAddressRow(ctx.keyring, draft);

  const plain: Row = {};
  if ("nickname" in input) plain.nickname = optionalText(input.nickname, 80, "invalid_nickname");
  if ("address_type" in input) {
    if (input.address_type !== null && !ADDRESS_TYPES.has(String(input.address_type))) {
      throw new HttpError(400, "invalid_address_type");
    }
    plain.address_type = input.address_type;
  }
  if ("photo_paths" in input) {
    if (!Array.isArray(input.photo_paths) || input.photo_paths.length > 5)
      throw new HttpError(400, "invalid_media_path");
    plain.photo_paths = input.photo_paths.map((path) => mediaPath(path, ctx.user.id));
  }
  if ("voice_note_path" in input) {
    plain.voice_note_path = input.voice_note_path
      ? mediaPath(input.voice_note_path, ctx.user.id)
      : null;
  }
  if ("draft_step" in input) {
    if (
      !Number.isInteger(input.draft_step) ||
      Number(input.draft_step) < 1 ||
      Number(input.draft_step) > 3
    ) {
      throw new HttpError(400, "invalid_draft_step");
    }
    plain.draft_step = input.draft_step;
  }

  const details: Row = {};
  for (const field of ADDRESS_DETAIL_FIELDS) {
    details[field] =
      field in input
        ? optionalText(input[field], ADDRESS_DETAIL_LIMITS[field], "invalid_address_details")
        : current[field];
  }
  const phone =
    "phone" in input
      ? validPhone(optionalText(input.phone, 32, "invalid_phone"), 1)
      : current.phone;
  const latitude = "latitude" in input ? coordinate(input.latitude, 90) : current.latitude;
  const longitude = "longitude" in input ? coordinate(input.longitude, 180) : current.longitude;
  if ((latitude === null) !== (longitude === null)) throw new HttpError(400, "invalid_location");

  const encrypted = await encryptAddressFields(ctx.keyring, {
    details,
    phone: phone ?? null,
    location: latitude !== null && longitude !== null ? { latitude, longitude } : null,
  });
  const values: Row = {
    ...plain,
    ...encrypted,
    // Plaintext is never written; legacy values on this draft are superseded.
    phone: null,
    latitude: null,
    longitude: null,
    ...Object.fromEntries(ADDRESS_DETAIL_FIELDS.map((field) => [field, null])),
  };
  const rows = expectOk(
    await ctx.db.update(
      "store_customer_addresses",
      values,
      [
        { column: "id", op: "eq", value: ctx.body.id },
        { column: "user_id", op: "eq", value: ctx.user.id },
        { column: "is_draft", op: "eq", value: true },
      ],
      ADDRESS_COLUMNS,
    ),
  );
  if (!rows?.[0]) throw new HttpError(404, "address_not_found");
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "address.save_draft",
    "store_customer_addresses",
    1,
    "ok",
  );
  return { address: await publicAddress(ctx.keyring, rows[0]) };
}

async function addressFinalize(ctx: Context) {
  if (!isUuid(ctx.body.id)) throw new HttpError(400, "invalid_id");
  const [draft] = await readOwnAddresses(ctx, [{ column: "id", op: "eq", value: ctx.body.id }], 1);
  if (!draft) throw new HttpError(404, "address_not_found");
  const address = await decryptAddressRow(ctx.keyring, draft);
  // Same content rules as the original finalize_customer_address().
  if (address.latitude === null || address.longitude === null)
    throw new HttpError(400, "address_location_required");
  if ((address.area_street ?? address.formatted_address ?? "").trim().length < 2) {
    throw new HttpError(400, "address_details_required");
  }
  if (phoneDigits(address.phone ?? "").length < 7)
    throw new HttpError(400, "address_phone_required");

  const result = await ctx.db.rpc(
    "finalize_customer_address",
    { p_address_id: ctx.body.id },
    ctx.token,
  );
  if (result.error) {
    const message = result.error.message ?? "";
    const code = [
      "address location required",
      "address type required",
      "address nickname required",
      "address not found",
      "address edit target not found",
    ].find((text) => message.includes(text));
    if (code) throw new HttpError(400, code.replace(/ /g, "_"));
    expectOk(result);
  }
  const saved = result.data as Row | null;
  const [row] = isUuid(saved?.id)
    ? await readOwnAddresses(ctx, [{ column: "id", op: "eq", value: saved?.id }], 1)
    : [];
  await audit(
    ctx.db,
    ctx.user.id,
    "customer",
    "address.finalize",
    "store_customer_addresses",
    row ? 1 : 0,
    "ok",
  );
  return { address: row ? await publicAddress(ctx.keyring, row) : null };
}

// ---------------------------------------------------------------------------
// Staff operations (dashboard role + AAL2 via dashboard_staff_access_ready)
// ---------------------------------------------------------------------------

async function staffDecrypt(
  ctx: Context,
  table: "store_orders" | "store_customers" | "store_sales",
  columns: string,
  decrypt: (keyring: PiiKeyring, row: Row) => Promise<Row>,
) {
  const ids = idList(ctx.body.ids);
  await requireStaff(ctx);
  await enforceRateLimit(ctx.db, "staff", ctx.user.id);
  const rows =
    expectOk(
      await ctx.db.select(table, columns, [{ column: "id", op: "in", value: ids }], {
        userToken: ctx.token,
        limit: MAX_IDS,
      }),
    ) ?? [];
  await audit(ctx.db, ctx.user.id, "staff", String(ctx.body.op), table, rows.length, "ok");
  const records = await Promise.all(
    rows.map(async (row) => ({ id: row.id, ...(await decrypt(ctx.keyring, row)) })),
  );
  return { records };
}

async function supportProfiles(ctx: Context) {
  const ids = idList(ctx.body.ids, MAX_SUPPORT_IDS);
  await requireStaff(ctx);
  await enforceRateLimit(ctx.db, "staff", ctx.user.id);
  // The staff-authorized RPC decides which customers are visible.
  const profiles = (expectOk(
    await ctx.db.rpc("support_customer_profiles", { p_customer_ids: ids }, ctx.token),
  ) ?? []) as Row[];
  const visible = profiles.map((profile) => profile.customer_id).filter(isUuid);
  const phoneRows = visible.length
    ? (expectOk(
        await ctx.db.select("store_customer_profiles", "user_id,phone,phone_enc", [
          { column: "user_id", op: "in", value: visible },
        ]),
      ) ?? [])
    : [];
  const phones = new Map<string, string>();
  for (const row of phoneRows)
    phones.set(String(row.user_id), (await decryptProfileRow(ctx.keyring, row)).phone);
  await audit(
    ctx.db,
    ctx.user.id,
    "staff",
    "support.profiles",
    "store_customer_profiles",
    phoneRows.length,
    "ok",
  );
  return {
    profiles: profiles.map((profile) => ({
      ...profile,
      phone: phones.get(String(profile.customer_id)) ?? "",
    })),
  };
}

async function searchToken(ctx: Context) {
  const phone = optionalText(ctx.body.phone, 40, "invalid_phone");
  await requireStaff(ctx);
  await enforceRateLimit(ctx.db, "search", ctx.user.id);
  const token = phone ? await phoneBlindIndex(ctx.keyring, phone) : null;
  const tokens: string[] = [];
  for (const variant of phone ? phoneSearchVariants(phone) : []) {
    const value = await phoneBlindIndex(ctx.keyring, variant);
    if (value && !tokens.includes(value)) tokens.push(value);
  }
  await audit(ctx.db, ctx.user.id, "staff", "search.token", null, tokens.length, "ok");
  return { token, tokens };
}

/**
 * Exact-match variants for staff phone search: the digits as typed plus the
 * same number with and without the +961 country code or a trunk 0, so a
 * search for "71 000 000" also finds "+961 71 000 000". Matching stays exact
 * on whole numbers; there is no substring search over encrypted phones.
 */
export function phoneSearchVariants(phone: string) {
  const digits = phoneDigits(phone);
  if (digits.length < 6 || digits.length > 32) return [];
  const variants = new Set([digits]);
  let national = digits;
  if (national.startsWith("00961")) national = national.slice(5);
  else if (national.startsWith("961") && national.length >= 10) national = national.slice(3);
  if (national.startsWith("0")) national = national.slice(1);
  if (national.length >= 6 && national.length <= 8) {
    variants.add(national);
    variants.add(`0${national}`);
    variants.add(`961${national}`);
  }
  return [...variants];
}

function crmInput(body: Row) {
  const tags = body.tags === undefined ? [] : body.tags;
  if (
    !Array.isArray(tags) ||
    tags.length > 50 ||
    !tags.every((tag) => typeof tag === "string" && tag.length <= 60)
  ) {
    throw new HttpError(400, "invalid_tags");
  }
  return {
    p_name: optionalText(body.name, 120, "customer_name_required") ?? "",
    p_email: optionalText(body.email, 200, "invalid_email"),
    p_city: optionalText(body.city, 120, "invalid_city"),
    p_tags: tags,
    p_is_vip: body.is_vip === true,
    p_is_blocked: body.is_blocked === true,
    p_internal_notes: optionalText(body.internal_notes, 2000, "invalid_notes"),
  };
}

async function crmWrite(ctx: Context, mode: "create" | "update") {
  const input = crmInput(ctx.body);
  if (input.p_name.length < 2) throw new HttpError(400, "customer_name_required");
  const address = optionalText(ctx.body.default_address, 500, "invalid_address");
  await requireStaff(ctx);
  await enforceRateLimit(ctx.db, "staff", ctx.user.id);
  const addressEnc = address ? await encryptPii(ctx.keyring, "address", address) : null;

  let result: DbResult;
  if (mode === "create") {
    const phone = validPhone(optionalText(ctx.body.phone, 32, "invalid_phone"), 6);
    if (!phone) throw new HttpError(400, "invalid_phone");
    const encrypted = await encryptPhone(ctx.keyring, phone);
    if (!encrypted.bidx) throw new HttpError(400, "invalid_phone");
    result = await ctx.db.rpc("create_store_customer_encrypted", {
      p_actor_user_id: ctx.user.id,
      ...input,
      p_phone_enc: encrypted.enc,
      p_phone_bidx: encrypted.bidx,
      p_default_address_enc: addressEnc,
    });
  } else {
    if (!isUuid(ctx.body.customer_id)) throw new HttpError(400, "invalid_id");
    result = await ctx.db.rpc("update_store_customer_profile_encrypted", {
      p_actor_user_id: ctx.user.id,
      p_customer_id: ctx.body.customer_id,
      ...input,
      p_default_address_enc: addressEnc,
    });
  }
  if (result.error) {
    const code = crmErrorCode(result.error.message);
    await audit(ctx.db, ctx.user.id, "staff", `crm.${mode}`, "store_customers", 0, "error");
    if (code)
      throw new HttpError(
        code === "forbidden" ? 403 : code === "customer_not_found" ? 404 : 409,
        code,
      );
    expectOk(result);
  }
  const row = (Array.isArray(result.data) ? result.data[0] : result.data) as Row | null;
  await audit(ctx.db, ctx.user.id, "staff", `crm.${mode}`, "store_customers", 1, "ok");
  return { id: row?.id ?? null };
}

// ---------------------------------------------------------------------------
// Maintenance (database-issued one-time token; counts only in responses)
// ---------------------------------------------------------------------------

async function maintenance(deps: HandlerDeps, db: PiiDb, token: string, body: Row) {
  const operation = typeof body.op === "string" ? body.op.replace(/^maintenance\./, "") : "";
  if (!MAINTENANCE_OPERATIONS.has(operation)) throw new HttpError(400, "invalid_operation");
  const tokenOperation = operation === "verify_all" ? "verify" : operation;
  const consumed = await db.rpc("consume_pii_maintenance_token", {
    p_token: token,
    p_operation: tokenOperation,
  });
  if (consumed.error || consumed.data !== true)
    throw new HttpError(401, "invalid_maintenance_token");

  if (operation === "status") {
    const status = expectOk(await db.rpc("pii_encryption_status", {}));
    await audit(db, null, "maintenance", "maintenance.status", null, 0, "ok");
    return { status };
  }
  const keyring = await loadKeyring(deps);
  const rpc = async (name: string, args: Record<string, unknown>) =>
    expectOk(await db.rpc(name, args));
  const report = await runPiiMaintenance(keyring, rpc, operation as MaintenanceOperation);
  const rows = Object.values(report).reduce((sum, entry) => sum + entry.updated, 0);
  const clean = Object.values(report).every(
    (entry) => entry.failed === 0 && entry.mismatched === 0,
  );
  await audit(
    db,
    null,
    "maintenance",
    `maintenance.${operation}`,
    null,
    rows,
    clean ? "ok" : "partial",
  );
  return { report, active_key_id: keyring.activeKeyId };
}

async function loadKeyring(deps: HandlerDeps) {
  try {
    return await loadPiiKeyring(deps.env);
  } catch (error) {
    console.error(
      "customer-pii keyring unavailable",
      error instanceof PiiCryptoError ? error.code : "unknown",
    );
    throw new HttpError(503, "pii_not_configured");
  }
}

const CUSTOMER_OPS: Record<string, (ctx: Context) => Promise<Row>> = {
  "profile.get": profileGet,
  "profile.ensure": profileEnsure,
  "profile.update": profileUpdate,
  "addresses.list": addressesList,
  "addresses.get": addressGet,
  "addresses.draft": addressDraft,
  "address.save_draft": addressSaveDraft,
  "address.finalize": addressFinalize,
};

const STAFF_OPS: Record<string, (ctx: Context) => Promise<Row>> = {
  "orders.decrypt": (ctx) => staffDecrypt(ctx, "store_orders", ORDER_COLUMNS, decryptOrderRow),
  "customers.decrypt": (ctx) =>
    staffDecrypt(ctx, "store_customers", CUSTOMER_COLUMNS, decryptCustomerRow),
  "sales.decrypt": (ctx) => staffDecrypt(ctx, "store_sales", SALE_COLUMNS, decryptSaleRow),
  "support.profiles": supportProfiles,
  "search.token": searchToken,
  "crm.create": (ctx) => crmWrite(ctx, "create"),
  "crm.update": (ctx) => crmWrite(ctx, "update"),
};

export function createHandler(deps: HandlerDeps) {
  return async (req: Request): Promise<Response> => {
    const json = (status: number, body: Row, extra?: HeadersInit) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...responseHeaders(req, deps.env), ...(extra ?? {}) },
      });

    const origin = req.headers.get("origin")?.trim() || "";
    if (!isAllowedOrigin(origin, deps.env)) return json(403, { error: "origin_not_allowed" });
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: responseHeaders(req, deps.env) });
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (!(req.headers.get("content-type")?.toLowerCase() || "").includes("application/json")) {
      return json(415, { error: "content_type_required" });
    }
    if (!deps.db) return json(500, { error: "server_not_configured" });
    const db = deps.db;

    try {
      const maintenanceToken = req.headers.get("x-pii-maintenance-token")?.trim() || "";
      const userToken = maintenanceToken ? "" : bearerToken(req);
      if (!maintenanceToken && !userToken) return json(401, { error: "authentication_required" });

      let body: Row;
      try {
        const parsed = JSON.parse(await readBoundedText(req, MAX_BODY_BYTES));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          return json(400, { error: "invalid_payload" });
        body = parsed as Row;
      } catch (error) {
        if (error instanceof RequestBodyTooLargeError)
          return json(413, { error: "payload_too_large" });
        return json(400, { error: "invalid_json" });
      }

      if (maintenanceToken)
        return json(200, { ok: true, ...(await maintenance(deps, db, maintenanceToken, body)) });

      const op = typeof body.op === "string" ? body.op : "";
      const handler = CUSTOMER_OPS[op] ?? STAFF_OPS[op];
      if (!handler) return json(400, { error: "invalid_operation" });

      const user = await db.getUser(userToken);
      if (!user) return json(401, { error: "invalid_session" });
      if (CUSTOMER_OPS[op]) await enforceRateLimit(db, "customer", user.id);
      const keyring = await loadKeyring(deps);
      return json(200, {
        ok: true,
        ...(await handler({ deps, db, keyring, user, token: userToken, body })),
      });
    } catch (error) {
      if (error instanceof HttpError) {
        const extra =
          error.status === 429 ? { "Retry-After": String(RATE_WINDOW_SECONDS) } : undefined;
        return json(error.status, { error: error.code }, extra);
      }
      // Crypto failures (tampering, unknown key) surface as a generic error.
      console.error(
        "customer-pii failed",
        error instanceof PiiCryptoError ? error.code : "unexpected",
      );
      return json(500, { error: "pii_unavailable" });
    }
  };
}
