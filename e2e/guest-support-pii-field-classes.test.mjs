import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const cryptoSource = await readFile(
  new URL("../supabase/functions/_shared/piiCrypto.ts", import.meta.url),
  "utf8",
);

test("server PII crypto has separate authenticated field classes for guest name and email", () => {
  assert.match(cryptoSource, /export type PiiField[\s\S]*?"person_name"[\s\S]*?"email"/);
  assert.match(cryptoSource, /PII_FIELDS[\s\S]*?"person_name"[\s\S]*?"email"/);
  assert.match(cryptoSource, /person_name:\s*200/);
  assert.match(cryptoSource, /email:\s*254/);
  assert.match(cryptoSource, /additionalData\(keyId: string, field: PiiField\)/);
  assert.match(cryptoSource, /spacecall\|pii1\|\$\{keyId\}\|\$\{field\}/);
});

test("PII keys remain server supplied and fail closed when unavailable", () => {
  assert.match(cryptoSource, /loadPiiKeyring/);
  assert.match(cryptoSource, /PII_ENC_KEY_K/);
  assert.match(cryptoSource, /PII_INDEX_KEY/);
  assert.match(cryptoSource, /pii_encryption_key_missing/);
  assert.doesNotMatch(cryptoSource, /localStorage|sessionStorage/);
});
