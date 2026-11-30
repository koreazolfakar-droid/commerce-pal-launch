import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { createDeviceKeyEnvelope, unlockDeviceKeyEnvelope } from "../src/lib/supportE2eeDeviceKey.mjs";

const session={baseUrl:"https://matrix.example.test",userId:"@customer:example.test",deviceId:"DEVICE"};
const passphrase="synthetic test passphrase only";
const options={session,passphrase,crypto:webcrypto};
test("device envelope survives serialization and unlocks the same 256-bit key",async()=>{
  const envelope=await createDeviceKeyEnvelope(options);
  const first=await unlockDeviceKeyEnvelope({...options,envelope});
  const second=await unlockDeviceKeyEnvelope({...options,envelope:JSON.parse(JSON.stringify(envelope))});
  assert.equal(first.length,32);
  assert.deepEqual(first,second);
  assert.notDeepEqual(first,new Uint8Array(32));
  assert.equal(envelope.ciphertext.length,96);
  assert.ok(!JSON.stringify(envelope).includes(passphrase));
  const another=await createDeviceKeyEnvelope(options);
  assert.notEqual(another.salt,envelope.salt);
  assert.notEqual(another.iv,envelope.iv);
  const third=await unlockDeviceKeyEnvelope({...options,envelope:another});
  assert.notDeepEqual(third,first);
  first.fill(0);second.fill(0);third.fill(0);
});
test("wrong password, different device, identity, origin and modified ciphertext fail closed",async()=>{
  const envelope=await createDeviceKeyEnvelope(options);
  for(const change of [
    {passphrase:"wrong synthetic passphrase"},
    {session:{...session,deviceId:"OTHER"}},
    {session:{...session,userId:"@staff:example.test"}},
    {session:{...session,baseUrl:"https://other.example.test"}},
    {envelope:{...envelope,ciphertext:(envelope.ciphertext[0]==="0"?"1":"0")+envelope.ciphertext.slice(1)}},
    {envelope:{...envelope,iv:"00".repeat(12)}},
    {envelope:{...envelope,salt:"00".repeat(16)}},
  ]) await assert.rejects(unlockDeviceKeyEnvelope({...options,envelope,...change}),/Unable to unlock/);
});
test("malformed and unsupported records never unlock or regenerate a key",async()=>{
  const envelope=await createDeviceKeyEnvelope(options);
  for(const record of [null,{}, {...envelope,version:2},{...envelope,iterations:1},
    {...envelope,iterations:1e12},{...envelope,ciphertext:"00"},{...envelope,extra:"x"}])
    await assert.rejects(unlockDeviceKeyEnvelope({...options,envelope:record}),/Unable to unlock/);
  await assert.rejects(createDeviceKeyEnvelope({...options,passphrase:"short"}));
  await assert.rejects(createDeviceKeyEnvelope({...options,session:{...session,baseUrl:"http://example.test"}}));
});
