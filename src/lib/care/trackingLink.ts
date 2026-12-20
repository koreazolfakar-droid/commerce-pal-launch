// Tracking links keep the reference and code in the URL fragment, which
// browsers never send to a server. A head script moves them into this tab's
// session storage and strips the fragment before the app starts.
// Framework-free.

export const CARE_TRACK_PATH = "/repairs/track";
export const CARE_TRACK_STORAGE_KEY = "space-call:care-track";

export type CareTrackPair = { reference: string; code: string };

type CareStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const CROCKFORD = /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]+$/;

function westernDigits(value: string) {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function compact(value: string) {
  return westernDigits(String(value ?? ""))
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

function crockfordGroup(value: string) {
  const mapped = value.replace(/O/g, "0").replace(/[IL]/g, "1");
  return CROCKFORD.test(mapped) ? mapped : null;
}

/** `PREFIX-XXXX-XXXX`, or null. Look-alike letters are read only in the random groups. */
export function normalizeCareReference(input: string): string | null {
  const value = compact(input);
  if (value.length < 10 || value.length > 12) return null;
  const prefix = value.slice(0, -8);
  if (!/^[A-Z]{2,4}$/.test(prefix)) return null;
  const groups = crockfordGroup(value.slice(-8));
  return groups ? `${prefix}-${groups.slice(0, 4)}-${groups.slice(4)}` : null;
}

/** `XXXXXX-XXXXXX-XXXXXX-XXXXXX` (24 Crockford characters), or null. */
export function normalizeCareCode(input: string): string | null {
  const value = compact(input);
  if (value.length !== 24) return null;
  const code = crockfordGroup(value);
  return code ? code.match(/.{6}/g)!.join("-") : null;
}

export function buildCareTrackingLink(siteUrl: string, reference: string, code: string): string {
  const ref = normalizeCareReference(reference);
  const secret = normalizeCareCode(code);
  if (!ref || !secret) throw new Error("care_tracking_link_invalid");
  return `${siteUrl.replace(/\/+$/, "")}${CARE_TRACK_PATH}#ref=${ref}&code=${secret}`;
}

const RAW_REFERENCE = /^[A-Za-z0-9-]{1,24}$/;
const RAW_CODE = /^[A-Za-z0-9-]{1,40}$/;

export function parseCareTrackingFragment(hash: string): CareTrackPair | null {
  const params = new Map<string, string>();
  for (const part of String(hash ?? "")
    .replace(/^#/, "")
    .split("&")) {
    const at = part.indexOf("=");
    if (at > 0) params.set(part.slice(0, at), part.slice(at + 1));
  }
  const rawRef = params.get("ref") ?? "";
  const rawCode = params.get("code") ?? "";
  if (!RAW_REFERENCE.test(rawRef) || !RAW_CODE.test(rawCode)) return null;
  const reference = normalizeCareReference(rawRef);
  const code = normalizeCareCode(rawCode);
  return reference && code ? { reference, code } : null;
}

/**
 * Runs in the document head before any other script. Only on the tracking
 * path with a hash: keeps a well-formed pair in session storage and always
 * removes the fragment from the address. Never throws.
 */
export const CARE_TRACK_FRAGMENT_SCRIPT = `(function(){try{var l=location;var p=l.pathname.replace(/\\/+$/,"");if(p!==${JSON.stringify(CARE_TRACK_PATH)}||!l.hash||l.hash.length<2)return;var h=l.hash.slice(1);try{var v={};h.split("&").forEach(function(s){var i=s.indexOf("=");if(i>0)v[s.slice(0,i)]=s.slice(i+1)});if(${RAW_REFERENCE}.test(v.ref||"")&&${RAW_CODE}.test(v.code||"")){sessionStorage.setItem(${JSON.stringify(CARE_TRACK_STORAGE_KEY)},JSON.stringify({reference:v.ref,code:v.code}))}}catch(e){}history.replaceState(history.state,"",l.pathname+l.search)}catch(e){}})();`;

export function readStoredCareTrack(storage: CareStorage): CareTrackPair | null {
  try {
    const raw = storage.getItem(CARE_TRACK_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CareTrackPair> | null;
    const reference = normalizeCareReference(String(value?.reference ?? ""));
    const code = normalizeCareCode(String(value?.code ?? ""));
    return reference && code ? { reference, code } : null;
  } catch {
    return null;
  }
}

export function storeCareTrack(storage: CareStorage, pair: CareTrackPair): void {
  const reference = normalizeCareReference(pair.reference);
  const code = normalizeCareCode(pair.code);
  if (!reference || !code) return;
  try {
    storage.setItem(CARE_TRACK_STORAGE_KEY, JSON.stringify({ reference, code }));
  } catch {
    // Private mode or a full quota: the customer can still type the code.
  }
}

export function clearStoredCareTrack(storage: CareStorage): void {
  try {
    storage.removeItem(CARE_TRACK_STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
