import type { DashboardCollectionListItem } from "@/dashboard/data/collections";

export type CollectionFilter = "all" | "active" | "draft" | "featured";
/** What is still missing before a collection is ready for shoppers. */
export type CollectionGap = "products" | "arabic" | "image";
export type CollectionGapFilter = "" | CollectionGap;

type Row = Pick<
  DashboardCollectionListItem,
  "title" | "titleAr" | "handle" | "imageUrl" | "isActive" | "isFeatured" | "productCount"
>;

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const MISSING: Record<CollectionGap, (item: Row) => boolean> = {
  products: (item) => item.productCount === 0,
  arabic: (item) => !item.titleAr.trim(),
  image: (item) => !item.imageUrl.trim(),
};

export function countCollectionGaps(collections: readonly Row[]): Record<CollectionGap, number> {
  return {
    products: collections.filter(MISSING.products).length,
    arabic: collections.filter(MISSING.arabic).length,
    image: collections.filter(MISSING.image).length,
  };
}

export function filterCollections<T extends Row>(
  collections: readonly T[],
  search: string,
  filter: CollectionFilter,
  gap: CollectionGapFilter = "",
) {
  const term = search.trim().toLowerCase();
  return collections.filter((item) => {
    if (filter === "active" && !item.isActive) return false;
    if (filter === "draft" && item.isActive) return false;
    if (filter === "featured" && !item.isFeatured) return false;
    if (gap && !MISSING[gap](item)) return false;
    if (!term) return true;
    return `${item.title} ${item.handle} ${item.titleAr}`.toLowerCase().includes(term);
  });
}

type Placed = { id: string; title: string; sortOrder: number };
const byPlace = (a: Placed, b: Placed) =>
  a.sortOrder - b.sortOrder || a.title.localeCompare(b.title);

function place<T extends Placed>(collections: readonly T[], id: string, target: number) {
  // Keep the existing sort-order and title tie-breaker, and never mutate input.
  const ordered = [...collections].sort(byPlace);
  const index = ordered.findIndex((item) => item.id === id);
  if (index < 0 || target < 0 || target >= ordered.length || target === index) return null;
  const [moved] = ordered.splice(index, 1);
  ordered.splice(target, 0, moved);
  return ordered.map((item, sortOrder) => ({ ...item, sortOrder }));
}

export function moveCollection<T extends Placed>(
  collections: readonly T[],
  id: string,
  direction: -1 | 1,
): T[] | null {
  const index = [...collections].sort(byPlace).findIndex((item) => item.id === id);
  return index < 0 ? null : place(collections, id, index + direction);
}

/** `target` counts from 0. */
export function moveCollectionTo<T extends Placed>(
  collections: readonly T[],
  id: string,
  target: number,
): T[] | null {
  return place(collections, id, target);
}
