import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { DealPriceEditor } from "@/dashboard/components/DealPriceEditor";
import EditorHead from "@/dashboard/components/homepage/EditorHead";
import { Card, DateField, SelectField, SwitchRow } from "@/dashboard/components/homepage/fields";
import { DealsIcon, isSectionOn, productCount } from "@/dashboard/components/homepage/sectionText";
import Dialog from "@/dashboard/components/page/Dialog";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import type { HomepageSection } from "@/dashboard/data/homepageSections";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney } from "@/dashboard/lib/format";
import { localizeMessage } from "@/dashboard/lib/toast";
import {
  addDealProduct,
  dealProductStatus,
  matchesDealSearch,
  moveDealProduct,
} from "@/lib/dealsSelection";
import { readDealsConfig } from "@/lib/homeDeals";

const MAX_DEALS = 10;
const namesOf = (products: DashboardProduct[], read: (product: DashboardProduct) => string) =>
  [...new Set(products.map(read).filter(Boolean))].sort((a, b) => a.localeCompare(b));
const TONE: Record<ReturnType<typeof dealProductStatus>, PillTone> = {
  discounted: "good",
  "needs-discount": "warn",
  unavailable: "neutral",
  missing: "bad",
};

/** Now, and what it cost before when that is more. */
function DealPrice({ product }: { product: DashboardProduct }) {
  return (
    <span className="hp-deal-price" dir="ltr">
      <b>{formatMoney(product.price)}</b>
      {product.compareAt !== null && product.compareAt > product.price ? (
        <s>{formatMoney(product.compareAt)}</s>
      ) : null}
    </span>
  );
}

