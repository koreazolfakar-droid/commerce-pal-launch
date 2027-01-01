import type { CatalogCategory } from "@/dashboard/data/categories";

type CategoryAssignment = { categoryId: string | null };

export function buildCategoryProductCounts(products: readonly CategoryAssignment[]) {
  const counts = new Map<string, number>();
  for (const product of products) {
    if (product.categoryId === null) continue;
    counts.set(product.categoryId, (counts.get(product.categoryId) ?? 0) + 1);
  }
  return counts;
}

export function filterAndSortCategories(
  categories: readonly CatalogCategory[],
  productCounts: ReadonlyMap<string, number>,
  query: string,
  statusFilter: string,
  homepageFilter: string,
  sortMode: string,
): CatalogCategory[] {
  const needle = query.trim().toLowerCase();
  const next = categories.filter((category) => {
    const matchesSearch =
      !needle ||
      `${category.name} ${category.nameAr ?? ""} ${category.slug} ${category.description}`
        .toLowerCase()
        .includes(needle);
    const matchesStatus =
      statusFilter === "all" || (statusFilter === "active" ? category.active : !category.active);
    const matchesHomepage =
      homepageFilter === "all" ||
      (homepageFilter === "featured" ? category.featured : !category.featured);
    return matchesSearch && matchesStatus && matchesHomepage;
  });

  return next.sort((a, b) => {
    if (sortMode === "name") return a.name.localeCompare(b.name);
    if (sortMode === "products") {
      return (productCounts.get(b.id) ?? 0) - (productCounts.get(a.id) ?? 0);
    }
    if (sortMode === "updated") {
      return (
        new Date(b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    }
    return a.order - b.order;
  });
}
