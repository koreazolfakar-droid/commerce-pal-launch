import test from "node:test";
import assert from "node:assert/strict";
import { createSupportKeyRotation } from "../src/lib/supportE2eeRotation.mjs";
function fixture() {
  let wall=100_000, mono=0, discards=0, fail=false;
  const policy=createSupportKeyRotation({roomId:"!test:example.test",
    wallNow:()=>wall,monotonicNow:()=>mono,
    crypto:{async forceDiscardSession(){if(fail)throw Error("discard failed");discards++;}}});
  const send=(roster="devices",id)=>policy.send(roster,async()=>{
    policy.authorizeWire(id??"session-"+discards);return discards;
  });
  return {policy,send,advance:(w,m=w)=>{wall+=w;mono+=m;},fail:()=>{fail=true;},count:()=>discards};
}
test("initial send rotates, tenth uses current session, eleventh rotates",async()=>{
  const f=fixture();
  for(let i=0;i<10;i++) assert.equal(await f.send(),1);
  assert.equal(await f.send(),2);
});
test("60 seconds exactly, clock rollback, or sleep rotate before send",async()=>{
  const f=fixture();
  await f.send();
  f.advance(59_999);assert.equal(await f.send(),1);
  f.advance(1);assert.equal(await f.send(),2);
  f.advance(60_000,0);assert.equal(await f.send(),3);
  f.advance(-1,1);assert.equal(await f.send(),4);
  f.advance(1,60_000);assert.equal(await f.send(),5);
});
test("device changes and failures invalidate previous outbound session",async()=>{
  const f=fixture();
  await f.send();
  await assert.rejects(f.send("new-device","session-1"));
  assert.equal(await f.send("new-device"),3);
  f.policy.invalidate();
  assert.equal(await f.send("new-device"),4);
  f.fail();f.policy.invalidate();
  let sent=false;
  await assert.rejects(f.policy.send("devices",async()=>{sent=true;}));
  assert.equal(sent,false);
});
test("no unsolicited, repeated, stale, expired or concurrent wire send",async()=>{
  const f=fixture();
  assert.throws(()=>f.policy.authorizeWire("unsolicited"));
  await assert.rejects(f.policy.send("devices",async()=>{}));
  await assert.rejects(f.policy.send("devices",async()=>{
    f.advance(60_000);f.policy.authorizeWire("expired");
  }));
  await f.policy.send("devices",async()=>{
    await assert.rejects(f.send());
    f.policy.authorizeWire("new");
    assert.throws(()=>f.policy.authorizeWire("new"));
  });
  assert.throws(()=>f.policy.authorizeWire("new"));
  assert.throws(()=>createSupportKeyRotation({crypto:{},roomId:"!test"}));
});

test("revocation during asynchronous discard cannot resurrect an outbound operation",async()=>{
  let release, transmitted=0;
  const gate=new Promise(resolve=>{release=resolve;});
  const policy=createSupportKeyRotation({roomId:"!test",crypto:{forceDiscardSession:()=>gate}});
  const pending=policy.send("verified",async()=>{policy.authorizeWire("synthetic");transmitted++;});
  policy.invalidate();
  release();
  await assert.rejects(pending);
  assert.equal(transmitted,0);
});
test("rollback after an intermediate observation retires the previously active session",async()=>{
  const f=fixture();
  assert.equal(await f.send(),1);
  f.advance(1000);
  assert.equal(await f.send(),1);
  f.advance(-500,1);
  await assert.rejects(f.send("devices","session-1"));
  assert.equal(await f.send(),3);
});
test("clock rollback at wire boundary invalidates the authorization even if clock recovers",async()=>{
  const f=fixture();
  await f.send();
  f.advance(1000);
  await f.send();
  await assert.rejects(f.policy.send("devices",async()=>{
    f.advance(-500,1);
    assert.throws(()=>f.policy.authorizeWire("session-1"));
    f.advance(500,1);
    assert.throws(()=>f.policy.authorizeWire("session-1"));
  }));
  assert.equal(await f.send(),2);
});
