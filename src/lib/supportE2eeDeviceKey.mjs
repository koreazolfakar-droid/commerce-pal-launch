// Experimental local device key envelope. Web Crypto protects the Matrix
// storage key at rest; this does not implement Matrix message cryptography,
// cross-signing recovery, or protection from compromised client JavaScript.
const encoder = new TextEncoder();
const iterations = 600_000;
const deny = () => new Error("Unable to unlock secure device storage.");
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
function unhex(value, length) {
  if (typeof value !== "string" || value.length !== length * 2 || !/^[0-9a-f]+$/.test(value)) throw deny();
  return Uint8Array.from(value.match(/../g), b => Number.parseInt(b,16));
}
function context({baseUrl,userId,deviceId} = {}) {
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
      url.search || url.hash || typeof userId !== "string" || !userId.startsWith("@") ||
      userId.length > 512 || typeof deviceId !== "string" || !deviceId || deviceId.length > 255) throw deny();
  return encoder.encode(JSON.stringify(["space-call-matrix-device-storage",1,url.origin,userId,deviceId]));
}
async function derive(passphrase,salt,crypto) {
  if (typeof passphrase !== "string" || passphrase.length < 16 || passphrase.length > 1024) throw deny();
  const bytes = encoder.encode(passphrase);
  try {
    const material = await crypto.subtle.importKey("raw",bytes,"PBKDF2",false,["deriveKey"]);
    return await crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations,hash:"SHA-256"},material,
      {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  } finally { bytes.fill(0); }
}
// Call only on explicit new device enrollment. Persist the returned envelope
// locally before opening the SDK. Never regenerate after an unlock failure.
export async function createDeviceKeyEnvelope({session,passphrase,crypto=globalThis.crypto}) {
  let raw;
  try {
    const aad = context(session);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await derive(passphrase,salt,crypto);
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
      {name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,raw));
    return Object.freeze({version:1,kdf:"PBKDF2-SHA256",iterations,salt:hex(salt),iv:hex(iv),ciphertext:hex(ciphertext)});
  } catch { throw deny(); }
  finally { raw?.fill(0); }
}
// Keep returned key bytes only in the client; caller owns their lifetime.
export async function unlockDeviceKeyEnvelope({session,passphrase,envelope,crypto=globalThis.crypto}) {
  try {
    const aad = context(session);
    if (!envelope || envelope.version !== 1 || envelope.kdf !== "PBKDF2-SHA256" ||
        envelope.iterations !== iterations || Object.keys(envelope).length !== 6) throw deny();
    const salt = unhex(envelope.salt,16), iv = unhex(envelope.iv,12);
    const ciphertext = unhex(envelope.ciphertext,48);
    const key = await derive(passphrase,salt,crypto);
    const raw = new Uint8Array(await crypto.subtle.decrypt(
      {name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,ciphertext));
    if (raw.length !== 32) { raw.fill(0); throw deny(); }
    return raw;
  } catch { throw deny(); }
}
