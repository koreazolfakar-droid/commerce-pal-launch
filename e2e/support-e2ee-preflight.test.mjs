import assert from "node:assert/strict";
import test from "node:test";
import { assertSupportE2eeReady } from "../src/lib/supportE2eePreflight.mjs";

const customer = "@customer:example.test";
const staff = "@staff:example.test";
const enrollment = { roomId: "!private:example.test", participants: [customer, staff] };
function fixture(overrides = {}) {
  const crypto = {
    isEncryptionEnabledInRoom: async () => true,
    getUserDeviceInfo: async () => new Map(enrollment.participants.map(id => [id, new Map([["device", {}]])])),
    getUserVerificationStatus: async () => ({ needsUserApproval: false, isCrossSigningVerified: () => true }),
    getDeviceVerificationStatus: async () => ({ crossSigningVerified: true, signedByOwner: true }),
    ...overrides.crypto,
  };
  const room = {
    getJoinedMembers: () => enrollment.participants.map(userId => ({userId})),
    getMembersWithMembership: () => [],
    ...overrides.room,
  };
  return {
    getUserId: () => customer,
    getSyncState: () => "SYNCING",
    getRoom: () => room,
    getCrypto: () => crypto,
    ...overrides.client,
  };
}
test("experimental preflight permits an encrypted, verified roster", async () => {
  assert.equal(await assertSupportE2eeReady(fixture(), enrollment), true);
});
test("fails closed for missing crypto, unencrypted rooms and stale sync", async () => {
  for (const c of [
    fixture({client:{getCrypto: () => undefined}}),
    fixture({crypto:{isEncryptionEnabledInRoom: async () => false}}),
    fixture({client:{getSyncState: () => "ERROR"}}),
  ]) await assert.rejects(assertSupportE2eeReady(c, enrollment));
});
test("rejects unexpected members, invites and duplicate enrollment", async () => {
  await assert.rejects(assertSupportE2eeReady(fixture({room:{getJoinedMembers: () => [customer, staff, "@other:example.test"].map(userId => ({userId}))}}), enrollment));
  await assert.rejects(assertSupportE2eeReady(fixture({room:{getMembersWithMembership: () => [{userId:"@other:example.test"}]}}), enrollment));
  await assert.rejects(assertSupportE2eeReady(fixture(), {...enrollment, participants:[customer, customer]}));
});
test("rejects unknown and substituted identities or unsigned devices", async () => {
  for (const c of [
    fixture({crypto:{getUserDeviceInfo: async () => new Map()}}),
    fixture({crypto:{getUserVerificationStatus: async () => ({needsUserApproval:true,isCrossSigningVerified:() => true})}}),
    fixture({crypto:{getDeviceVerificationStatus: async () => ({crossSigningVerified:false,signedByOwner:true})}}),
    fixture({crypto:{getDeviceVerificationStatus: async () => null}}),
  ]) await assert.rejects(assertSupportE2eeReady(c, enrollment));
});
test("rejects encryption downgrade discovered during preflight", async () => {
  let calls = 0;
  await assert.rejects(assertSupportE2eeReady(fixture({crypto:{isEncryptionEnabledInRoom:async () => ++calls === 1}}), enrollment));
});
