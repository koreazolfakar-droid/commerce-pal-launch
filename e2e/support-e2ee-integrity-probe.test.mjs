// Isolated primitive-level integrity probe; synthetic data only.
// This does not prove Megolm security or resistance to compromised endpoints.
import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto as crypto} from "node:crypto";
test("AES-256-GCM rejects every single-bit mutation of a synthetic 32-byte key envelope",async()=>{
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const additionalData=new TextEncoder().encode("synthetic-device");
  const raw=crypto.getRandomValues(new Uint8Array(32));
  const algorithm={name:"AES-GCM",iv,additionalData,tagLength:128};
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt(algorithm,key,raw));
  assert.equal(ciphertext.length,48);
  assert.deepEqual(new Uint8Array(await crypto.subtle.decrypt(algorithm,key,ciphertext)),raw);
  for(let bit=0;bit<ciphertext.length*8;bit++){
    const mutated=ciphertext.slice();
    mutated[bit>>3]^=1<<(bit%8);
    await assert.rejects(crypto.subtle.decrypt(algorithm,key,mutated));
  }
});
