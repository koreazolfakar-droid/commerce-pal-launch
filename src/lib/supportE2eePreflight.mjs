// Experimental Matrix client preflight; not wired into production chat.
// This validates policy only. The real Matrix SDK must perform cryptography.
// The room and roster must come from independently verified local enrollment,
// not from a mutable server response. Never substitute plaintext on failure.
export async function assertSupportE2eeReady(client, enrollment) {
  const fail = () => { throw new Error("Secure conversation unavailable; verify devices and try again."); };
  if (!enrollment || typeof enrollment.roomId !== "string" ||
      !Array.isArray(enrollment.participants) || enrollment.participants.length < 2) fail();
  const expected = new Set(enrollment.participants);
  if (expected.size !== enrollment.participants.length ||
      [...expected].some(id => typeof id !== "string" || !id.startsWith("@"))) fail();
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
  for (const id of expected) {
    const identity = await crypto.getUserVerificationStatus(id);
    if (identity?.needsUserApproval !== false || identity.isCrossSigningVerified() !== true) fail();
    const knownDevices = devices.get(id);
    if (!knownDevices?.size) fail();
    for (const deviceId of knownDevices.keys()) {
      const trust = await crypto.getDeviceVerificationStatus(id, deviceId);
      if (trust?.crossSigningVerified !== true || trust.signedByOwner !== true) fail();
    }
  }
  checkRoster();
  if (client.getSyncState() !== "SYNCING" || !await crypto.isEncryptionEnabledInRoom(enrollment.roomId)) fail();
  // This is not authorization to send: integrate the SDK's verified-device
  // isolation policy at encryption time and test actual wire events first.
  return true;
}
