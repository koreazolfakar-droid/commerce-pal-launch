// Experimental browser adapter. Never imported by the live support chat.
// Matrix Rust crypto owns the cryptography; the adapter enforces transport
// policy and independent enrollment, not a new cryptographic protocol.
import { assertSupportE2eeReady } from "./supportE2eePreflight.mjs";

const deny = () => new Error("Secure chat unavailable. No plaintext message was sent.");

export function createEncryptedRoomFetch({ origin, roomId, fetchImpl }) {
  const base = new URL(origin);
  if (base.protocol !== "https:" || base.username || base.password ||
      base.pathname !== "/" || base.search || base.hash || typeof fetchImpl !== "function") throw deny();
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== base.origin || !url.pathname.startsWith("/_matrix/client/") ||
        url.searchParams.has("access_token")) throw deny();
    // Inspect every room send, not only calls made by our composer. Reject
    // unrecognized forms and alternate rooms, including encoded delimiters.
    const parts = url.pathname.split("/").map(part => decodeURIComponent(part));
    if (parts.some(part => part.includes("/") || part.includes("\\") || part === "." || part === "..")) throw deny();
    if (parts[4] === "rooms" && parts[6] === "send") {
      if (parts.length !== 9 || parts[5] !== roomId ||
          parts[7] !== "m.room.encrypted" || request.method !== "PUT") throw deny();
      const event = await request.clone().json().catch(() => null);
      if (!event || event.algorithm !== "m.megolm.v1.aes-sha2" ||
          typeof event.ciphertext !== "string" || !event.ciphertext ||
          typeof event.session_id !== "string" || !event.session_id ||
          Object.keys(event).some(key => !["algorithm","ciphertext","session_id","sender_key","device_id"].includes(key))) throw deny();
    }
    // This text-only adapter cannot send media, state changes, or messages
    // through other room-write routes. Other crypto/sync API calls remain
    // necessary for the SDK; this is not a general network DLP system.
    if (parts[4] === "rooms" && !["GET","HEAD"].includes(request.method) &&
        parts[6] !== "send" && parts[6] !== "receipt" && parts[6] !== "read_markers") throw deny();
    return fetchImpl(new Request(request, { redirect: "error", credentials: "omit" }));
  };
}

// Must be supplied by a trusted local enrollment flow, never populated from
// Supabase or a Matrix room's mutable membership list alone.
export async function openExperimentalSupportSession({
  sdk, OnlySignedDevicesIsolationMode, EventShieldColour, session, enrollment, storageKey,
  lockManager = globalThis.navigator?.locks, fetchImpl = globalThis.fetch,
}) {
  if (EventShieldColour?.NONE === undefined || !lockManager?.request || !(storageKey instanceof Uint8Array) || storageKey.length !== 32 ||
      !session?.deviceId || !session?.accessToken || !session?.userId ||
      !enrollment?.participants?.includes(session.userId) ||
      typeof enrollment.roomId !== "string" || !enrollment.roomId.startsWith("!")) throw deny();
  const pinned = Object.freeze({ roomId: enrollment.roomId, participants: Object.freeze([...enrollment.participants]) });
  const origin = new URL(session.baseUrl).origin;
  // A single cross-tab lock protects each local crypto database from
  // concurrent Matrix Rust SDK instances.
  const prefix = "space-call-e2ee:" + JSON.stringify([origin, session.userId, session.deviceId]);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  let client;
  let closed = false;
  let sending = false;
  let lockTask;
  const close = async () => {
    if (!closed) {
      closed = true;
      try { client?.stopClient(); } finally { release(); }
    }
    await lockTask;
  };
  lockTask = lockManager.request(prefix, { mode: "exclusive", ifAvailable: true }, async lock => {
    if (!lock) { rejectReady(deny()); return; }
    try {
      client = sdk.createClient({
        baseUrl: origin, userId: session.userId, deviceId: session.deviceId,
        accessToken: session.accessToken, useAuthorizationHeader: true, disableVoip: true,
        fetchFn: createEncryptedRoomFetch({ origin, roomId: pinned.roomId, fetchImpl }),
      });
      await client.initRustCrypto({ useIndexedDB: true, cryptoDatabasePrefix: prefix, storageKey });
      const crypto = client.getCrypto();
      if (!crypto) throw deny();
      crypto.setDeviceIsolationMode(new OnlySignedDevicesIsolationMode());
      await client.startClient({ initialSyncLimit: 20 });
      resolveReady(Object.freeze({
        async sendText(value) {
          if (closed || sending || typeof value !== "string" || !value.trim() ||
              value.length > 2000 || new TextEncoder().encode(value).length > 8000) throw deny();
          sending = true;
          try {
            await assertSupportE2eeReady(client, pinned);
            if (closed) throw deny();
            // The SDK encrypts at send time; the fetch guard refuses any
            // plaintext room event if the SDK sees a downgrade or race.
            const result = await client.sendTextMessage(pinned.roomId, value.trim());
            if (typeof result?.event_id !== "string" || !result.event_id) throw deny();
            return { eventId: result.event_id };
          } finally { sending = false; }
        },
        async readVerifiedText() {
          if (closed) throw deny();
          await assertSupportE2eeReady(client, pinned);
          const events = client.getRoom(pinned.roomId).getLiveTimeline().getEvents().slice(-100);
          const messages = [];
          const seen = new Set();
          for (const event of events) {
            const sender = event.getSender();
            const id = event.getId();
            if (!pinned.participants.includes(sender) || !id || seen.has(id) ||
                event.getRoomId() !== pinned.roomId || event.getWireType() !== "m.room.encrypted" ||
                event.getType() !== "m.room.message" || event.isDecryptionFailure()) continue;
            const info = await crypto.getEncryptionInfoForEvent(event);
            if (!info || info.shieldColour !== EventShieldColour.NONE || info.shieldReason != null) continue;
            const body = event.getContent();
            if (body?.msgtype !== "m.text" || typeof body.body !== "string" ||
                !body.body.trim() || body.body.length > 2000) continue;
            seen.add(id);
            // Only plain text is returned, never formatted HTML or arbitrary
            // event content. Render through React text nodes, not innerHTML.
            messages.push({ id, sender, body: body.body, timestamp: event.getTs() });
          }
          if (closed) throw deny();
          await assertSupportE2eeReady(client, pinned);
          if (closed) throw deny();
          return messages;
        },
        close,
      }));
      await held;
    } catch {
      try { client?.stopClient(); } finally { rejectReady(deny()); }
    }
  }).catch(() => rejectReady(deny()));
  return ready;
}
