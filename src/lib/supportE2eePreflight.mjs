// Experimental Matrix client preflight; not wired into production chat.
// This validates policy only. The real Matrix SDK must perform cryptography.
// The room and roster must come from independently verified local enrollment,
// not from a mutable server response. Never substitute plaintext on failure.
// Cross-signing master keys are public Ed25519 keys, not secrets. The
// expected values must be confirmed out of band and retained on the device.
export function validateSupportEnrollment(enrollment) {
  const fail = () => { throw new Error("Invalid independently verified enrollment."); };
  if (!enrollment || typeof enrollment.roomId !== "string" ||
      !enrollment.roomId.startsWith("!") ||
      !Array.isArray(enrollment.participants) || enrollment.participants.length < 2 ||
      enrollment.participants.length > 20 || !enrollment.masterKeys ||
      typeof enrollment.masterKeys !== "object") fail();
  const ids = [...enrollment.participants];
  if (new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== "string" || !id.startsWith("@")) ||
      Object.keys(enrollment.masterKeys).length !== ids.length) fail();
  const masterKeys = Object.create(null);
  for (const id of ids) {
    const key = enrollment.masterKeys[id];
    if (!Object.hasOwn(enrollment.masterKeys, id) ||
        typeof key !== "string" || !/^[A-Za-z0-9+/]{43}$/.test(key)) fail();
    masterKeys[id] = key;
  }
  return Object.freeze({
    roomId: enrollment.roomId,
    participants: Object.freeze(ids),
    masterKeys: Object.freeze(masterKeys),
  });
}

export function getMasterKeyForUser(userId, keys) {
  const master = keys?.master_key;
  if (master?.user_id !== userId || !Array.isArray(master.usage) ||
      master.usage.length !== 1 || master.usage[0] !== "master" ||
      !master.keys || Object.keys(master.keys).length !== 1) return null;
  const [id, key] = Object.entries(master.keys)[0];
  return typeof key === "string" && /^[A-Za-z0-9+/]{43}$/.test(key) &&
    id === "ed25519:" + key ? key : null;
}

export async function assertSupportE2eeReady(client, enrollment, onVerifiedRoster) {
  const fail = () => { throw new Error("Secure conversation unavailable; verify devices and try again."); };
  enrollment = validateSupportEnrollment(enrollment);
  const expected = new Set(enrollment.participants);
  const ownId = client.getUserId();
  if (!expected.has(ownId) || client.getSyncState() !== "SYNCING") fail();
  const crypto = client.getCrypto();
  const room = client.getRoom(enrollment.roomId);
  if (!crypto || !room || !await crypto.isEncryptionEnabledInRoom(enrollment.roomId)) fail();
  const checkRoster = () => {
    const joined = new Set(room.getJoinedMembers().map(member => member.userId));
    if (joined.size !== expected.size || [...expected].some(id => !joined.has(id)) ||
        room.getMembersWithMembership("invite").length !== 0) fail();
  };
  checkRoster();
  const devices = await crypto.getUserDeviceInfo([...expected], true);
  const roster = [];
  for (const id of expected) {
    const identity = await crypto.getUserVerificationStatus(id);
    if (identity?.needsUserApproval !== false || identity.isCrossSigningVerified() !== true) fail();
    const publicKeys = await crypto.getUserCrossSigningKeys(id);
    if (getMasterKeyForUser(id, publicKeys) !== enrollment.masterKeys[id]) fail();
    const knownDevices = devices.get(id);
    if (!knownDevices?.size) fail();
    roster.push([id, [...knownDevices.keys()].sort()]);
    for (const deviceId of knownDevices.keys()) {
      const trust = await crypto.getDeviceVerificationStatus(id, deviceId);
      if (trust?.crossSigningVerified !== true || trust.signedByOwner !== true || trust.blocked !== false) fail();
    }
  }
  checkRoster();
  if (client.getSyncState() !== "SYNCING" || !await crypto.isEncryptionEnabledInRoom(enrollment.roomId)) fail();
  // This is not authorization to send: integrate the SDK's verified-device
  // isolation policy at encryption time and test actual wire events first.
  if (onVerifiedRoster) onVerifiedRoster(JSON.stringify(roster.sort((a,b)=>a[0].localeCompare(b[0]))));
  return true;
}
