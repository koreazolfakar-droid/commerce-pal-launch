// Strict local outbound Megolm rotation policy. The SDK generates keys.
// Do not use a timer to rotate idle rooms: rotate before the next send.
export const SUPPORT_ROTATION_MS = 60_000;
export const SUPPORT_ROTATION_MESSAGES = 10;
const deny = () => new Error("Secure session rotation required.");
export function createSupportKeyRotation({crypto,roomId,wallNow=Date.now,
  monotonicNow=()=>globalThis.performance.now()}) {
  if (typeof crypto?.forceDiscardSession !== "function") throw deny();
  let started, count=0, activeId, roster, pending=false, permitted=false;
  const retiredIds = new Set();
  let generation=0,lastWall,lastMono;
  function observe() {
    const wall=wallNow(),mono=monotonicNow();
    const valid=Number.isFinite(wall)&&Number.isFinite(mono);
    const rollback=valid&&((lastWall!==undefined&&wall<lastWall)||(lastMono!==undefined&&mono<lastMono));
    if(valid){lastWall=wall;lastMono=mono;}
    return {wall,mono,valid,rollback};
  }
  const expired = () => {
    const {wall,mono,valid,rollback}=observe();
    return !started || !valid || rollback || wall<started.wall || mono<started.mono ||
      wall-started.wall>=SUPPORT_ROTATION_MS || mono-started.mono>=SUPPORT_ROTATION_MS;
  };
  function invalidate() {
    generation++;
    if (activeId) retiredIds.add(activeId);
    started=undefined;count=0;activeId=undefined;permitted=false;
  }
  return Object.freeze({
    invalidate,
    // Called at the actual outbound wire boundary, before fetch.
    authorizeWire(sessionId) {
      if (!pending || !permitted) throw deny();
      if (expired()) { invalidate(); throw deny(); }
      if (count>SUPPORT_ROTATION_MESSAGES ||
          typeof sessionId!=="string" || !sessionId || retiredIds.has(sessionId) ||
          (activeId && sessionId!==activeId)) throw deny();
      activeId=sessionId;
      permitted=false; // SDK retries must obtain a new authorized send.
    },
    async send(verifiedRoster, operation) {
      if (pending || typeof verifiedRoster!=="string" || !verifiedRoster ||
          typeof operation!=="function") throw deny();
      pending=true;
      try {
        let epoch=generation;
        if (expired() || count>=SUPPORT_ROTATION_MESSAGES || roster!==verifiedRoster) {
          invalidate();
          epoch=generation;
          const {wall,mono,valid,rollback}=observe();
          if (!valid||rollback) throw deny();
          await crypto.forceDiscardSession(roomId);
          if(epoch!==generation) throw deny();
          started={wall,mono};
          roster=verifiedRoster;
        }
        if (expired()) throw deny();
        count++;
        permitted=true;
        const result=await operation();
        if (epoch!==generation || permitted || !activeId) throw deny();
        return result;
      } catch(error) {
        invalidate();
        throw error;
      } finally { permitted=false;pending=false; }
    },
  });
}
