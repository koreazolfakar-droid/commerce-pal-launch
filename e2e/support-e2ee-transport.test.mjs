import assert from "node:assert/strict";
import test from "node:test";
import { createEncryptedRoomFetch, openExperimentalSupportSession, openProtectedSupportSession } from "../src/lib/supportE2eeTransport.mjs";

import { createDeviceKeyEnvelope } from "../src/lib/supportE2eeDeviceKey.mjs";

const origin = "https://matrix.example.test";
const roomId = "!private:example.test";
const customer = "@customer:example.test";
const staff = "@staff:example.test";
const enrollment = { roomId, participants: [customer, staff], masterKeys: {[customer]:"A".repeat(43),[staff]:"B".repeat(43)} };
const endpoint = (type, room = roomId) => origin + "/_matrix/client/v3/rooms/" + encodeURIComponent(room) + "/send/" + type + "/transaction";
const encrypted = { algorithm:"m.megolm.v1.aes-sha2", ciphertext:"synthetic-ciphertext", session_id:"session" };
const put = body => ({ method:"PUT", body:JSON.stringify(body), headers:{"content-type":"application/json"} });
const makeGuard = calls => createEncryptedRoomFetch({ origin, roomId, fetchImpl:async request => {
  calls.push(request);
  return new Response(JSON.stringify({event_id:"$event"}));
}});

test("ciphertext room sends pass; redirects and credentials are suppressed", async () => {
  const calls = [];
  await makeGuard(calls)(endpoint("m.room.encrypted"), put(encrypted));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].redirect, "error");
  assert.equal(calls[0].credentials, "omit");
  assert.deepEqual(await calls[0].json(), encrypted);
});
test("plaintext, wrong rooms, malformed ciphertext and extra fields never reach fetch", async () => {
  const calls = [];
  const guard = makeGuard(calls);
  for (const [url, init] of [
    [endpoint("m.room.message"), put({msgtype:"m.text",body:"secret"})],
    [endpoint("m.room.encrypted","!other:example.test"), put(encrypted)],
    [endpoint("m.room.encrypted"), put({...encrypted, body:"secret"})],
    [endpoint("m.room.encrypted"), put({...encrypted, ciphertext:""})],
    [endpoint("m.room.encrypted"), put({...encrypted, algorithm:"unknown"})],
    [endpoint("m.room.encrypted"), {method:"PUT",body:"invalid"}],
    [endpoint("m.room.encrypted") + "?access_token=token", put(encrypted)],
    [endpoint("m.room.encrypted").replace(origin,"https://other.example.test"), put(encrypted)],
    [origin+"/_matrix/client/v3/rooms/"+encodeURIComponent(roomId)+"/state/m.room.name",put({name:"secret"})],
    [origin+"/_matrix/media/v3/upload", {method:"POST",body:"secret"}],
  ]) await assert.rejects(guard(url,init));
  assert.equal(calls.length,0);
});
test("read-only sync is available and insecure origins are rejected", async () => {
  const calls = [];
  await makeGuard(calls)(origin+"/_matrix/client/v3/sync");
  assert.equal(calls.length,1);
  assert.throws(() => createEncryptedRoomFetch({origin:"http://matrix.example.test",roomId,fetchImpl:()=>{}}));
});

function fixture({ wireType = "m.room.encrypted", trusted = true, available = true, events = [] } = {}) {
  const calls = [];
  const lifecycle = [];
  class Isolation {}
  const crypto = {
    forceDiscardSession: async () => {},
    getEncryptionInfoForEvent: async event => event.info,
    setDeviceIsolationMode(mode) { assert.ok(mode instanceof Isolation); lifecycle.push("isolation"); },
    isEncryptionEnabledInRoom: async () => true,
    getUserDeviceInfo: async () => new Map(enrollment.participants.map(id=>[id,new Map([["device",{}]])])),
    getUserVerificationStatus: async () => ({needsUserApproval:false,isCrossSigningVerified:()=>trusted}),
    getUserCrossSigningKeys: async id => ({master_key:{user_id:id,usage:["master"],keys:{["ed25519:"+enrollment.masterKeys[id]]:enrollment.masterKeys[id]}}}),
    getDeviceVerificationStatus: async () => ({crossSigningVerified:true,signedByOwner:true, blocked:false }),
  };
  const sdk = {createClient(opts) {
    assert.equal(opts.useAuthorizationHeader,true);
    return {
      initRustCrypto: async args => { assert.equal(args.useIndexedDB,true); assert.equal(args.storageKey.length,32); lifecycle.push("init"); },
      getCrypto: () => crypto,
      startClient: async () => { lifecycle.push("start"); },
      stopClient: () => { lifecycle.push("stop"); },
      getUserId: () => customer,
      getSyncState: () => "SYNCING",
      getRoom: () => ({
        getJoinedMembers: () => enrollment.participants.map(userId=>({userId})),
        getMembersWithMembership: () => [],
        getLiveTimeline: () => ({getEvents: () => events}),
      }),
      async sendTextMessage(room, body) {
        const response = await opts.fetchFn(endpoint(wireType,room), put(wireType === "m.room.encrypted" ? encrypted : {body}));
        return response.json();
      },
    };
  }};
  return { calls, lifecycle, options: {
    sdk, OnlySignedDevicesIsolationMode:Isolation, EventShieldColour:{NONE:"none"}, enrollment,
    session:{baseUrl:origin,deviceId:"device",accessToken:"synthetic-token",userId:customer},
    storageKey:new Uint8Array(32), lockManager:{request:async (_key,_opts,fn)=>fn(available?{}:null)},
    fetchImpl:async request => { calls.push(request); return new Response(JSON.stringify({event_id:"$event"})); },
  }};
}
test("session initializes SDK crypto and isolation before sending and closes explicitly", async () => {
  const {options,calls,lifecycle} = fixture();
  const session = await openExperimentalSupportSession(options);
  try {
    assert.deepEqual(lifecycle,["init","isolation","start"]);
    assert.deepEqual(await session.sendText("example"),{eventId:"$event"});
    assert.equal(calls.length,1);
    await assert.rejects(session.sendText("x".repeat(2001)));
  } finally { await session.close(); }
  await assert.rejects(session.sendText("after close"));
  assert.equal(lifecycle.at(-1),"stop");
});
test("SDK plaintext downgrade, unverified identity and unavailable lock fail closed", async () => {
  for (const input of [{wireType:"m.room.message"},{trusted:false}]) {
    const {options,calls} = fixture(input);
    const session = await openExperimentalSupportSession(options);
    try { await assert.rejects(session.sendText("never plaintext")); assert.equal(calls.length,0); }
    finally { await session.close(); }
  }
  await assert.rejects(openExperimentalSupportSession(fixture({available:false}).options));
});

