import CatalogRow, { useRecordActions } from "@/dashboard/components/catalog/CatalogRow";
import CategoryMark from "@/dashboard/components/categories/CategoryMark";
import type { CatalogCategory } from "@/dashboard/data/categories";
import { useLanguage } from "@/dashboard/i18n";
import { categoryLabel } from "@/dashboard/lib/catalogRecords";

export type CategoryActions = {
  canDelete: boolean;
  onEdit: (category: CatalogCategory) => void;
  onViewProducts: (category: CatalogCategory) => void;
  onAddProduct: (category: CatalogCategory) => void;
  onToggleFeatured: (category: CatalogCategory) => void;
  onToggleActive: (category: CatalogCategory) => void;
  onDuplicate: (category: CatalogCategory) => void;
  onDelete: (category: CatalogCategory) => void;
};

export default function CategoryList({
  categories,
  selectedId,
  getProductCount,
  actions,
  onSelect,
}: {
  categories: CatalogCategory[];
  selectedId: string;
  getProductCount: (category: CatalogCategory) => number;
  actions: CategoryActions;
  onSelect: (category: CatalogCategory) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const recordActions = useRecordActions();
  return (
    <ul className="cb-rows">
      {categories.map((category) => (
        <CatalogRow
          key={category.id}
          id={category.id}
          name={categoryLabel(category, ar)}
          mark={<CategoryMark category={category} />}
          slug={category.slug}
          productCount={getProductCount(category)}
          active={category.active}
          featured={category.featured}
          selected={category.id === selectedId}
          onOpen={() => onSelect(category)}
          menu={recordActions({
            record: category,
            addLabel: ar ? "منتج جديد" : "Add Product",
            storeHref: `/category/${encodeURIComponent(category.slug)}`,
            deleteLabel: t("Delete"),
            canDelete: actions.canDelete,
            onEdit: () => actions.onEdit(category),
            onViewProducts: () => actions.onViewProducts(category),
            onAddProduct: () => actions.onAddProduct(category),
            onToggleFeatured: () => actions.onToggleFeatured(category),
            onToggleActive: () => actions.onToggleActive(category),
            onDuplicate: () => actions.onDuplicate(category),
            onDelete: () => actions.onDelete(category),
          })}
        />
      ))}
    </ul>
  );
}
