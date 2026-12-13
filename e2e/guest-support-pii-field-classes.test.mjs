import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import {
  loadPiiKeyring,
  encryptPii,
  decryptPii,
  rewrapPii,
} from "../supabase/functions/_shared/piiCrypto.ts";

globalThis.crypto ??= webcrypto;

const cryptoSource = await readFile(
  new URL("../supabase/functions/_shared/piiCrypto.ts", import.meta.url),
  "utf8",
);

function key(value) {
  return Buffer.alloc(32, value).toString("base64");
}

function keyring(active, entries) {
  const values = {
    PII_INDEX_KEY: key(90),
    PII_ENC_ACTIVE_KEY_ID: active,
  };
  for (const [id, value] of Object.entries(entries)) {
    values[`PII_ENC_KEY_K${id.slice(1)}`] = key(value);
  }
  return loadPiiKeyring((name) => values[name]);
}

test("server PII crypto has separate authenticated field classes for guest name and email", () => {
  assert.match(cryptoSource, /export type PiiField[\\s\\S]*?"person_name"[\\s\\S]*?"email"/);
  assert.match(cryptoSource, /PII_FIELDS[\\s\\S]*?"person_name"[\\s\\S]*?"email"/);
  assert.match(cryptoSource, /person_name:\\s*200/);
  assert.match(cryptoSource, /email:\\s*254/);
  assert.match(cryptoSource, /additionalData\\(keyId: string, field: PiiField\\)/);
  assert.match(cryptoSource, /spacecall\\|pii1\\|\\$\\{keyId\\}\\|\\$\\{field\\}/);
});

test("PII keys remain server supplied and fail closed when unavailable", async () => {
  assert.match(cryptoSource, /loadPiiKeyring/);
  assert.match(cryptoSource, /PII_ENC_KEY_K/);
  assert.match(cryptoSource, /PII_INDEX_KEY/);
  assert.match(cryptoSource, /pii_encryption_key_missing/);
  assert.doesNotMatch(cryptoSource, /localStorage|sessionStorage/);
  await assert.rejects(
    loadPiiKeyring(() => undefined),
    (error) => error?.code === "pii_encryption_key_missing",
  );
});

test("name and email encrypt/decrypt with field-bound AES-GCM authentication", async () => {
  const ring = await keyring("k1", { k1: 11 });
  const name = "Guest Example";
  const email = "guest@example.test";
  const nameEnvelope = await encryptPii(ring, "person_name", name);
  const emailEnvelope = await encryptPii(ring, "email", email);

  assert.equal(await decryptPii(ring, "person_name", nameEnvelope), name);
  assert.equal(await decryptPii(ring, "email", emailEnvelope), email);
  await assert.rejects(
    decryptPii(ring, "email", nameEnvelope),
    (error) => error?.code === "pii_authentication_failed",
  );
  await assert.rejects(
    decryptPii(ring, "person_name", emailEnvelope),
    (error) => error?.code === "pii_authentication_failed",
  );
});

test("PII key rotation rewraps old name/email envelopes without changing plaintext", async () => {
  const oldRing = await keyring("k1", { k1: 11 });
  const oldName = await encryptPii(oldRing, "person_name", "Guest Example");
  const oldEmail = await encryptPii(oldRing, "email", "guest@example.test");
  const rotatedRing = await keyring("k2", { k1: 11, k2: 22 });

  const newName = await rewrapPii(rotatedRing, "person_name", oldName);
  const newEmail = await rewrapPii(rotatedRing, "email", oldEmail);
  assert.match(newName, /^pii1\\.k2\\./);
  assert.match(newEmail, /^pii1\\.k2\\./);
  assert.equal(await decryptPii(rotatedRing, "person_name", newName), "Guest Example");
  assert.equal(await decryptPii(rotatedRing, "email", newEmail), "guest@example.test");
});
