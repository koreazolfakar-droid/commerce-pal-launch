/** Adds what was typed ("a, b") to the tags, each one once. */
export function mergeTags(tags: string[], typed: string) {
  const next = [...tags];
  for (const tag of typed.split(/[,،]/).map((part) => part.trim())) {
    if (tag && !next.some((known) => known.toLowerCase() === tag.toLowerCase())) next.push(tag);
  }
  return next;
}

/** "+96103000404" as "+961 03 000 404"; numbers of another shape stay as stored. */
export function phoneLabel(phone: string) {
  const parts = /^\+?961(\d{1,2})(\d{3})(\d{3})$/.exec(phone.replace(/\s+/g, ""));
  return parts ? `+961 ${parts[1]} ${parts[2]} ${parts[3]}` : phone;
}
