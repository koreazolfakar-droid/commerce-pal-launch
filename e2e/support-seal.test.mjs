// The chat envelope: per-chat keys wrapped by a master key that the database never sees.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  masterKeyId,
  newMasterKey,
  openText,
  parseMasterKey,
  sealText,
  unwrapChatKey,
  wrapChatKey,
} from "../src/lib/supportSeal.ts";

const customer = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const keyId = "10000000-0000-4000-8000-000000000001";
const place = { customer, sender: "customer", ref: "r1", field: "body", keyId };
const chatKey = () => crypto.getRandomValues(new Uint8Array(32));

test("a master key is 32 random bytes in base64 and nothing else is accepted", async () => {
  const text = newMasterKey();
  assert.notEqual(text, newMasterKey());
  assert.equal(parseMasterKey(text).length, 32);
  assert.equal(parseMasterKey(`  ${text}\n`).length, 32, "pasting adds blanks");
  for (const bad of ["", "short", text.slice(4), text + "AAAA", "é".repeat(44), null, undefined])
    assert.throws(() => parseMasterKey(bad), /master key/i);
  const id = await masterKeyId(parseMasterKey(text));
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(id, await masterKeyId(parseMasterKey(text)));
  assert.ok(!text.includes(id));
});

test("text survives sealing and never repeats or shows in the sealed value", async () => {
  const key = chatKey();
  for (const text of ["كم السعر؟ 📱", "a", "x".repeat(8000)]) {
    const sealed = await sealText(key, text, place);
    assert.equal(sealed[0], 1);
    assert.equal(sealed.length, new TextEncoder().encode(text).length + 29);
    assert.notDeepEqual(sealed, await sealText(key, text, place));
    assert.equal(await openText(key, sealed, place), text);
  }
});

test("a changed or moved value does not open", async () => {
  const key = chatKey();
  const sealed = await sealText(key, "secret", place);
  for (const index of [0, 1, 13, sealed.length - 1]) {
    const changed = sealed.slice();
    changed[index] ^= 1;
    await assert.rejects(openText(key, changed, place));
  }
  await assert.rejects(openText(key, sealed.slice(0, 20), place));
  await assert.rejects(openText(chatKey(), sealed, place));
  for (const change of [
    { customer: other },
    { sender: "support" },
    { ref: "r2" },
    { field: "context" },
    { keyId: other },
  ])
    await assert.rejects(openText(key, sealed, { ...place, ...change }), JSON.stringify(change));
});

test("a chat key opens only with its master key, customer and id", async () => {
  const master = parseMasterKey(newMasterKey());
  const key = chatKey();
  const wrapped = await wrapChatKey(master, key, { customer, keyId });
  assert.deepEqual(await unwrapChatKey(master, wrapped, { customer, keyId }), key);
  await assert.rejects(
    unwrapChatKey(parseMasterKey(newMasterKey()), wrapped, { customer, keyId }),
  );
  await assert.rejects(unwrapChatKey(master, wrapped, { customer: other, keyId }));
  await assert.rejects(unwrapChatKey(master, wrapped, { customer, keyId: other }));
});
