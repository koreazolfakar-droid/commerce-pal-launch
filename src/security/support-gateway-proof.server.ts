/**
 * The Worker's proof to the database that a support chat call comes from it (see migration
 * 20261226190000). The key is derived one way from the service key that the Worker already has:
 * it reveals neither that key nor the master key of the messages, and a new service key ends it.
 */
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");

async function hmac(key: Uint8Array<ArrayBuffer>, text: string) {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", imported, encoder.encode(text)));
}

export const deriveProofKey = (serviceKey: string) =>
  hmac(encoder.encode(serviceKey), "space-call-chat|gateway-proof|v1");

/** The arguments of `support_gateway`: valid for this account, action and content, once, now. */
export async function signProof(proofKey: string, user: string, action: string, payload: string) {
  const at = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID();
  const key = Uint8Array.from(proofKey.match(/../g) ?? [], (byte) => parseInt(byte, 16));
  const text = ["space-call-chat|gateway|v1", action, user, at, nonce, payload].join("\n");
  return {
    p_action: action,
    p_payload: payload,
    p_at: at,
    p_nonce: nonce,
    p_mac: await hmac(key, text),
  };
}
