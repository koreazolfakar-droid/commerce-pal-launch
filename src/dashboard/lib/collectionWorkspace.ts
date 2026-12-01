import type { DashboardCollectionListItem } from "@/dashboard/data/collections";

export type CollectionFilter = "all" | "active" | "draft" | "featured";

export function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function filterCollections(
  collections: readonly DashboardCollectionListItem[],
  search: string,
  filter: CollectionFilter,
) {
  const term = search.trim().toLowerCase();
  return collections.filter((item) => {
    if (filter === "active" && !item.isActive) return false;
    if (filter === "draft" && item.isActive) return false;
    if (filter === "featured" && !item.isFeatured) return false;
    if (!term) return true;
    return `${item.title} ${item.handle} ${item.titleAr}`.toLowerCase().includes(term);
  });
}

// Keep the existing sort-order and title tie-breaker, and never mutate input.
export function moveCollection(
  collections: readonly DashboardCollectionListItem[],
  id: string,
  direction: -1 | 1,
): DashboardCollectionListItem[] | null {
  const ordered = [...collections].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title),
  );
  const index = ordered.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= ordered.length) return null;
  [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
  return ordered.map((item, sortOrder) => ({ ...item, sortOrder }));
}
