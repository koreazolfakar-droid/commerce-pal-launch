/**
 * Customer PII field encryption (server-only).
 *
 * - AES-256-GCM, 96-bit random IV per operation, 128-bit tag (WebCrypto).
 * - Versioned envelope: pii1.<keyId>.<iv b64url>.<ciphertext||tag b64url>
 * - AAD binds the format version, key id and field class, so a ciphertext can
 *   never be replayed as another field class or re-labelled with another key.
 * - Keys come only from Edge Function secrets:
 *     PII_ENC_KEY_K1 … PII_ENC_KEY_K9   base64, exactly 32 random bytes each
 *     PII_ENC_ACTIVE_KEY_ID              optional, defaults to "k1"
 *     PII_INDEX_KEY                      base64, 32 bytes, HMAC root (separate)
 *   Phone blind indexes and request fingerprints use HKDF-derived subkeys of
 *   PII_INDEX_KEY with distinct labels; encryption keys are never reused for
 *   hashing and the index key must differ from every encryption key.
 *
 * Nothing in this module logs, and errors never contain plaintext or key data.
 * The module is runtime-neutral (Deno Edge Functions and Node tests).
 */

export type PiiField = "phone" | "address" | "location" | "address_details" | "person_name" | "email";

export const PII_FIELDS: readonly PiiField[] = ["phone", "address", "location", "address_details", "person_name", "email"];

const MAX_PLAINTEXT_CHARS: Record<PiiField, number> = {
  phone: 64,
  address: 1_000,
  location: 200,
  address_details: 6_000,
  person_name: 200,
  email: 254,
};

export const PII_ENVELOPE_PATTERN =
  /^pii1\.(k[1-9][0-9]{0,3})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{22,32768})$/;
export const PHONE_BLIND_INDEX_PATTERN = /^pb1\.[A-Za-z0-9_-]{43}$/;
export const FINGERPRINT_PATTERN = /^fp1\.[A-Za-z0-9_-]{43}$/;

const MAX_KEY_SLOTS = 9;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export class PiiCryptoError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = "PiiCryptoError";
    this.code = code;
  }
}

export type PiiKeyring = {
  readonly activeKeyId: string;
  readonly keyIds: readonly string[];
  readonly encryptionKeys: ReadonlyMap<string, CryptoKey>;
  readonly phoneIndexKey: CryptoKey;
  readonly fingerprintKey: CryptoKey;
};

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeKeyMaterial(raw: string | undefined, code: string): Uint8Array<ArrayBuffer> {
  const value = raw?.trim() ?? "";
  if (!value || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) throw new PiiCryptoError(code);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64Url(value.replace(/=+$/, ""));
  } catch {
    throw new PiiCryptoError(code);
  }
  if (bytes.length !== 32 || bytes.every((byte) => byte === 0)) throw new PiiCryptoError(code);
  return bytes;
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

async function deriveHmacKey(root: CryptoKey, label: string): Promise<CryptoKey> {
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("spacecall-pii-index-v1"),
      info: encoder.encode(label),
    },
    root,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
}

/**
 * Builds the keyring from an environment getter (Deno.env.get in production).
 * Fails closed with a code-only error when any secret is missing or malformed.
 */
export async function loadPiiKeyring(
  getEnv: (name: string) => string | undefined,
): Promise<PiiKeyring> {
  const rawKeys = new Map<string, Uint8Array<ArrayBuffer>>();
  for (let slot = 1; slot <= MAX_KEY_SLOTS; slot += 1) {
    const raw = getEnv(`PII_ENC_KEY_K${slot}`);
    if (raw === undefined || raw.trim() === "") continue;
    rawKeys.set(`k${slot}`, decodeKeyMaterial(raw, "pii_encryption_key_invalid"));
  }
  if (rawKeys.size === 0) throw new PiiCryptoError("pii_encryption_key_missing");

  const activeKeyId = (getEnv("PII_ENC_ACTIVE_KEY_ID")?.trim() || "k1").toLowerCase();
  if (!rawKeys.has(activeKeyId)) throw new PiiCryptoError("pii_active_key_missing");

  const indexRaw = decodeKeyMaterial(getEnv("PII_INDEX_KEY"), "pii_index_key_invalid");
  const seen: Uint8Array[] = [];
  for (const bytes of [...rawKeys.values(), indexRaw]) {
    if (seen.some((other) => sameBytes(other, bytes))) throw new PiiCryptoError("pii_key_reuse");
    seen.push(bytes);
  }

  const encryptionKeys = new Map<string, CryptoKey>();
  for (const [keyId, bytes] of rawKeys) {
    encryptionKeys.set(
      keyId,
      await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM", length: 256 }, false, [
        "encrypt",
        "decrypt",
      ]),
    );
  }
  const indexRoot = await crypto.subtle.importKey("raw", indexRaw, "HKDF", false, ["deriveKey"]);
  return {
    activeKeyId,
    keyIds: [...encryptionKeys.keys()],
    encryptionKeys,
    phoneIndexKey: await deriveHmacKey(indexRoot, "spacecall/pii/phone-blind-index/v1"),
    fingerprintKey: await deriveHmacKey(indexRoot, "spacecall/pii/request-fingerprint/v1"),
  };
}

