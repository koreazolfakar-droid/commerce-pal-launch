/** Validate the complete HIBP SHA-1 range response before returning a verdict. */
export function parsePwnedPasswordRange(body: string, suffix: string): number {
  if (!/^[A-F0-9]{35}$/i.test(suffix)) throw new Error("invalid_hibp_suffix");
  const target = suffix.toUpperCase();
  const lines = body.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (!lines.length) throw new Error("invalid_hibp_response");
  let occurrenceCount = 0;
  let hasRealEntry = false;
  const seen = new Set<string>();
  for (const line of lines) {
    const match = /^([A-F0-9]{35}):([0-9]+)$/i.exec(line);
    if (!match) throw new Error("invalid_hibp_response");
    const candidate = match[1].toUpperCase();
    const count = Number(match[2]);
    if (!Number.isSafeInteger(count) || seen.has(candidate)) {
      throw new Error("invalid_hibp_response");
    }
    seen.add(candidate);
    if (count > 0) hasRealEntry = true;
    if (candidate === target) occurrenceCount = count;
  }
  // Padded zero-count records alone cannot establish that screening succeeded.
  if (!hasRealEntry) throw new Error("invalid_hibp_response");
  return occurrenceCount;
}
