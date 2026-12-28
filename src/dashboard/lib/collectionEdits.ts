import { changedCollectionFields, type CollectionInput } from "@/dashboard/lib/collectionForm";

/**
 * Someone else saved while staff were editing. Fields that staff did not touch
 * take the saved value, fields they did touch keep what they typed. `both` names
 * the fields that the two people changed to different values.
 */
export function mergeCollectionEdits(
  opened: CollectionInput,
  mine: CollectionInput,
  latest: CollectionInput,
) {
  const touched = new Set(changedCollectionFields(opened, mine));
  const theirs = changedCollectionFields(opened, latest);
  const merged = { ...latest };
  for (const key of touched) Object.assign(merged, { [key]: mine[key] });
  return {
    merged,
    theirs,
    both: theirs.filter((key) => touched.has(key) && mine[key] !== latest[key]),
  };
}

/**
 * The part of a complete list that one page shows. Null when a product moved in
 * from another page, so its name and price have to be read first.
 */
export function pageFromOrder<T extends { id: string; position: number | null }>(
  ids: readonly string[],
  { offset, limit }: { offset: number; limit: number },
  known: readonly T[],
): T[] | null {
  const byId = new Map(known.map((item) => [item.id, item]));
  const page = ids.slice(offset, offset + limit).map((id, index) => {
    const item = byId.get(id);
    return item && { ...item, position: offset + index + 1 };
  });
  return page.every(Boolean) ? (page as T[]) : null;
}

/** `iphone-cases`, or `iphone-cases-2` when another collection has it. */
export function freeCollectionHandle(wanted: string, taken: ReadonlySet<string>) {
  if (!wanted || !taken.has(wanted)) return wanted;
  let suffix = 2;
  while (taken.has(`${wanted}-${suffix}`)) suffix += 1;
  return `${wanted}-${suffix}`;
}