function event(id, options = {}) {
  return {
    getId:()=>id, getSender:()=>options.sender ?? staff,
    getRoomId:()=>options.room ?? roomId,
    getWireType:()=>options.wireType ?? "m.room.encrypted",
    getType:()=>"m.room.message",
    isDecryptionFailure:()=>options.failed ?? false,
    getContent:()=>({msgtype:"m.text",body:"test text",formatted_body:"<b>ignore</b>"}),
    getTs:()=>123, info:options.info === undefined ? {shieldColour:"none",shieldReason:null} : options.info,
  };
}
test("only decrypted and authenticated text from enrolled peers is returned", async () => {
  const {options} = fixture({events:[
    event("$good"), event("$good"), event("$plain",{wireType:"m.room.message"}),
    event("$failed",{failed:true}), event("$unknown",{info:null}),
    event("$warning",{info:{shieldColour:"red",shieldReason:"unknown"}}),
    event("$other",{sender:"@other:example.test"}), event("$wrong-room",{room:"!other:example.test"}),
  ]});
  const session = await openExperimentalSupportSession(options);
  try {
    assert.deepEqual(await session.readVerifiedText(),[{id:"$good",sender:staff,body:"test text",timestamp:123}]);
  } finally { await session.close(); }
});

test("room metadata writes are scoped and cannot carry arbitrary payloads", async () => {
  const calls = [];
  const guard = makeGuard(calls);
  const room = id => origin + "/_matrix/client/v3/rooms/" + encodeURIComponent(id);
  const post = body => ({ ...put(body), method:"POST" });
  const receipt = "/receipt/m.read/" + encodeURIComponent("$event");
  await guard(room(roomId) + receipt, post({}));
  await guard(room(roomId) + "/read_markers", post({"m.fully_read":"$event"}));
  assert.equal(calls.length, 2);
  for (const [url, init] of [
    [room("!other:example.test") + receipt, post({})],
    [room(roomId) + receipt, post({body:"secret"})],
    [room(roomId) + receipt, put({})],
    [room(roomId) + receipt + "?body=secret", post({})],
    [room(roomId) + "/read_markers", post({"m.fully_read":"secret"})],
    [room(roomId) + "/read_markers/extra", post({"m.fully_read":"$event"})],
    [endpoint("m.room.encrypted") + "?body=secret", put(encrypted)],
    [endpoint("m.room.encrypted").replace("/v3/","/unstable/"), put(encrypted)],
    [origin + "/_matrix/client/v3/createRoom", post({name:"secret"})],
    [origin + "/_matrix/client/v3/join/" + encodeURIComponent(roomId), post({})],
  ]) await assert.rejects(guard(url, init));
  assert.equal(calls.length, 2);
});

test("closed transport cannot make new requests and aborts in-flight fetch", async () => {
  const controller = new AbortController();
  let calls = 0;
  let started;
  const entered = new Promise(resolve => { started = resolve; });
  const guard = createEncryptedRoomFetch({origin,roomId,sessionSignal:controller.signal,
    fetchImpl:request => new Promise((resolve,reject) => {
      calls++;
      started();
      request.signal.addEventListener("abort", () => reject(request.signal.reason), {once:true});
    }),
  });
  const pending = guard(endpoint("m.room.encrypted"),put(encrypted));
  const rejected = assert.rejects(pending);
  await entered;
  controller.abort();
  await rejected;
  await assert.rejects(guard(origin + "/_matrix/client/v3/sync"));
  assert.equal(calls,1);
});

test("session refuses non-HTTPS and non-origin-only homeserver URLs", async () => {
  for (const url of ["http://matrix.example.test","https://matrix.example.test/path",
    "https://user:password@matrix.example.test","https://matrix.example.test/?secret=x"]) {
    const {options} = fixture();
    options.session.baseUrl = url;
    await assert.rejects(openExperimentalSupportSession(options));
  }
});

test("protected session unlocks an existing device and never falls back on failure", async () => {
  const {options,calls,lifecycle}=fixture();
  const passphrase="synthetic long test passphrase";
  const envelope=await createDeviceKeyEnvelope({session:options.session,passphrase});
  for(const invalid of [{envelope:null},{passphrase:"wrong synthetic passphrase"}]) {
    await assert.rejects(openProtectedSupportSession({...options,envelope,passphrase,...invalid}));
    assert.equal(lifecycle.length,0);
    assert.equal(calls.length,0);
  }
  const session=await openProtectedSupportSession({...options,envelope,passphrase});
  try {
    assert.deepEqual(await session.sendText("protected"),{eventId:"$event"});
  } finally { await session.close(); }
  await assert.rejects(session.sendText("after close"));
});
