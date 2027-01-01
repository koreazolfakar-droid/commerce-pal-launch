import Thumb from "@/dashboard/components/page/Thumb";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { EyeOff } from "lucide-react";
import type { ReactNode } from "react";

/** The text and settings of a category or brand, as they are saved. */
export function CatalogFacts({
  description,
  emptyDescription,
  facts,
}: {
  description: string;
  emptyDescription: string;
  facts: { label: string; value: ReactNode }[];
}) {
  const { t } = useLanguage();
  return (
    <dl className="cb-facts">
      <div className="is-wide">
        <dt>{t("Description")}</dt>
        <dd className={description ? undefined : "sc-muted"}>
          <bdi>{description || emptyDescription}</bdi>
        </dd>
      </div>
      {facts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || <span className="sc-muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How the home page shows it: its mark, its text and its first four products. */
export function HomepagePreview({
  id,
  title,
  active,
  featured,
  hiddenText,
  featureText,
  mark,
  cover,
  name,
  description,
  products,
}: {
  id: string;
  title: string;
  active: boolean;
  featured: boolean;
  /** Said when it is not on the home page, with the way to put it there. */
  hiddenText: string;
  featureText: string;
  mark: ReactNode;
  cover?: string;
  name: string;
  description: string;
  products: DashboardProduct[];
}) {
  const { t } = useLanguage();
  return (
    <section id={id} className="cb-preview">
      <h3 className="cb-section-title">{title}</h3>
      {active && featured ? (
        <div className="cb-preview-card">
          {cover ? (
            <img src={cover} loading="lazy" decoding="async" alt="" className="cb-preview-cover" />
          ) : null}
          <div className="cb-preview-line">
            {mark}
            <div className="grow">
              <bdi className="sc-one-line sc-strong">{name}</bdi>
              <p className="sc-muted cb-two-lines">
                <bdi>{description}</bdi>
              </p>
            </div>
            {products.length ? (
              <span className="cb-preview-products">
                {products.slice(0, 4).map((product) => (
                  <span key={product.id} title={product.name}>
                    <Thumb src={product.image} size={36} alt={product.name} />
                  </span>
                ))}
              </span>
            ) : (
              <span className="sc-muted">{t("No products yet")}</span>
            )}
          </div>
        </div>
      ) : (
        <div className="sc-notice" data-tone="neutral">
          <EyeOff aria-hidden="true" />
          <span className="grow">
            {hiddenText}{" "}
            {active
              ? featureText
              : t("Hidden storefront status takes precedence even if Featured is enabled.")}
          </span>
        </div>
      )}
    </section>
  );
}
