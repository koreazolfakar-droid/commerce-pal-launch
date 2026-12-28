import { useLanguage } from "@/dashboard/i18n";
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, Pencil, Plus, Sparkles } from "lucide-react";
import { CategoryGlyph } from "@/components/CategoryGlyph";
import CatalogRowActions from "@/dashboard/components/CatalogRowActions";
import type { CatalogCategory } from "@/dashboard/data/categories";

type CategoryActionProps = {
  category: CatalogCategory;
  selected: boolean;
  productCount: number;
  reorderMode: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onViewProducts: () => void;
  onAddProduct: () => void;
  onToggleFeatured: () => void;
  onToggleActive: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
};

function CategoryRow({
  category,
  selected,
  productCount,
  reorderMode,
  canMoveUp,
  canMoveDown,
  onSelect,
  onEdit,
  onViewProducts,
  onAddProduct,
  onToggleFeatured,
  onToggleActive,
  onDuplicate,
  onDelete,
  onMoveUp,
  onMoveDown,
}: CategoryActionProps) {
  const { t } = useLanguage();
  return (
    <div className={"sc-catalog-master-row" + (selected ? " is-selected" : "")}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className={`flex min-h-[72px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary sm:min-h-[64px] ${reorderMode ? "pe-24 sm:pe-20" : "pe-14"}`}
      >
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-card text-muted-foreground sm:size-10">
          {category.image ? (
            <img src={category.image} alt="" className="size-full object-contain p-1" />
          ) : (
            <CategoryGlyph slug={category.slug} className="size-10 sm:size-9" />
          )}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[13px] font-medium text-foreground">
              {category.name}
            </span>
            {category.featured && (
              <span
                title={
                  category.active
                    ? t("Featured on homepage")
                    : t("Featured is saved, but Hidden status takes precedence")
                }
                className="sc-catalog-flag shrink-0"
              >
                {t("Featured")}
              </span>
            )}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <bdi dir="ltr" className="max-w-[140px] truncate">
              /{category.slug}
            </bdi>
            <span aria-hidden="true">·</span>
            <span>
              <span className="tabular-nums">{productCount}</span> {t("products")}
            </span>
            <span className={"sc-catalog-status " + (category.active ? "is-on" : "is-off")}>
              {category.active ? t("Active") : t("Hidden")}
            </span>
          </span>
        </span>
      </button>

      {/* Centred with margins: a transform here would trap the fixed menu inside this box. */}
      <div className="absolute inset-y-0 end-2 my-auto h-fit">
        {reorderMode ? (
          <div className="flex gap-1">
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={(event) => {
                event.stopPropagation();
                onMoveUp();
              }}
              aria-label={"Move " + category.name + " up"}
              className="grid size-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronUp className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={(event) => {
                event.stopPropagation();
                onMoveDown();
              }}
              aria-label={"Move " + category.name + " down"}
              className="grid size-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-35"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </div>
        ) : (
          <CatalogRowActions
            entityName={category.name}
            entityType="Category"
            actions={[
              { label: "Edit", icon: Pencil, onClick: onEdit },
              { label: "View Products", icon: Eye, onClick: onViewProducts },
              { label: "Add Product", icon: Plus, onClick: onAddProduct },
              {
                label: category.featured ? "Unfeature" : "Feature",
                icon: Sparkles,
                onClick: onToggleFeatured,
              },
              {
                label: category.active ? "Hide" : "Show",
                icon: category.active ? EyeOff : Eye,
                onClick: onToggleActive,
              },
              { label: "Duplicate", icon: Copy, onClick: onDuplicate },
            ]}
            onDelete={onDelete}
          />
        )}
      </div>
    </div>
  );
}

export default function CategoryList({
  categories,
  selectedId,
  getProductCount,
  reorderMode,
  onSelect,
  onEdit,
  onViewProducts,
  onAddProduct,
  onToggleFeatured,
  onToggleActive,
  onDuplicate,
  onDelete,
  onMove,
}: {
  categories: CatalogCategory[];
  selectedId: string;
  getProductCount: (category: CatalogCategory) => number;
  reorderMode: boolean;
  onSelect: (category: CatalogCategory) => void;
  onEdit: (category: CatalogCategory) => void;
  onViewProducts: (category: CatalogCategory) => void;
  onAddProduct: (category: CatalogCategory) => void;
  onToggleFeatured: (category: CatalogCategory) => void;
  onToggleActive: (category: CatalogCategory) => void;
  onDuplicate: (category: CatalogCategory) => void;
  onDelete: (category: CatalogCategory) => void;
  onMove: (categoryId: string, direction: -1 | 1) => void;
}) {
  if (!categories.length) return null;

  return (
    <div className="space-y-0.5">
      {categories.map((category, index) => (
        <CategoryRow
          key={category.id}
          category={category}
          selected={category.id === selectedId}
          productCount={getProductCount(category)}
          reorderMode={reorderMode}
          canMoveUp={index > 0}
          canMoveDown={index < categories.length - 1}
          onSelect={() => onSelect(category)}
          onEdit={() => onEdit(category)}
          onViewProducts={() => onViewProducts(category)}
          onAddProduct={() => onAddProduct(category)}
          onToggleFeatured={() => onToggleFeatured(category)}
          onToggleActive={() => onToggleActive(category)}
          onDuplicate={() => onDuplicate(category)}
          onDelete={() => onDelete(category)}
          onMoveUp={() => onMove(category.id, -1)}
          onMoveDown={() => onMove(category.id, 1)}
        />
      ))}
    </div>
  );
}
