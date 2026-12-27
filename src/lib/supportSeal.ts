/**
 * Envelope encryption for support chats (AES-256-GCM, Web Crypto only).
 *
 * Each chat has a random key; the master key wraps it and exists only as a secret of the
 * site's Worker and in the owner's backup. Additional data ties every value to the place it
 * was written for, so a value copied to another customer, message or field does not open.
 */
export type SealPlace = {
  customer: string;
  sender: string;
  /** The message's client request id, or its id when it has none. */
  ref: string;
  field: "body" | "context" | "note";
  keyId: string;
};

/** OpenPGP values written by the database start with 0xc3, so the two never mix. */
const FORMAT = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

/**
 * The Worker's secrets that can hold a master key. A new key goes into a free one next to the key in
 * use. The last two start differently because Cloudflare cuts names short on a phone.
 */
export const MASTER_KEY_SECRETS = [
  "SUPPORT_CHAT_MASTER_KEY",
  "SUPPORT_CHAT_MASTER_KEY_PREVIOUS",
  "A_CHAT_KEY",
  "B_CHAT_KEY",
] as const;

export function newMasterKey(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(32)));
}

export function parseMasterKey(value: unknown): Uint8Array<ArrayBuffer> {
  const text = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9+/]{43}=$/.test(text)) throw new Error("Invalid support chat master key");
  return fromBase64(text);
}

/** A fingerprint that is safe to show and store: it names the key without revealing it. */
export async function masterKeyId(master: Uint8Array): Promise<string> {
  const label = encoder.encode("space-call-chat|master-id|");
  const input = new Uint8Array(label.length + master.length);
  input.set(label);
  input.set(master, label.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return Array.from(digest.subarray(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function importKey(raw: Uint8Array, usage: "encrypt" | "decrypt") {
  return crypto.subtle.importKey("raw", new Uint8Array(raw), "AES-GCM", false, [usage]);
}

async function seal(raw: Uint8Array, plain: Uint8Array, additional: string) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(additional) },
    await importKey(raw, "encrypt"),
    new Uint8Array(plain),
  );
  const out = new Uint8Array(1 + IV_BYTES + sealed.byteLength);
  out[0] = FORMAT;
  out.set(iv, 1);
  out.set(new Uint8Array(sealed), 1 + IV_BYTES);
  return out;
}

async function open(raw: Uint8Array, value: Uint8Array, additional: string) {
  if (value[0] !== FORMAT || value.length < 1 + IV_BYTES + TAG_BYTES)
    throw new Error("Unknown sealed value");
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: value.slice(1, 1 + IV_BYTES),
      additionalData: encoder.encode(additional),
    },
    await importKey(raw, "decrypt"),
    value.slice(1 + IV_BYTES),
  );
  return new Uint8Array(plain);
}

const placeText = (place: SealPlace) =>
  ["space-call-chat", "v1", place.field, place.customer, place.sender, place.ref, place.keyId].join(
    "|",
  );
const keyText = (place: { customer: string; keyId: string }) =>
  ["space-call-chat", "v1", "key", place.customer, place.keyId].join("|");

export async function sealText(chatKey: Uint8Array, text: string, place: SealPlace) {
  return seal(chatKey, encoder.encode(text), placeText(place));
}

export async function openText(chatKey: Uint8Array, value: Uint8Array, place: SealPlace) {
  return decoder.decode(await open(chatKey, value, placeText(place)));
}

export async function wrapChatKey(
  master: Uint8Array,
  chatKey: Uint8Array,
  place: { customer: string; keyId: string },
) {
  return seal(master, chatKey, keyText(place));
}

export async function unwrapChatKey(
  master: Uint8Array,
  wrapped: Uint8Array,
  place: { customer: string; keyId: string },
) {
  return open(master, wrapped, keyText(place));
}
