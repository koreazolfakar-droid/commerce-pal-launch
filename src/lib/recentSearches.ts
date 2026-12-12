const STORAGE_KEY = "space-call:recent-searches";
const MAX_RECENT = 6;

/** Recent search terms, newest first. Stored only on this device. */
export function readRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string").slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

function write(terms: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(terms));
  } catch {
    // Storage can be unavailable (private mode); recent searches are optional.
  }
  return terms;
}

export function rememberSearch(term: string): string[] {
  const value = term.trim().slice(0, 80);
  const current = readRecentSearches();
  if (!value) return current;
  const key = value.toLocaleLowerCase();
  return write(
    [value, ...current.filter((item) => item.toLocaleLowerCase() !== key)].slice(0, MAX_RECENT),
  );
}

export function clearRecentSearches(): string[] {
  return write([]);
}
