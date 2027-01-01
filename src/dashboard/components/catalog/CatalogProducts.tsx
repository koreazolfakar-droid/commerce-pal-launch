import CatalogPager from "@/dashboard/components/catalog/CatalogPager";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { MONEY_LOCALE } from "@/dashboard/lib/format";
import { ArrowLeftRight, ExternalLink, Pencil, Plus, Unlink } from "lucide-react";
import { useState } from "react";
import { useLocation } from "wouter";

const STATUS_TONES = { Active: "good", Draft: "warn", Archived: "neutral" } as const;
const PAGE_SIZE = 12;

/** The products of one category or brand, twelve at a time. */
export default function CatalogProducts({
  id,
  ownerId,
  note,
  emptyText,
  moveLabel,
  removeLabel,
  products,
  /** The other half of a product's place: its brand here, its category there. */
  detail,
  onAssign,
  onMove,
  onRemove,
}: {
  id: string;
  ownerId: string;
  note: string;
  emptyText: string;
  moveLabel: string;
  removeLabel: string;
  products: DashboardProduct[];
  detail: (product: DashboardProduct) => string;
  onAssign: () => void;
  onMove: (product: DashboardProduct) => void;
  onRemove: (product: DashboardProduct) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [pagination, setPagination] = useState({ ownerId, page: 0 });
  const pageCount = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  // Another category or brand starts at its first page.
  const page = pagination.ownerId === ownerId ? Math.min(pagination.page, pageCount - 1) : 0;
  const visibleProducts = products.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const money = new Intl.NumberFormat(MONEY_LOCALE, { style: "currency", currency: "USD" });

  const assign = (
    <button type="button" className="sc-btn" onClick={onAssign}>
      <Plus aria-hidden="true" />
      {t("Assign Products")}
    </button>
  );

  return (
    <section id={id} aria-label={t("Products")}>
      {products.length ? (
        <>
          <div className="cb-section-line">
            <p className="sc-muted grow">{note}</p>
            {assign}
          </div>
          <ul className="cb-products">
            {visibleProducts.map((product) => {
              const stock = product.stock <= 0 ? "out" : product.stock <= 10 ? "low" : "good";
              return (
                <li key={product.id}>
                  <button
                    type="button"
                    className="sc-product-open"
                    onClick={() => navigate("/dashboard/products/" + product.id)}
                  >
                    <Thumb src={product.image} size={44} />
                    <span className="grow">
                      <span dir="auto" className="sc-one-line sc-strong">
                        {product.name}
                      </span>
                      <span className="sc-sub-line cb-cut">
                        <bdi>{detail(product)}</bdi>
                        {product.sku ? (
                          <>
                            {" · "}
                            <bdi dir="ltr">{product.sku}</bdi>
                          </>
                        ) : null}
                      </span>
                    </span>
                  </button>
                  <span className="cb-product-stock sc-stock-text" data-stock={stock}>
                    {stock === "out"
                      ? ar
                        ? "نفد"
                        : "Out"
                      : ar
                        ? `${product.stock} بالمخزون`
                        : `${product.stock} in stock`}
                  </span>
                  <span className="cb-product-status">
                    <Pill tone={STATUS_TONES[product.status]}>{t(product.status)}</Pill>
                  </span>
                  <bdi dir="ltr" className="cb-product-price sc-strong">
                    {money.format(product.price)}
                  </bdi>
                  <MoreMenu
                    label={ar ? `إجراءات ${product.name}` : `Actions for ${product.name}`}
                    triggerClassName="sc-btn is-icon is-ghost"
                    items={[
                      {
                        key: "edit",
                        label: t("Edit Product"),
                        icon: Pencil,
                        onSelect: () => navigate("/dashboard/products/" + product.id),
                      },
                      product.status === "Active" && {
                        key: "view",
                        label: ar ? "افتحو بالمتجر" : "View in store",
                        icon: ExternalLink,
                        href: `/product/${encodeURIComponent(product.handle)}`,
                        external: true,
                      },
                      {
                        key: "move",
                        label: moveLabel,
                        icon: ArrowLeftRight,
                        onSelect: () => onMove(product),
                      },
                      {
                        key: "remove",
                        label: removeLabel,
                        icon: Unlink,
                        danger: true,
                        onSelect: () => onRemove(product),
                      },
                    ]}
                  />
                </li>
              );
            })}
          </ul>
          {pageCount > 1 ? (
            <div className="sc-foot is-inside">
              <span>
                <bdi dir="ltr">
                  {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, products.length)}
                </bdi>{" "}
                {ar ? "من" : "of"} {products.length}
              </span>
              <span className="sc-foot-end">
                <CatalogPager
                  page={page}
                  pageCount={pageCount}
                  onChange={(next) => setPagination({ ownerId, page: next })}
                />
              </span>
            </div>
          ) : null}
        </>
      ) : (
        <div className="sc-empty cb-empty-small">
          <p>{emptyText}</p>
          {assign}
        </div>
      )}
    </section>
  );
}
