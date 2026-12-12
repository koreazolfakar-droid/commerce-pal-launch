import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import {
  PiiCryptoError,
  decryptPii,
  encryptPii,
  envelopeKeyId,
  fromBase64Url,
  isPiiEnvelope,
  loadPiiKeyring,
  parseLocation,
  phoneBlindIndex,
  piiFingerprint,
  rewrapPii,
  serializeLocation,
  toBase64Url,
} from "../supabase/functions/_shared/piiCrypto.ts";

// Test-only random keys generated per run; never real or reused material.
const key = () => randomBytes(32).toString("base64");
const K1 = key();
const K2 = key();
const INDEX = key();
const env = (values) => (name) => values[name];
const ring = (extra = {}) => loadPiiKeyring(env({ PII_ENC_KEY_K1: K1, PII_INDEX_KEY: INDEX, ...extra }));

const rejectsWith = (promise, code) =>
  assert.rejects(promise, (error) => error instanceof PiiCryptoError && error.code === code);

test("round-trips every field class, including Arabic and long values", async () => {
  const keyring = await ring();
  const samples = {
    phone: "+961 81 813 805",
    address: "بيروت، الحمرا، شارع بلس، بناية ١٢ — floor 3",
    location: serializeLocation({ latitude: 33.8938, longitude: 35.5018, accuracy: 12.5 }),
    address_details: JSON.stringify({ area_street: "x".repeat(240), floor: "3" }),
  };
  for (const [field, plaintext] of Object.entries(samples)) {
    const envelope = await encryptPii(keyring, field, plaintext);
    assert.ok(isPiiEnvelope(envelope), field);
    assert.ok(!envelope.includes(plaintext), "ciphertext must not contain plaintext");
    assert.equal(await decryptPii(keyring, field, envelope), plaintext);
  }
});

test("envelope is versioned and carries the key id; IV is 96-bit, tag 128-bit", async () => {
  const keyring = await ring();
  const envelope = await encryptPii(keyring, "phone", "70123456");
  const [version, keyId, iv, body] = envelope.split(".");
  assert.equal(version, "pii1");
  assert.equal(keyId, "k1");
  assert.equal(fromBase64Url(iv).length, 12);
  assert.equal(fromBase64Url(body).length, "70123456".length + 16);
  assert.equal(envelopeKeyId(envelope), "k1");
});

test("nonces are unique across 5,000 encryptions of the same value", async () => {
  const keyring = await ring();
  const ivs = new Set();
  const envelopes = new Set();
  for (let index = 0; index < 5000; index += 1) {
    const envelope = await encryptPii(keyring, "phone", "70123456");
    ivs.add(envelope.split(".")[2]);
    envelopes.add(envelope);
  }
  assert.equal(ivs.size, 5000);
  assert.equal(envelopes.size, 5000, "identical plaintexts never produce identical ciphertexts");
});

test("authentication tag rejects any tampering of IV, ciphertext or tag", async () => {
  const keyring = await ring();
  const envelope = await encryptPii(keyring, "address", "Hamra street 12");
  const [version, keyId, iv, body] = envelope.split(".");
  const flip = (text, position) => {
    const bytes = fromBase64Url(text);
    bytes[position] ^= 0x01;
    return toBase64Url(bytes);
  };
  const bodyBytes = fromBase64Url(body);
  const tampered = [
    [version, keyId, flip(iv, 0), body],
    [version, keyId, iv, flip(body, 0)],
    [version, keyId, iv, flip(body, bodyBytes.length - 1)],
    [version, keyId, iv, toBase64Url(bodyBytes.slice(0, -1))],
  ];
  for (const parts of tampered) {
    await rejectsWith(decryptPii(keyring, "address", parts.join(".")), "pii_authentication_failed");
  }
});

test("AAD binds the field class and key id", async () => {
  const keyring = await ring({ PII_ENC_KEY_K2: K2 });
  const phone = await encryptPii(keyring, "phone", "70123456");
  await rejectsWith(decryptPii(keyring, "address", phone), "pii_authentication_failed");
  // Relabelling a k1 ciphertext as k2 must fail even though k2 exists.
  await rejectsWith(decryptPii(keyring, "phone", phone.replace(".k1.", ".k2.")), "pii_authentication_failed");
});

test("wrong key and malformed envelopes fail closed without leaking data", async () => {
  const keyring = await ring();
  const other = await loadPiiKeyring(env({ PII_ENC_KEY_K1: key(), PII_INDEX_KEY: key() }));
  const envelope = await encryptPii(keyring, "phone", "70123456");
  await rejectsWith(decryptPii(other, "phone", envelope), "pii_authentication_failed");
  await rejectsWith(decryptPii(keyring, "phone", envelope.replace(".k1.", ".k7.")), "pii_key_unknown");
  for (const bad of ["", "pii1.k1.short.x", "70123456", "pii2" + envelope.slice(4), null]) {
    await rejectsWith(decryptPii(keyring, "phone", bad), "pii_envelope_invalid");
  }
  try {
    await decryptPii(other, "phone", envelope);
  } catch (error) {
    assert.doesNotMatch(String(error.message) + String(error.stack), /70123456/);
  }
});

