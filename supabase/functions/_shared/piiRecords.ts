// Record-level helpers that map customer PII between database rows and
// ciphertext envelopes. Shared by the customer-pii gateway, create-order,
// customer-orders and the maintenance (backfill/verify/rewrap/restore) runner.
//
// Nothing in this module logs, and errors carry codes only (never values).

import {
  decryptPii,
  encryptPii,
  isPiiEnvelope,
  parseLocation,
  phoneBlindIndex,
  piiFingerprint,
  PiiCryptoError,
  serializeLocation,
  type DeliveryLocation,
  type PiiField,
  type PiiKeyring,
} from "./piiCrypto.ts";

export const ADDRESS_DETAIL_FIELDS = [
  "formatted_address",
  "area_street",
  "building_name",
  "building_number",
  "floor",
  "unit",
  "door_details",
  "delivery_instructions",
  "place_id",
] as const;

export type AddressDetailField = (typeof ADDRESS_DETAIL_FIELDS)[number];
export type AddressDetails = Record<AddressDetailField, string | null>;

export const ADDRESS_DETAIL_LIMITS: Record<AddressDetailField, number> = {
  formatted_address: 500,
  area_street: 300,
  building_name: 200,
  building_number: 60,
  floor: 60,
  unit: 60,
  door_details: 300,
  delivery_instructions: 1000,
  place_id: 300,
};

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Canonical JSON (fixed key order, empty strings as null) for address details. */
export function serializeAddressDetails(
  details: Partial<Record<AddressDetailField, unknown>>,
  options: { enforceFieldLimits?: boolean } = {},
): string | null {
  const enforce = options.enforceFieldLimits !== false;
  const canonical = {} as AddressDetails;
  let present = false;
  for (const field of ADDRESS_DETAIL_FIELDS) {
    const value = text(details[field]);
    if (enforce && value !== null && value.length > ADDRESS_DETAIL_LIMITS[field]) {
      throw new PiiCryptoError("pii_plaintext_too_long");
    }
    canonical[field] = value;
    if (value !== null) present = true;
  }
  return present ? JSON.stringify(canonical) : null;
}

export function parseAddressDetails(value: string): AddressDetails {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new PiiCryptoError("pii_plaintext_invalid");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PiiCryptoError("pii_plaintext_invalid");
  }
  const record = parsed as Record<string, unknown>;
  const details = {} as AddressDetails;
  for (const field of ADDRESS_DETAIL_FIELDS) details[field] = text(record[field]);
  return details;
}

export function legacyAddressDetails(row: Row): AddressDetails {
  const details = {} as AddressDetails;
  for (const field of ADDRESS_DETAIL_FIELDS) details[field] = text(row[field]);
  return details;
}

export function legacyLocation(value: unknown): DeliveryLocation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const latitude = finiteNumber(record.latitude);
  const longitude = finiteNumber(record.longitude);
  if (latitude === null || longitude === null) return null;
  const accuracy = finiteNumber(record.accuracy);
  return accuracy === null ? { latitude, longitude } : { latitude, longitude, accuracy };
}

async function maybeDecrypt(keyring: PiiKeyring, field: PiiField, envelope: unknown) {
  return isPiiEnvelope(envelope) ? await decryptPii(keyring, field, envelope) : null;
}

async function maybeEncrypt(keyring: PiiKeyring, field: PiiField, value: string | null) {
  return value === null ? null : await encryptPii(keyring, field, value);
}

// ---------------------------------------------------------------------------
// Encryption and decryption of whole rows
// ---------------------------------------------------------------------------

export type EncryptedPhone = { enc: string; bidx: string | null };

export async function encryptPhone(keyring: PiiKeyring, phone: string): Promise<EncryptedPhone> {
  return {
    enc: await encryptPii(keyring, "phone", phone),
    bidx: await phoneBlindIndex(keyring, phone),
  };
}

export async function decryptOrderRow(keyring: PiiKeyring, row: Row) {
  const location = await maybeDecrypt(keyring, "location", row.delivery_location_enc);
  return {
    customer_phone:
      (await maybeDecrypt(keyring, "phone", row.customer_phone_enc)) ??
      text(row.customer_phone) ??
      "",
    delivery_address:
      (await maybeDecrypt(keyring, "address", row.delivery_address_enc)) ??
      text(row.delivery_address),
    delivery_location:
      location !== null ? parseLocation(location) : legacyLocation(row.delivery_location),
  };
}

export async function decryptCustomerRow(keyring: PiiKeyring, row: Row) {
  return {
    phone: (await maybeDecrypt(keyring, "phone", row.phone_enc)) ?? text(row.phone) ?? "",
    default_address:
      (await maybeDecrypt(keyring, "address", row.default_address_enc)) ??
      text(row.default_address),
  };
}

export async function decryptSaleRow(keyring: PiiKeyring, row: Row) {
  return {
    customer_phone:
      (await maybeDecrypt(keyring, "phone", row.customer_phone_enc)) ??
      text(row.customer_phone) ??
      "",
  };
}

export async function decryptProfileRow(keyring: PiiKeyring, row: Row) {
  return { phone: (await maybeDecrypt(keyring, "phone", row.phone_enc)) ?? text(row.phone) ?? "" };
}

export async function decryptAddressRow(keyring: PiiKeyring, row: Row) {
  const detailsText = await maybeDecrypt(keyring, "address_details", row.address_details_enc);
  const details =
    detailsText !== null ? parseAddressDetails(detailsText) : legacyAddressDetails(row);
  const locationText = await maybeDecrypt(keyring, "location", row.location_enc);
  const location =
    locationText !== null
      ? parseLocation(locationText)
      : legacyLocation({ latitude: row.latitude, longitude: row.longitude });
  return {
    ...details,
    phone: (await maybeDecrypt(keyring, "phone", row.phone_enc)) ?? text(row.phone),
    latitude: location?.latitude ?? null,
    longitude: location?.longitude ?? null,
  };
}

