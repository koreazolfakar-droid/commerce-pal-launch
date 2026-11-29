// Disposable local Synapse integration. Never connects to production.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "matrix-js-sdk";
import { OnlySignedDevicesIsolationMode, EventShieldColour } from "matrix-js-sdk/lib/crypto-api/index.js";
import { assertSupportE2eeReady } from "../../src/lib/supportE2eePreflight.mjs";

const origin = "http://127.0.0.1:18008";
const password = "local-ci-only-not-a-production-secret";
const clients = [];
const captured = [];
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
        captured.push({path:new URL(req.url).pathname, body:await req.clone().json()});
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
    initial_state:[{type:"m.room.encryption",state_key:"",content:{algorithm:"m.megolm.v1.aes-sha2"}}],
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
  const enrollment = {roomId,participants:[a.user_id,b.user_id]};
  // Test the real SDK rejection of unverified devices. Never weaken the
  // production preflight to allow these synthetic unverified test accounts.
  await assert.rejects(assertSupportE2eeReady(alice,enrollment));
  await assert.rejects(assertSupportE2eeReady(bob,enrollment));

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
    await assert.rejects(assertSupportE2eeReady(client,enrollment));
  }
  console.log("PASS: real Rust crypto, two-client Megolm exchange, ciphertext on wire and server, nonmember isolation, strict preflight denies unverified users");
} finally {
  for (const client of clients) client.stopClient();
}
