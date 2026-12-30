import MoreMenu, { type MoreMenuItem } from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import { useLanguage } from "@/dashboard/i18n";
import { productCountText } from "@/dashboard/lib/catalogRecords";
import { Copy, ExternalLink, Eye, EyeOff, List, Pencil, Plus, Star, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

/** What a category or a brand can do, in its row and in its panel. */
export function useRecordActions() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return ({
    record,
    addLabel,
    storeHref,
    deleteLabel,
    canDelete,
    onEdit,
    onViewProducts,
    onAddProduct,
    onToggleFeatured,
    onToggleActive,
    onDuplicate,
    onDelete,
    extra,
  }: {
    record: { active: boolean; featured: boolean };
    addLabel: string;
    storeHref: string;
    deleteLabel: string;
    canDelete: boolean;
    onEdit?: () => void;
    onViewProducts?: () => void;
    onAddProduct: () => void;
    onToggleFeatured?: () => void;
    onToggleActive?: () => void;
    onDuplicate: () => void;
    onDelete: () => void;
    extra?: MoreMenuItem;
  }): (MoreMenuItem | false | undefined)[] => [
    onEdit && { key: "edit", label: t("Edit"), icon: Pencil, onSelect: onEdit },
    onViewProducts && {
      key: "products",
      label: ar ? "عرض المنتجات" : "View Products",
      icon: List,
      onSelect: onViewProducts,
    },
    { key: "add", label: addLabel, icon: Plus, onSelect: onAddProduct },
    onToggleFeatured && {
      key: "featured",
      label: record.featured
        ? ar
          ? "شيل من الرئيسية"
          : "Unfeature"
        : ar
          ? "تمييز بالرئيسية"
          : "Feature",
      icon: Star,
      onSelect: onToggleFeatured,
    },
    onToggleActive && {
      key: "active",
      label: record.active ? (ar ? "إخفاء" : "Hide") : ar ? "إظهار" : "Show",
      icon: record.active ? EyeOff : Eye,
      onSelect: onToggleActive,
    },
    record.active && {
      key: "store",
      label: ar ? "فتح بالمتجر" : "View in store",
      icon: ExternalLink,
      href: storeHref,
      external: true,
    },
    { key: "duplicate", label: t("Duplicate"), icon: Copy, onSelect: onDuplicate },
    extra,
    {
      key: "delete",
      // Only an admin may delete the row in the database; an editor's try would
      // move the products and then stop.
      label: canDelete
        ? deleteLabel
        : ar
          ? `${deleteLabel} (للمدير بس)`
          : `${deleteLabel} (admins only)`,
      icon: Trash2,
      danger: canDelete,
      disabled: !canDelete,
      title: canDelete
        ? undefined
        : ar
          ? "الحذف مسموح للمدير بس."
          : "Only an admin can delete this.",
      onSelect: onDelete,
    },
  ];
}

/** One category or brand in the list: its mark, name, how many products, its menu. */
export default function CatalogRow({
  id,
  name,
  mark,
  slug,
  productCount,
  active,
  featured,
  selected,
  check,
  after,
  menu,
  onOpen,
}: {
  id: string;
  name: string;
  mark: ReactNode;
  slug: string;
  productCount: number;
  active: boolean;
  featured: boolean;
  selected: boolean;
  check?: ReactNode;
  after?: ReactNode;
  menu: (MoreMenuItem | false | undefined)[];
  onOpen: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <li data-selected={selected || undefined}>
      {check}
      <button
        type="button"
        data-catalog-open={id}
        aria-current={selected ? "true" : undefined}
        onClick={onOpen}
        className="cb-row-open"
      >
        {mark}
        <span className="grow">
          <span className="cb-row-name">
            <bdi className="sc-one-line sc-strong">{name}</bdi>
            {featured ? (
              <span
                className="cb-star"
                data-off={!active || undefined}
                title={
                  active
                    ? t("Featured on homepage")
                    : t("Featured is saved, but Hidden status takes precedence")
                }
              >
                <Star aria-hidden="true" />
                <span className="sr-only">{t("Featured")}</span>
              </span>
            ) : null}
          </span>
          <span className="sc-sub-line cb-cut">
            {productCountText(productCount, ar)} · <bdi dir="ltr">/{slug}</bdi>
          </span>
        </span>
        {active ? null : <Pill tone="neutral">{t("Hidden")}</Pill>}
      </button>
      {after}
      <MoreMenu
        label={ar ? `إجراءات ${name}` : `Actions for ${name}`}
        triggerClassName="sc-btn is-icon is-ghost"
        items={menu}
      />
    </li>
  );
}