test("keyring validation: missing, short, zero and reused keys are rejected", async () => {
  await rejectsWith(loadPiiKeyring(env({ PII_INDEX_KEY: INDEX })), "pii_encryption_key_missing");
  await rejectsWith(
    loadPiiKeyring(env({ PII_ENC_KEY_K1: randomBytes(16).toString("base64"), PII_INDEX_KEY: INDEX })),
    "pii_encryption_key_invalid",
  );
  await rejectsWith(
    loadPiiKeyring(env({ PII_ENC_KEY_K1: Buffer.alloc(32).toString("base64"), PII_INDEX_KEY: INDEX })),
    "pii_encryption_key_invalid",
  );
  await rejectsWith(loadPiiKeyring(env({ PII_ENC_KEY_K1: K1 })), "pii_index_key_invalid");
  await rejectsWith(loadPiiKeyring(env({ PII_ENC_KEY_K1: K1, PII_INDEX_KEY: K1 })), "pii_key_reuse");
  await rejectsWith(
    loadPiiKeyring(env({ PII_ENC_KEY_K1: K1, PII_ENC_KEY_K2: K1, PII_INDEX_KEY: INDEX })),
    "pii_key_reuse",
  );
  await rejectsWith(
    loadPiiKeyring(env({ PII_ENC_KEY_K1: K1, PII_ENC_ACTIVE_KEY_ID: "k2", PII_INDEX_KEY: INDEX })),
    "pii_active_key_missing",
  );
});

test("blind index: deterministic, digit-normalized, keyed and separate from fingerprints", async () => {
  const keyring = await ring();
  const a = await phoneBlindIndex(keyring, "+961 81-813-805");
  assert.match(a, /^pb1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(a, await phoneBlindIndex(keyring, "96181813805"));
  assert.notEqual(a, await phoneBlindIndex(keyring, "96181813806"));
  assert.equal(await phoneBlindIndex(keyring, "12345"), null, "too short to index");
  const otherIndex = await loadPiiKeyring(env({ PII_ENC_KEY_K1: K1, PII_INDEX_KEY: key() }));
  assert.notEqual(a, await phoneBlindIndex(otherIndex, "96181813805"), "index depends on the key");
  // Rotating encryption keys must not change the blind index.
  const rotated = await ring({ PII_ENC_KEY_K2: K2, PII_ENC_ACTIVE_KEY_ID: "k2" });
  assert.equal(a, await phoneBlindIndex(rotated, "96181813805"));
  const fingerprint = await piiFingerprint(keyring, "phone", "96181813805");
  assert.match(fingerprint, /^fp1\./);
  assert.notEqual(fingerprint.slice(4), a.slice(4), "HKDF subkeys are distinct");
});

test("key rotation: old ciphertexts stay readable, rewrap moves them to the active key", async () => {
  const before = await ring();
  const legacy = await encryptPii(before, "address", "Achrafieh, Sassine square");
  const rotated = await ring({ PII_ENC_KEY_K2: K2, PII_ENC_ACTIVE_KEY_ID: "k2" });
  assert.equal(await decryptPii(rotated, "address", legacy), "Achrafieh, Sassine square");
  const fresh = await encryptPii(rotated, "address", "new");
  assert.equal(envelopeKeyId(fresh), "k2");
  const rewrapped = await rewrapPii(rotated, "address", legacy);
  assert.equal(envelopeKeyId(rewrapped), "k2");
  assert.equal(await decryptPii(rotated, "address", rewrapped), "Achrafieh, Sassine square");
  assert.equal(await rewrapPii(rotated, "address", rewrapped), rewrapped, "idempotent");
  // After k1 is retired, only rewrapped values remain readable.
  const retired = await loadPiiKeyring(
    env({ PII_ENC_KEY_K2: K2, PII_ENC_ACTIVE_KEY_ID: "k2", PII_INDEX_KEY: INDEX }),
  );
  assert.equal(await decryptPii(retired, "address", rewrapped), "Achrafieh, Sassine square");
  await rejectsWith(decryptPii(retired, "address", legacy), "pii_key_unknown");
});

test("recovery: an escrowed copy of the same key material decrypts existing data", async () => {
  const original = await ring();
  const envelope = await encryptPii(original, "phone", "03123456");
  const restoredFromEscrow = await loadPiiKeyring(
    env({ PII_ENC_KEY_K1: Buffer.from(K1, "base64").toString("base64url"), PII_INDEX_KEY: INDEX }),
  );
  assert.equal(await decryptPii(restoredFromEscrow, "phone", envelope), "03123456");
  assert.equal(
    await phoneBlindIndex(restoredFromEscrow, "03123456"),
    await phoneBlindIndex(original, "03123456"),
  );
});

test("location serialization is canonical and validated", () => {
  assert.equal(
    serializeLocation({ longitude: 35.5, latitude: 33.9, accuracy: 5 }),
    '{"latitude":33.9,"longitude":35.5,"accuracy":5}',
  );
  assert.deepEqual(parseLocation('{"latitude":33.9,"longitude":35.5}'), { latitude: 33.9, longitude: 35.5 });
  for (const bad of [{ latitude: 91, longitude: 0 }, { latitude: 0 }, { latitude: NaN, longitude: 1 }]) {
    assert.throws(() => serializeLocation(bad), PiiCryptoError);
  }
});

test("plaintext length limits are enforced per field", async () => {
  const keyring = await ring();
  await rejectsWith(encryptPii(keyring, "phone", "1".repeat(65)), "pii_plaintext_too_long");
  await rejectsWith(encryptPii(keyring, "phone", ""), "pii_plaintext_invalid");
  await rejectsWith(encryptPii(keyring, "nope", "x"), "pii_field_invalid");
});