export async function encryptAddressFields(
  keyring: PiiKeyring,
  fields: {
    details: Partial<Record<AddressDetailField, unknown>>;
    phone: string | null;
    location: DeliveryLocation | null;
  },
) {
  return {
    address_details_enc: await maybeEncrypt(
      keyring,
      "address_details",
      serializeAddressDetails(fields.details),
    ),
    phone_enc: await maybeEncrypt(keyring, "phone", text(fields.phone)),
    location_enc: fields.location
      ? await encryptPii(keyring, "location", serializeLocation(fields.location))
      : null,
  };
}

/**
 * Replaces the shopper's phone, address and precise location with AES-256-GCM
 * envelopes. The database only ever receives ciphertext plus keyed
 * fingerprints (deterministic per plaintext, so idempotent retries still match).
 */
export async function encryptOrderPayload(keyring: PiiKeyring, payload: Record<string, unknown>) {
  const customer = payload.customer as Record<string, unknown>;
  const phone = (customer.phone as string).trim();
  const address = (customer.address as string).trim();
  const location = payload.delivery_location as DeliveryLocation | null | undefined;
  const locationText = location ? serializeLocation(location) : null;
  const encryptedPhone = await encryptPhone(keyring, phone);
  if (!encryptedPhone.bidx) throw new PiiCryptoError("pii_plaintext_invalid");

  const { phone: _phone, address: _address, ...rest } = customer;
  const { delivery_location: _location, ...payloadRest } = payload;
  return {
    ...payloadRest,
    customer: {
      ...rest,
      phone_fp: await piiFingerprint(keyring, "order-phone", phone.replace(/\D/g, "")),
      address_fp: await piiFingerprint(keyring, "order-address", address),
    },
    ...(locationText
      ? { delivery_location: { fp: await piiFingerprint(keyring, "order-location", locationText) } }
      : {}),
    pii: {
      phone_enc: encryptedPhone.enc,
      phone_bidx: encryptedPhone.bidx,
      address_enc: await encryptPii(keyring, "address", address),
      ...(locationText
        ? { location_enc: await encryptPii(keyring, "location", locationText) }
        : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Maintenance column groups: how each table's plaintext maps to ciphertext.
// ---------------------------------------------------------------------------

export type PiiTable =
  | "store_orders"
  | "store_customers"
  | "store_customer_addresses"
  | "store_customer_profiles"
  | "store_sales";

export const PII_TABLES: readonly PiiTable[] = [
  "store_orders",
  "store_customers",
  "store_customer_addresses",
  "store_customer_profiles",
  "store_sales",
];

type Group = {
  enc: string;
  bidx?: string;
  field: PiiField;
  /** Canonical plaintext for this group, or null when the row has none. */
  plaintext(plain: Row): string | null;
  /** Plaintext column values to restore from the canonical plaintext. */
  restore(value: string): Row;
};

const phoneGroup = (column: string, enc: string, bidx?: string): Group => ({
  enc,
  bidx,
  field: "phone",
  plaintext: (plain) => text(plain[column]),
  restore: (value) => ({ [column]: value }),
});

const addressGroup = (column: string, enc: string): Group => ({
  enc,
  field: "address",
  plaintext: (plain) => text(plain[column]),
  restore: (value) => ({ [column]: value }),
});

export const PII_GROUPS: Record<PiiTable, readonly Group[]> = {
  store_orders: [
    phoneGroup("customer_phone", "customer_phone_enc", "customer_phone_bidx"),
    addressGroup("delivery_address", "delivery_address_enc"),
    {
      enc: "delivery_location_enc",
      field: "location",
      plaintext: (plain) => {
        if (plain.delivery_location === null || plain.delivery_location === undefined) return null;
        const location = legacyLocation(plain.delivery_location);
        if (!location) throw new PiiCryptoError("pii_location_invalid");
        return serializeLocation(location);
      },
      restore: (value) => ({ delivery_location: parseLocation(value) }),
    },
  ],
  store_customers: [
    phoneGroup("phone", "phone_enc", "phone_bidx"),
    addressGroup("default_address", "default_address_enc"),
  ],
  store_customer_addresses: [
    phoneGroup("phone", "phone_enc"),
    {
      enc: "address_details_enc",
      field: "address_details",
      // Legacy rows are preserved as-is; per-field UI limits apply to new writes only.
      plaintext: (plain) => serializeAddressDetails(plain, { enforceFieldLimits: false }),
      restore: (value) => parseAddressDetails(value),
    },
    {
      enc: "location_enc",
      field: "location",
      plaintext: (plain) => {
        if (plain.latitude === null && plain.longitude === null) return null;
        const location = legacyLocation({ latitude: plain.latitude, longitude: plain.longitude });
        if (!location) throw new PiiCryptoError("pii_location_invalid");
        return serializeLocation(location);
      },
      restore: (value) => {
        const location = parseLocation(value);
        return { latitude: location.latitude, longitude: location.longitude };
      },
    },
  ],
  store_customer_profiles: [phoneGroup("phone", "phone_enc", "phone_bidx")],
  store_sales: [phoneGroup("customer_phone", "customer_phone_enc", "customer_phone_bidx")],
};

/** Canonical comparison form of a decrypted value for its field. */
export function canonicalPlaintext(field: PiiField, value: string) {
  if (field === "location") return serializeLocation(parseLocation(value));
  if (field === "address_details") {
    return serializeAddressDetails(parseAddressDetails(value), { enforceFieldLimits: false });
  }
  return value;
}