function additionalData(keyId: string, field: PiiField) {
  return encoder.encode(`spacecall|pii1|${keyId}|${field}`);
}

function assertField(field: string): asserts field is PiiField {
  if (!(PII_FIELDS as readonly string[]).includes(field))
    throw new PiiCryptoError("pii_field_invalid");
}

export async function encryptPii(
  keyring: PiiKeyring,
  field: PiiField,
  plaintext: string,
  keyId: string = keyring.activeKeyId,
): Promise<string> {
  assertField(field);
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new PiiCryptoError("pii_plaintext_invalid");
  }
  if (plaintext.length > MAX_PLAINTEXT_CHARS[field])
    throw new PiiCryptoError("pii_plaintext_too_long");
  const key = keyring.encryptionKeys.get(keyId);
  if (!key) throw new PiiCryptoError("pii_key_unknown");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: additionalData(keyId, field), tagLength: 128 },
      key,
      encoder.encode(plaintext),
    ),
  );
  return `pii1.${keyId}.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

export function isPiiEnvelope(value: unknown): value is string {
  return typeof value === "string" && PII_ENVELOPE_PATTERN.test(value);
}

export function envelopeKeyId(envelope: string): string {
  const match = PII_ENVELOPE_PATTERN.exec(envelope);
  if (!match) throw new PiiCryptoError("pii_envelope_invalid");
  return match[1];
}

export async function decryptPii(
  keyring: PiiKeyring,
  field: PiiField,
  envelope: string,
): Promise<string> {
  assertField(field);
  const match = typeof envelope === "string" ? PII_ENVELOPE_PATTERN.exec(envelope) : null;
  if (!match) throw new PiiCryptoError("pii_envelope_invalid");
  const [, keyId, ivText, ciphertextText] = match;
  const key = keyring.encryptionKeys.get(keyId);
  if (!key) throw new PiiCryptoError("pii_key_unknown");
  const iv = fromBase64Url(ivText);
  const ciphertext = fromBase64Url(ciphertextText);
  if (iv.length !== 12 || ciphertext.length < 17) throw new PiiCryptoError("pii_envelope_invalid");
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: additionalData(keyId, field), tagLength: 128 },
      key,
      ciphertext,
    );
  } catch {
    // Authentication failure: wrong key, wrong field class, or tampering.
    throw new PiiCryptoError("pii_authentication_failed");
  }
  try {
    return decoder.decode(plaintext);
  } catch {
    throw new PiiCryptoError("pii_plaintext_invalid");
  }
}

/** Re-encrypts with the active key; returns the input when it already uses it. */
export async function rewrapPii(keyring: PiiKeyring, field: PiiField, envelope: string) {
  if (envelopeKeyId(envelope) === keyring.activeKeyId) return envelope;
  return encryptPii(keyring, field, await decryptPii(keyring, field, envelope));
}

/** Matches PostgreSQL private.normalize_customer_phone: digits only. */
export function phoneDigits(phone: string): string {
  return String(phone ?? "").replace(/[^0-9]+/g, "");
}

async function hmac(key: CryptoKey, message: string) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Deterministic exact-match index for a phone number; null when too short. */
export async function phoneBlindIndex(keyring: PiiKeyring, phone: string): Promise<string | null> {
  const digits = phoneDigits(phone);
  if (digits.length < 6 || digits.length > 32) return null;
  return `pb1.${toBase64Url(await hmac(keyring.phoneIndexKey, `phone|${digits}`))}`;
}

/** Deterministic keyed fingerprint (idempotency comparisons only, never lookup). */
export async function piiFingerprint(keyring: PiiKeyring, label: string, value: string) {
  return `fp1.${toBase64Url(await hmac(keyring.fingerprintKey, `${label}|${value}`))}`;
}

export type DeliveryLocation = { latitude: number; longitude: number; accuracy?: number };

/** Canonical, validated JSON text for a precise location (fixed key order). */
export function serializeLocation(location: DeliveryLocation): string {
  const { latitude, longitude, accuracy } = location ?? ({} as DeliveryLocation);
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    (accuracy !== undefined &&
      accuracy !== null &&
      (typeof accuracy !== "number" ||
        !Number.isFinite(accuracy) ||
        accuracy < 0 ||
        accuracy > 100_000))
  ) {
    throw new PiiCryptoError("pii_location_invalid");
  }
  return JSON.stringify(
    accuracy === undefined || accuracy === null
      ? { latitude, longitude }
      : { latitude, longitude, accuracy },
  );
}

export function parseLocation(text: string): DeliveryLocation {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new PiiCryptoError("pii_location_invalid");
  }
  const record = value as DeliveryLocation;
  serializeLocation(record);
  return record;
}