export function DealsManager({
  section,
  products,
  productsReady,
  loading,
  error,
  retry,
  update,
  save,
  saving,
  dirty,
  back,
}: {
  section: HomepageSection;
  products: DashboardProduct[];
  productsReady: boolean;
  loading: boolean;
  error: string;
  retry: () => void;
  update: (patch: Record<string, unknown>) => void;
  save: () => void;
  saving: boolean;
  dirty: boolean;
  back: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  const config = readDealsConfig(section.settings);
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [discountedOnly, setDiscountedOnly] = useState(false);
  const [limit, setLimit] = useState(25);
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const selected = config.ids;
  const brands = useMemo(() => namesOf(products, (product) => product.brand), [products]);
  const categories = useMemo(() => namesOf(products, (product) => product.category), [products]);
  const matches = useMemo(
    () =>
      products
        .filter((product) => includeInactive || product.status === "Active")
        .filter((product) => !brand || product.brand === brand)
        .filter((product) => !category || product.category === category)
        .filter((product) => !discountedOnly || dealProductStatus(product) === "discounted")
        .filter((product) => matchesDealSearch(product, query)),
    [products, query, discountedOnly, brand, category, includeInactive],
  );
  const discounted = useMemo(
    () => products.filter((product) => dealProductStatus(product) === "discounted"),
    [products],
  );
  const invalidDates = Boolean(
    config.startDate && config.endDate && config.startDate > config.endDate,
  );
  const today = new Date().toISOString().slice(0, 10);
  const scheduled =
    (!config.startDate || today >= config.startDate) &&
    (!config.endDate || today <= config.endDate);
  const selectedDiscounted = selected.filter(
    (id) => dealProductStatus(byId.get(id)) === "discounted",
  ).length;
  const selectedNeedsDiscount = selected.filter(
    (id) => dealProductStatus(byId.get(id)) === "needs-discount",
  ).length;

  const parentHidden = !isSectionOn(section) || section.status !== "published";
  const changeIds = (ids: string[]) => update({ dealsProductIds: ids, dealsSource: "manual" });
  const filtered = Boolean(query || brand || category || discountedOnly || includeInactive);
  const clearFilters = () => {
    setQuery("");
    setBrand("");
    setCategory("");
    setDiscountedOnly(false);
    setIncludeInactive(false);
    setLimit(25);
  };
  const openPicker = () => {
    clearFilters();
    setPicking(true);
  };

  function statusText(product?: DashboardProduct) {
    const status = dealProductStatus(product);
    if (status === "discounted") return label("Discounted", "مخفّض");
    if (status === "needs-discount") return label("Needs discount", "بدو خصم");
    if (status === "unavailable") return label("Unavailable", "غير متاح");
    return label("Not in catalog", "مش بالكتالوج");
  }

  // One sentence: do customers see the deals now, and if not, why.
  const [visible, why, problem] = !config.enabled
    ? [false, label("Hidden: the deals section is switched off.", "مخفية: قسم العروض مطفي.")]
    : parentHidden
      ? [
          false,
          label(
            "Hidden: the parent homepage section is not published or enabled.",
            "مخفية: قسم «الأكثر مبيعاً» اللي بيحملها مخفي أو مسودة. شغّلو من أقسام الصفحة.",
          ),
          true,
        ]
      : !scheduled
        ? [false, label("Hidden: outside the scheduled dates.", "مخفية: برّا التواريخ اللي حددتها.")]
        : config.manual && productsReady && selectedDiscounted === 0
          ? [
              false,
              label(
                "Hidden: no selected product has a catalog discount. Set a discount (%) and save your selection.",
                "مخفية: ما في ولا منتج مختار عليه خصم. حدّد الخصم واحفظ اختيارك.",
              ),
              true,
            ]
          : [
              true,
              label(
                "Enabled. Only eligible discounted products appear on the storefront.",
                "شغّالة. بالمتجر بيبيّنوا بس المنتجات المخفّضة والمتوفرة.",
              ),
            ];

  const saveButton = (extra = "") => (
    <button
      type="button"
      className={`sc-btn is-primary ${extra}`}
      onClick={save}
      disabled={!dirty || invalidDates || saving}
      aria-busy={saving}
    >
      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {saving ? label("Saving…", "عم نحفظ…") : label("Save changes", "حفظ التعديلات")}
    </button>
  );

  const catalogError = error ? (
    <div role="alert" className="sc-notice" data-tone="bad">
      <span className="grow">
        {label("Could not load products.", "ما قدرنا نحمّل المنتجات.")} {localizeMessage(error)}
      </span>
      <button type="button" className="sc-link" disabled={loading} onClick={retry}>
        {label("Retry", "حاول مرة تانية")}
      </button>
    </div>
  ) : !productsReady ? (
    <p role="status" className="sc-muted sc-inline">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      {label("Loading catalog…", "عم نحمّل الكتالوج…")}
    </p>
  ) : null;

  return (
    <fieldset disabled={saving} aria-busy={saving} className="sc-page hp-page hp-detail">
      <EditorHead
        title={label("Today's deals", "عروض اليوم")}
        icon={<DealsIcon />}
        onBack={back}
        pills={
          <>
            <Pill tone={visible ? "good" : problem ? "warn" : "neutral"}>
              {visible ? label("Shown", "ظاهرة") : label("Hidden", "مخفية")}
            </Pill>
            <span className="sc-muted" role="status">
              {dirty
                ? label("Unsaved changes", "في تعديلات ما انحفظت")
                : label("All changes saved", "كل شي محفوظ")}
            </span>
          </>
        }
      >
        <a href="/#deals" target="_blank" rel="noopener noreferrer" className="sc-btn is-ghost">
          <ExternalLink aria-hidden="true" />
          {label("View storefront", "افتح المتجر")}
        </a>
        {saveButton("hp-save")}
      </EditorHead>

      <div className="hp-editor">
        <div className="hp-editor-main">
          <section
            data-testid="deals-publish-readiness"
            aria-label={label("Storefront visibility", "حالة الظهور بالمتجر")}
            className="sc-notice hp-readiness"
            data-tone={visible ? "good" : problem ? undefined : "neutral"}
          >
            <span className="grow" role="status">
              {why}
              {config.manual && productsReady && selected.length ? (
                <small>
                  {selectedDiscounted}/{selected.length}{" "}
                  {label("with catalog discount", "عليهن خصم بالكتالوج")}
                  {selectedNeedsDiscount
                    ? ` · ${selectedNeedsDiscount} ${label("need a discount", "بدهن خصم")}`
                    : ""}
                </small>
              ) : null}
            </span>
          </section>

          <section className="sc-box hp-card">
            <div className="hp-card-head">
              <h2>
                {label("Products", "المنتجات")}{" "}
                {config.manual ? (
                  <span className="sc-muted">
                    {selected.length}/{MAX_DEALS}
                  </span>
                ) : null}
              </h2>
              <div
                className="sc-seg"
                role="group"
                aria-label={label("How products are chosen", "طريقة اختيار المنتجات")}
              >
                <button
                  type="button"
                  aria-pressed={!config.manual}
                  onClick={() => update({ dealsSource: "automatic" })}
                >
                  {label("Automatic", "تلقائي")}
                </button>
                <button
                  type="button"
                  aria-pressed={config.manual}
                  onClick={() => {
                    update({ dealsSource: "manual" });
                    if (!selected.length) openPicker();
                  }}
                >
                  {label("Manual", "يدوي")}
                </button>
              </div>
              <button type="button" className="sc-btn" onClick={openPicker}>
                <Plus aria-hidden="true" />
                {label("Add items", "إضافة منتجات")}
              </button>
            </div>
            <p className="hp-card-note sc-muted">
              {config.manual
                ? label(
                    "Customers see them in this order. Only discounted, in-stock products appear.",
                    "الزباين بيشوفوهن بهالترتيب. بيبيّنوا بس المخفّضين والمتوفرين.",
                  )
                : label(
                    `The store takes up to ${config.count} of the discounted products by itself. Adding an item switches to manual mode.`,
                    `المتجر بياخد لحالو لحد ${config.count} من المخفّضين. إذا ضفت منتج بتنتقل للوضع اليدوي.`,
                  )}
              {!config.manual && selected.length
                ? label(
                    ` Your own list of ${selected.length} is kept for manual mode.`,
                    ` قائمتك (${productCount(selected.length, true)}) محفوظة للوضع اليدوي.`,
                  )
                : ""}
            </p>
            {catalogError ? <div className="hp-card-body">{catalogError}</div> : null}
            {config.manual && !selected.length ? (
              <p className="hp-none">
                {label(
                  "No items selected. Press Add items to choose products.",
                  "ما اخترت منتجات بعد. اكبس «إضافة منتجات».",
                )}
              </p>
            ) : null}
            {config.manual && selected.length ? (
              <ol className="hp-products is-deals">
                {selected.map((id, index) => {
                  const product = byId.get(id);
                  const name = product?.name ?? label("Product", "منتج");
                  return (
                    <li key={id}>
                      <span className="hp-products-place">{index + 1}</span>
                      <Thumb src={product?.image} size={44} />
                      <div className="grow">
                        <bdi className="sc-one-line sc-strong">{name}</bdi>
                        {product ? <DealPrice product={product} /> : null}
                      </div>
                      {productsReady ? (
                        <Pill tone={TONE[dealProductStatus(product)]}>{statusText(product)}</Pill>
                      ) : null}
                      <div className="hp-products-tools">
                        {product?.status === "Active" ? (
                          <DealPriceEditor productId={id} productName={name} onSaved={retry} />
                        ) : null}
                        <button
                          type="button"
                          className="sc-btn is-icon is-ghost"
                          aria-label={`${label("Move up", "نقل لأعلى")}: ${name}`}
                          disabled={index === 0}
                          onClick={() => changeIds(moveDealProduct(selected, index, -1))}
                        >
                          <ArrowUp aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="sc-btn is-icon is-ghost"
                          aria-label={`${label("Move down", "نقل لأسفل")}: ${name}`}
                          disabled={index === selected.length - 1}
                          onClick={() => changeIds(moveDealProduct(selected, index, 1))}
                        >
                          <ArrowDown aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="sc-btn is-icon is-ghost"
                          aria-label={`${label("Remove item", "إزالة المنتج")}: ${name}`}
                          onClick={() => changeIds(selected.filter((value) => value !== id))}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : null}
            {!config.manual && productsReady ? (
              discounted.length ? (
                <ul
                  className="hp-products is-deals"
                  aria-label={label("Discounted products", "المنتجات المخفّضة")}
                >
                  {discounted.slice(0, limit).map((product) => (
                    <li key={product.id}>
                      <Thumb src={product.image} size={44} />
                      <div className="grow">
                        <bdi className="sc-one-line sc-strong">{product.name}</bdi>
                        <DealPrice product={product} />
                      </div>
                      <span className="sc-muted">
                        {product.stock > 0
                          ? label(`${product.stock} in stock`, `${product.stock} بالمخزون`)
                          : label("Out of stock", "خالص")}
                      </span>
                      <div className="hp-products-tools">
                        <DealPriceEditor
                          productId={product.id}
                          productName={product.name}
                          onSaved={retry}
                        />
                      </div>
                    </li>
                  ))}
                  {discounted.length > limit ? (
                    <li>
                      <button
                        type="button"
                        className="sc-btn"
                        onClick={() => setLimit((count) => count + 25)}
                      >
                        {label("Show more products", "عرض المزيد")}
                      </button>
                    </li>
                  ) : null}
                </ul>
              ) : (
                <p className="hp-none">
                  {label(
                    "No product has a discount now, so the section stays empty.",
                    "ما في ولا منتج عليه خصم هلق، فالقسم بيضل فاضي.",
                  )}
                </p>
              )
            ) : null}
            {productsReady ? (
              <div className="sc-foot is-inside">
                <span>
                  {label(
                    `${products.length} catalog products, ${discounted.length} discounted`,
                    `${products.length} منتج بالكتالوج، ${discounted.length} عليهن خصم`,
                  )}
                </span>
                <span className="sc-foot-end">
                  <button type="button" className="sc-link" disabled={loading} onClick={retry}>
                    <RefreshCw
                      aria-hidden="true"
                      className={loading ? "size-3.5 animate-spin" : "size-3.5"}
                    />
                    {label("Refresh catalog", "تحديث الكتالوج")}
                  </button>
                </span>
              </div>
            ) : null}
          </section>
        </div>

        <div className="hp-editor-aside">
          <Card title={label("Display settings", "إعدادات العرض")}>
            <div className="hp-switches">
              <SwitchRow
                title={label("Show deals on homepage", "العروض ظاهرة بالصفحة الرئيسية")}
                checked={config.enabled}
                onChange={(value) => update({ dealsEnabled: value })}
              />
              <SwitchRow
                title={label("Show countdown when scheduled", "عد تنازلي لما يكون في آخر يوم")}
                checked={config.countdown}
                onChange={(value) => update({ dealsCountdown: value })}
              />
            </div>
            <SelectField
              label={label("Layout", "طريقة العرض")}
              value={config.layout}
              options={[
                { value: "grid", label: label("Grid", "شبكة") },
                { value: "carousel", label: label("Carousel", "تمرير أفقي") },
              ]}
              onChange={(value) => update({ dealsLayout: value })}
            />
            {!config.manual ? (
              <SelectField
                label={label("Maximum automatic offers", "أكتر عدد للعروض التلقائية")}
                value={String(config.count)}
                options={Array.from({ length: MAX_DEALS }, (_, index) => ({
                  value: String(index + 1),
                  label: String(index + 1),
                }))}
                onChange={(value) => update({ dealsCount: Number(value) })}
              />
            ) : null}
          </Card>
          <Card
            title={label("Schedule (optional)", "الجدولة (اختياري)")}
            note={label(
              "Only controls homepage visibility, not product prices. Days are in UTC.",
              "بتتحكّم بظهور القسم بس، مش بالأسعار. الأيام بتوقيت UTC.",
            )}
          >
            <DateField
              label={label("Start date (UTC)", "تاريخ البداية (UTC)")}
              value={config.startDate}
              onChange={(value) => update({ dealsStartDate: value })}
            />
            <DateField
              label={label("Last visible day (UTC)", "آخر يوم للظهور (UTC)")}
              value={config.endDate}
              onChange={(value) => update({ dealsEndDate: value })}
              error={
                invalidDates
                  ? label(
                      "End date must be on or after start date.",
                      "تاريخ النهاية لازم ما يكون قبل البداية.",
                    )
                  : undefined
              }
            />
          </Card>
        </div>
      </div>

      {dirty || saving ? (
        <div className="hp-bar" role="region" aria-label={label("Save changes", "حفظ التعديلات")}>
          <button type="button" className="sc-btn" onClick={back}>
            {label("Back", "رجوع")}
          </button>
          {saveButton()}
        </div>
      ) : null}

      {picking ? (
        <Dialog
          wide
          title={label("Choose products", "اختيار المنتجات")}
          subtitle={label(
            "You can select any active product. Only in-stock products with a real discount will appear in the store.",
            "فيك تختار أي منتج نشط. بالمتجر بيبيّن بس المتوفر اللي عليه خصم حقيقي.",
          )}
          onClose={() => setPicking(false)}
          footer={
            <>
              <span className="sc-muted hp-foot-count" role="status">
                {selected.length >= MAX_DEALS
                  ? label("10-product limit reached.", "وصلت للحد الأقصى: 10 منتجات.")
                  : label(
                      `${selected.length} of ${MAX_DEALS} chosen`,
                      `مختار ${selected.length} من ${MAX_DEALS}`,
                    )}
              </span>
              <button
                type="button"
                className="sc-btn is-tall is-primary"
                onClick={() => setPicking(false)}
              >
                {label("Done", "تم")}
              </button>
            </>
          }
        >
          <div className="hp-stack">
            <div className="sc-search">
              <Search aria-hidden="true" />
              <input
                type="search"
                aria-label={label("Search catalog", "بحث بالكتالوج")}
                placeholder={label("Name, brand, SKU…", "اسم المنتج، العلامة، SKU…")}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setLimit(25);
                }}
              />
            </div>
            <div className="hp-picker-filters">
              <FilterSelect
                label={label("Brand", "العلامة التجارية")}
                value={brand}
                options={[
                  { value: "", label: label("All brands", "كل العلامات") },
                  ...brands.map((value) => ({ value, label: value })),
                ]}
                onChange={(value) => {
                  setBrand(value);
                  setLimit(25);
                }}
              />
              <FilterSelect
                label={label("Category", "التصنيف")}
                value={category}
                options={[
                  { value: "", label: label("All categories", "كل التصنيفات") },
                  ...categories.map((value) => ({ value, label: value })),
                ]}
                onChange={(value) => {
                  setCategory(value);
                  setLimit(25);
                }}
              />
              <label>
                <input
                  type="checkbox"
                  className="sc-check"
                  checked={discountedOnly}
                  onChange={(event) => {
                    setDiscountedOnly(event.target.checked);
                    setLimit(25);
                  }}
                />
                {label("Discounted products only", "المخفّضين بس")}
              </label>
              <label>
                <input
                  type="checkbox"
                  className="sc-check"
                  checked={includeInactive}
                  onChange={(event) => {
                    setIncludeInactive(event.target.checked);
                    setLimit(25);
                  }}
                />
                {label("Include inactive products", "مع غير النشطين")}
              </label>
            </div>
            <div className="hp-picker-count">
              <span role="status" className="sc-muted">
                {matches.length} {label("matching products", "نتيجة")}
              </span>
              {filtered ? (
                <button type="button" className="sc-link" onClick={clearFilters}>
                  {label("Reset filters", "مسح الفلاتر")}
                </button>
              ) : null}
            </div>
            {catalogError}
            {productsReady && !matches.length ? (
              <p className="hp-none">
                {label(
                  "No matching products. Change the search or filter.",
                  "ما في نتائج. غيّر البحث أو الفلتر.",
                )}
              </p>
            ) : null}
            {matches.length ? (
              <ul className="hp-products is-choices">
                {matches.slice(0, limit).map((product) => {
                  const added = selected.includes(product.id);
                  return (
                    <li key={product.id}>
                      <button
                        type="button"
                        disabled={
                          !added && (selected.length >= MAX_DEALS || product.status !== "Active")
                        }
                        aria-pressed={added}
                        onClick={() =>
                          changeIds(
                            added
                              ? selected.filter((id) => id !== product.id)
                              : addDealProduct(selected, product.id),
                          )
                        }
                      >
                        <Thumb src={product.image} />
                        <span className="grow">
                          <bdi className="sc-one-line sc-strong">{product.name}</bdi>
                          <span className="sc-sub-line">
                            <bdi dir="ltr">{formatMoney(product.price)}</bdi> ·{" "}
                            {statusText(product)} · {label("Stock", "المخزون")}: {product.stock}
                          </span>
                        </span>
                        <span className="sc-link" data-added={added || undefined}>
                          {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                          {added
                            ? label("Added", "مضاف")
                            : product.status !== "Active"
                              ? label("Inactive", "غير نشط")
                              : label("Add", "إضافة")}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {matches.length > limit ? (
              <button
                type="button"
                className="sc-btn hp-more"
                onClick={() => setLimit((count) => count + 25)}
              >
                {label("Show more products", "عرض المزيد")}
              </button>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </fieldset>
  );
}
