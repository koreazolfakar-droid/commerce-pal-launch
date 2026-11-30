// Strict local outbound Megolm rotation policy. The SDK generates keys.
// Do not use a timer to rotate idle rooms: rotate before the next send.
export const SUPPORT_ROTATION_MS = 60_000;
export const SUPPORT_ROTATION_MESSAGES = 10;
const deny = () => new Error("Secure session rotation required.");
export function createSupportKeyRotation({crypto,roomId,wallNow=Date.now,
  monotonicNow=()=>globalThis.performance.now()}) {
  if (typeof crypto?.forceDiscardSession !== "function") throw deny();
  let started, count=0, activeId, previousId, roster, pending=false, permitted=false;
  const expired = () => {
    const wall=wallNow(), mono=monotonicNow();
    return !started || !Number.isFinite(wall) || !Number.isFinite(mono) ||
      wall<started.wall || mono<started.mono ||
      wall-started.wall>=SUPPORT_ROTATION_MS || mono-started.mono>=SUPPORT_ROTATION_MS;
  };
  function invalidate() {
    if (activeId) previousId=activeId;
    started=undefined;count=0;activeId=undefined;permitted=false;
  }
  return Object.freeze({
    invalidate,
    // Called at the actual outbound wire boundary, before fetch.
    authorizeWire(sessionId) {
      if (!pending || !permitted || expired() || count>SUPPORT_ROTATION_MESSAGES ||
          typeof sessionId!=="string" || !sessionId || sessionId===previousId ||
          (activeId && sessionId!==activeId)) throw deny();
      activeId=sessionId;
      permitted=false; // SDK retries must obtain a new authorized send.
    },
    async send(verifiedRoster, operation) {
      if (pending || typeof verifiedRoster!=="string" || !verifiedRoster ||
          typeof operation!=="function") throw deny();
      pending=true;
      try {
        if (expired() || count>=SUPPORT_ROTATION_MESSAGES || roster!==verifiedRoster) {
          invalidate();
          const wall=wallNow(),mono=monotonicNow();
          if (!Number.isFinite(wall)||!Number.isFinite(mono)) throw deny();
          await crypto.forceDiscardSession(roomId);
          started={wall,mono};
          roster=verifiedRoster;
        }
        if (expired()) throw deny();
        count++;
        permitted=true;
        const result=await operation();
        if (permitted || !activeId) throw deny();
        return result;
      } catch(error) {
        invalidate();
        throw error;
      } finally { permitted=false;pending=false; }
    },
  });
}
