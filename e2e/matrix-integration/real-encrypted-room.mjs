// Disposable local Synapse integration. Never connects to production.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "matrix-js-sdk";
import { OnlySignedDevicesIsolationMode, EventShieldColour, CryptoEvent, VerificationPhase } from "matrix-js-sdk/lib/crypto-api/index.js";
import { assertSupportE2eeReady, getMasterKeyForUser } from "../../src/lib/supportE2eePreflight.mjs";

import { createSupportKeyRotation, SUPPORT_ROTATION_MS, SUPPORT_ROTATION_MESSAGES } from "../../src/lib/supportE2eeRotation.mjs";

const origin = "http://127.0.0.1:18008";
const password = "local-ci-only-not-a-production-secret";
const clients = [];
const captured = [];
const strictSendPolicies = new Map();
async function request(path, token, body) {
  assert.ok(path.startsWith("/_matrix/client/"));
  const response = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token ? {authorization:"Bearer " + token} : {}) },
    ...(body === undefined ? {} : {body:JSON.stringify(body)}),
    redirect:"error",
  });
  const data = await response.json();
  if (!response.ok) throw new Error("Local Matrix request failed: " + response.status + " " + data.errcode);
  return data;
}
async function until(check, label, limit=90000) {
  const end = Date.now() + limit;
  let last;
  while (Date.now() < end) {
    try { if (await check()) return; } catch (error) { last = error; }
    await sleep(250);
  }
  throw new Error("Timed out: " + label, {cause:last});
}
async function login(user) {
  return request("/_matrix/client/v3/login", null, {
    type:"m.login.password", identifier:{type:"m.id.user",user}, password,
    device_id:"CI_" + user.toUpperCase(),
  });
}
async function start(session) {
  const client = createClient({
    baseUrl:origin, userId:session.user_id, deviceId:session.device_id,
    accessToken:session.access_token, useAuthorizationHeader:true,
    fetchFn:async (input,init) => {
      const req = new Request(input,init);
      assert.equal(new URL(req.url).origin, origin);
      if (new URL(req.url).pathname.includes("/send/")) {
        const body = await req.clone().json();
        const strict = strictSendPolicies.get(session.user_id);
        if (strict) {
          assert.ok(decodeURIComponent(new URL(req.url).pathname).includes("/send/m.room.encrypted/"));
          strict.authorizeWire(body.session_id);
        }
        captured.push({path:new URL(req.url).pathname, body});
      }
      return fetch(new Request(req,{redirect:"error"}));
    },
  });
  clients.push(client);
  await client.initRustCrypto({useIndexedDB:false});
  assert.ok(client.getCrypto(), "Rust crypto must actually initialize");
  await client.startClient({initialSyncLimit:20});
  await until(() => client.getSyncState() === "SYNCING", "initial sync");
  return client;
}
try {
  const [a,b,c] = await Promise.all(["customer","staff","outsider"].map(login));
  const {room_id:roomId} = await request("/_matrix/client/v3/createRoom",a.access_token,{
    preset:"private_chat",invite:[b.user_id],is_direct:true,
    initial_state:[{type:"m.room.encryption",state_key:"",content:{algorithm:"m.megolm.v1.aes-sha2",rotation_period_ms:SUPPORT_ROTATION_MS,rotation_period_msgs:SUPPORT_ROTATION_MESSAGES}}],
  });
  await request("/_matrix/client/v3/join/" + encodeURIComponent(roomId),b.access_token,{});
  const [alice,bob] = await Promise.all([start(a),start(b)]);
  await until(async () => {
    for (const client of [alice,bob]) {
      if (!client.getRoom(roomId) || !await client.getCrypto().isEncryptionEnabledInRoom(roomId)) return false;
      if (client.getRoom(roomId).getJoinedMembers().length !== 2) return false;
      const devices = await client.getCrypto().getUserDeviceInfo([a.user_id,b.user_id],true);
      if (!devices.get(a.user_id)?.size || !devices.get(b.user_id)?.size) return false;
    }
    return true;
  },"encrypted room and device discovery");
  const participants = [a.user_id,b.user_id];
  const unverifiedEnrollment = {roomId,participants,masterKeys:{[a.user_id]:"A".repeat(43),[b.user_id]:"B".repeat(43)}};
  // Test the real SDK rejection of unverified devices. Never weaken the
  // production preflight to allow these synthetic unverified test accounts.
  await assert.rejects(assertSupportE2eeReady(alice,unverifiedEnrollment));
  await assert.rejects(assertSupportE2eeReady(bob,unverifiedEnrollment));

  // Test cryptographic interoperability separately in a test-only room.
  // This exercise deliberately uses SDK defaults (unverified test accounts);
  // it is not proof of identity verification or the production transport.
  const textA = "customer-test-" + randomUUID();
  const textB = "staff-test-" + randomUUID();
  async function sendAndReceive(sender,recipient,text) {
    const result = await sender.sendTextMessage(roomId,text);
    await until(() => recipient.getRoom(roomId).getLiveTimeline().getEvents().some(
      e => e.getId() === result.event_id && e.getWireType() === "m.room.encrypted" &&
      e.getType() === "m.room.message" && e.getContent().body === text && !e.isDecryptionFailure()
    ),"recipient decrypts real Megolm event");
    const serverEvent = await request("/_matrix/client/v3/rooms/"+encodeURIComponent(roomId)+"/event/"+encodeURIComponent(result.event_id),
      sender === alice ? a.access_token : b.access_token);
    assert.equal(serverEvent.type,"m.room.encrypted");
    assert.equal(serverEvent.content.algorithm,"m.megolm.v1.aes-sha2");
    assert.ok(serverEvent.content.ciphertext);
    assert.ok(!JSON.stringify(serverEvent).includes(text),"homeserver event must not contain message plaintext");
    return serverEvent.content.session_id;
  }
  await sendAndReceive(alice,bob,textA);
  await sendAndReceive(bob,alice,textB);
  assert.ok(captured.length >= 2);
  for (const event of captured) {
    assert.ok(decodeURIComponent(event.path).includes("/send/m.room.encrypted/"));
    assert.equal(event.body.algorithm,"m.megolm.v1.aes-sha2");
    assert.ok(!JSON.stringify(event.body).includes(textA) && !JSON.stringify(event.body).includes(textB));
  }
  const outsider = await fetch(origin+"/_matrix/client/v3/rooms/"+encodeURIComponent(roomId)+"/messages?dir=b&limit=5",
    {headers:{authorization:"Bearer "+c.access_token},redirect:"error"});
  assert.equal(outsider.status,403,"nonmember must not read room history");
  for (const client of [alice,bob]) {
    client.getCrypto().setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
    assert.ok(EventShieldColour.NONE !== undefined);
    await assert.rejects(assertSupportE2eeReady(client,unverifiedEnrollment));
  }
  console.log("PASS: real Rust crypto, two-client Megolm exchange, ciphertext on wire and server, nonmember isolation, strict preflight denies unverified users");
  // Establish real cross-signing identities on the two independently logged-in
  // disposable devices. UI authentication here uses only local CI credentials.
  await Promise.all([[alice,a],[bob,b]].map(([client,login]) =>
    client.getCrypto().bootstrapCrossSigning({
      authUploadDeviceSigningKeys: async makeRequest => {
        try { return await makeRequest(null); }
        catch (error) {
          if (!error.data?.session) throw error;
          return makeRequest({type:"m.login.password",session:error.data.session,
            identifier:{type:"m.id.user",user:login.user_id},password});
        }
      },
    })
  ));
  await until(async()=> (await alice.getCrypto().isCrossSigningReady()) &&
    (await bob.getCrypto().isCrossSigningReady()),"both local cross-signing identities");
  // Compare the public keys from each device's own crypto state. This is an
  // out-of-band channel available only to this test process, never the server.
  const ownKeys = Object.fromEntries(await Promise.all([[alice,a],[bob,b]].map(async ([client,login]) =>
    [login.user_id,getMasterKeyForUser(login.user_id,await client.getCrypto().getUserCrossSigningKeys(login.user_id))]
  )));
  for (const key of Object.values(ownKeys)) assert.match(key,/^[A-Za-z0-9+/]{43}$/);
  const enrollment = {roomId,participants,masterKeys:ownKeys};
  await until(async()=>{
    for (const client of [alice,bob]) {
      const crypto=client.getCrypto();
      await crypto.getUserDeviceInfo(participants,true);
      for (const id of participants) {
        if (getMasterKeyForUser(id,await crypto.getUserCrossSigningKeys(id))!==ownKeys[id]) return false;
      }
    }
    return true;
  },"peer cross-signing keys");
  // Real SAS comparison. Automatic confirmation is ONLY for synthetic CI
  // devices after both independently computed decimal SAS values match.
  let incoming;
  const onRequest = request => {
    if (request.otherUserId===a.user_id && !request.initiatedByMe) incoming=request;
  };
  bob.on(CryptoEvent.VerificationRequestReceived,onRequest);
  try {
    const outgoing=await alice.getCrypto().requestDeviceVerification(b.user_id,b.device_id);
    await until(()=>incoming && incoming.otherDeviceId===a.device_id,"incoming verification request");
    await incoming.accept();
    await until(()=>outgoing.phase===VerificationPhase.Ready,"verification accepted");
    const initiator=await outgoing.startVerification("m.sas.v1");
    await until(()=>incoming.verifier,"recipient SAS verifier");
    const recipient=incoming.verifier;
    const completed=Promise.all([initiator.verify(),recipient.verify()]);
    // Attach rejection immediately, then propagate when awaited below.
    completed.catch(()=>{});
    await until(()=>initiator.getShowSasCallbacks() && recipient.getShowSasCallbacks(),"SAS generated on both clients");
    const sasA=initiator.getShowSasCallbacks(), sasB=recipient.getShowSasCallbacks();
    assert.ok(sasA.sas.decimal && sasB.sas.decimal);
    assert.deepEqual(sasA.sas.decimal,sasB.sas.decimal,"SAS mismatch must never be accepted");
    await Promise.all([sasA.confirm(),sasB.confirm()]);
    await completed;
    await until(()=>outgoing.phase===VerificationPhase.Done && incoming.phase===VerificationPhase.Done,"SAS completion");
  } finally { bob.off(CryptoEvent.VerificationRequestReceived,onRequest); }
  await until(async()=>{
    await assertSupportE2eeReady(alice,enrollment);
    await assertSupportE2eeReady(bob,enrollment);
    return true;
  },"verified identity pins and signed devices");
  await sendAndReceive(alice,bob,"verified-customer-"+randomUUID());
  await sendAndReceive(bob,alice,"verified-staff-"+randomUUID());
  await assert.rejects(assertSupportE2eeReady(alice,{...enrollment,masterKeys:{...ownKeys,[b.user_id]:"C".repeat(43)}}));
  console.log("PASS: actual mutual SAS verification, pinned master keys, strict signed-device policy and verified bidirectional messages");
  // Exercise the exact local rotation policy with real Rust-generated keys.
  // Inject a clock to test the minute boundary without an actual minute wait.
  let clock=100000;
  const rotation=createSupportKeyRotation({crypto:alice.getCrypto(),roomId,wallNow:()=>clock,monotonicNow:()=>clock});
  strictSendPolicies.set(a.user_id,rotation);
  let roster;
  await assertSupportE2eeReady(alice,enrollment,value=>{roster=value;});
  // Synapse's normal per-user message rate limit is independent of key
  // rotation. Pace sends outside the authorized operation so no HTTP 429
  // retry or stale ciphertext is permitted by the rotation policy.
  const sendStrict=async()=>{
    await sleep(5500);
    return rotation.send(roster,()=>sendAndReceive(alice,bob,"rotation-"+randomUUID()));
  };
  const first=await sendStrict();
  for(let i=1;i<SUPPORT_ROTATION_MESSAGES;i++) assert.equal(await sendStrict(),first);
  const second=await sendStrict();
  assert.notEqual(second,first,"eleventh message must have a fresh actual Megolm session");
  clock+=SUPPORT_ROTATION_MS;
  const third=await sendStrict();
  assert.notEqual(third,second,"expired session must never be reused");
  assert.notEqual(third,first);
  strictSendPolicies.delete(a.user_id);
  console.log("PASS: strict rotation at message and injected-clock boundaries with distinct real Megolm session IDs and recipient decryption");

} finally {
  for (const client of clients) client.stopClient();
}
