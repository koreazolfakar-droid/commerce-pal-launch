/** One or two letters for the avatar; works for Arabic and Latin names and for emails. */
export function accountInitials(name: string) {
  const clean = name.includes("@") ? name.split("@")[0] : name;
  const words = clean.split(/[\s._-]+/).filter(Boolean);
  if (!words.length) return "";
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
  return letters
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toLocaleUpperCase();
}
