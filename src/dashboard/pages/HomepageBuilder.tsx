import "@/dashboard/styles/homepage.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { DealsManager } from "@/dashboard/components/DealsManager";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { DashboardMediaPicker } from "@/dashboard/components/DashboardMediaPicker";
import AddSectionDialog from "@/dashboard/components/homepage/AddSectionDialog";
import DraftPreview from "@/dashboard/components/homepage/DraftPreview";
import EditorHead from "@/dashboard/components/homepage/EditorHead";
import {
  Card,
  DateField,
  NumberField,
  RichTextField,
  SelectField,
  SwitchRow,
  TextField,
} from "@/dashboard/components/homepage/fields";
import { SectionRow } from "@/dashboard/components/homepage/SectionRows";
import SourceField, {
  isSourceKind,
  useSourceOptions,
} from "@/dashboard/components/homepage/SourceField";
import StorePreview from "@/dashboard/components/homepage/StorePreview";
import {
  AdCardsIcon,
  CORE_HOMEPAGE_SECTION_KEYS,
  counted,
  DealsIcon,
  endsIn,
  isSectionLive,
  isSectionOn,
  productCount,
  chosenProductIds,
  productSourceOf,
  sourceValueOf,
  sectionIcon,
  sectionName,
  sectionTypeDescription,
  sectionTypeLabel,
  storeUses,
} from "@/dashboard/components/homepage/sectionText";
import MoreMenu, { type MoreMenuItem } from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import {
  listDashboardBrands,
  listDashboardProducts,
  type DashboardBrand,
  type DashboardProduct,
} from "@/dashboard/data/catalog";
import {
  deleteDashboardHomepageSection,
  loadDashboardHomepageWorkspace,
  saveDashboardHomepageSections,
} from "@/dashboard/data/homepage";
import { loadHomepageFacts, type HomepageFacts } from "@/dashboard/data/homepageFacts";
import {
  createSection,
  type HomepageSection,
  type SectionType,
} from "@/dashboard/data/homepageSections";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { formatShortTime } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { confirmDashboardDiscard } from "@/dashboard/lib/unsavedChanges";
import type { AdCardPlacement } from "@/lib/adCards";
import { dealsVisible, readDealsConfig } from "@/lib/homeDeals";

/** The rows that are not a section of their own, and the page parts they stand for. */
const DEALS = "deals";
const AD_CARDS = "ad-cards";
const DEALS_PAGE = "/dashboard/deals";
const HOME_PAGE = "/dashboard/homepage";

/** The core section that ad cards of each place come after. */
const AD_CARD_AFTER: Record<AdCardPlacement, string> = {
  after_hero: "hero",
  after_categories: "categories",
  after_brands: "brands",
  after_featured: "featured_products",
  after_deals: "featured_products",
  after_new_items: "featured_products",
  after_brand_sections: "featured_products",
};

/** Where each part is in the store's page. */
const STORE_MARKS: Record<string, string> = {
  hero: '[data-testid="home-hero"]',
  trust: '[data-testid="trust-benefits-rail"]',
  categories: '[data-testid="category-section"]',
  brands: '[data-testid="top-brands"]',
  featured_products: '[data-testid="best-sellers"]',
  [DEALS]: '[data-testid="deals-section"]',
  [AD_CARDS]: ".ad-card",
};

/** Off is one flag; on makes sure that neither of the two hides the section. */
const switchPatch = (on: boolean): Partial<HomepageSection> =>
  on ? { enabled: true, showOnStorefront: true } : { enabled: false };

const words = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

function TrustItems({
  section,
  update,
}: {
  section: HomepageSection;
  update: (patch: Partial<HomepageSection>) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const items =
    (section.settings.items as {
      icon: string;
      title: string;
      description: string;
    }[]) ?? [];
  const setItems = (next: typeof items) =>
    update({ settings: { ...section.settings, items: next } });
  const change = (index: number, patch: Partial<(typeof items)[number]>) =>
    setItems(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <>
      <ul className="hp-items">
        {items.map((item, index) => (
          <li key={index}>
            <div className="hp-items-fields is-trust">
              <input
                dir="ltr"
                aria-label={`${t("Icon")} ${index + 1}`}
                value={item.icon}
                onChange={(event) => change(index, { icon: event.target.value })}
                placeholder={t("Icon")}
              />
              <input
                dir="auto"
                aria-label={`${t("Title")} ${index + 1}`}
                value={item.title}
                onChange={(event) => change(index, { title: event.target.value })}
                placeholder={t("Title")}
              />
              <input
                dir="auto"
                aria-label={`${t("Description")} ${index + 1}`}
                value={item.description}
                onChange={(event) => change(index, { description: event.target.value })}
                placeholder={t("Description")}
              />
            </div>
            <button
              type="button"
              className="sc-btn is-icon is-ghost"
              aria-label={`${t("Remove")} ${index + 1}`}
              onClick={() => setItems(items.filter((_, i) => i !== index))}
            >
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="sc-btn hp-add-item"
        onClick={() =>
          setItems([
            ...items,
            ar
              ? { icon: "Zap", title: "ميزة جديدة", description: "اكتب شو بتعني للزبون." }
              : {
                  icon: "Zap",
                  title: "New benefit",
                  description: "Describe this customer benefit.",
                },
          ])
        }
      >
        <Plus aria-hidden="true" /> {t("Add item")}
      </button>
    </>
  );
}

function FaqItems({
  section,
  update,
}: {
  section: HomepageSection;
  update: (patch: Partial<HomepageSection>) => void;
}) {
  const { t, lang } = useLanguage();
  const items = (section.settings.items as { question: string; answer: string }[]) ?? [];
  const setItems = (next: typeof items) =>
    update({ settings: { ...section.settings, items: next } });
  const change = (index: number, patch: Partial<(typeof items)[number]>) =>
    setItems(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  return (
    <>
      <ul className="hp-items">
        {items.map((item, index) => (
          <li key={index}>
            <div className="hp-items-fields">
              <input
                dir="auto"
                aria-label={`${t("Question")} ${index + 1}`}
                value={item.question}
                onChange={(event) => change(index, { question: event.target.value })}
                placeholder={t("Question")}
              />
              <textarea
                dir="auto"
                rows={2}
                aria-label={`${t("Answer")} ${index + 1}`}
                value={item.answer}
                onChange={(event) => change(index, { answer: event.target.value })}
                placeholder={t("Answer")}
              />
            </div>
            <button
              type="button"
              className="sc-btn is-icon is-ghost"
              aria-label={`${t("Remove")} ${index + 1}`}
              onClick={() => setItems(items.filter((_, i) => i !== index))}
            >
              <X aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="sc-btn hp-add-item"
        onClick={() =>
          setItems([
            ...items,
            lang === "ar"
              ? { question: "سؤال جديد", answer: "اكتب جواب واضح." }
              : { question: "New question", answer: "Add a helpful answer." },
          ])
        }
      >
        <Plus aria-hidden="true" /> {t("Add FAQ")}
      </button>
    </>
  );
}

function ManualProductPicker({
  products,
  selectedIds,
  onChange,
}: {
  products: DashboardProduct[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [query, setQuery] = useState("");
  const ids = [...new Set(selectedIds)].slice(0, 10);
  const byId = new Map(products.map((product) => [product.id, product]));
  const normalizedQuery = query.trim().toLowerCase();
  const available =
    ids.length >= 10
      ? []
      : products
          .filter((product) => product.status === "Active" && !ids.includes(product.id))
          .filter((product) => {
            if (!normalizedQuery) return true;
            return [product.name, product.brand, product.category, product.sku]
              .join(" ")
              .toLowerCase()
              .includes(normalizedQuery);
          })
          .slice(0, 8);

  const reorder = (from: number, to: number) => {
    if (from < 0 || to < 0 || from >= ids.length || to >= ids.length || from === to) return;
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    onChange(next);
  };

  return (
    <div className="hp-picker">
      <div>
        <p className="sc-strong">
          {t("Manual order · the first product here is the first product customers see.")}
        </p>
        <p className="sc-muted">
          {t(
            "Drag to reorder on desktop, or use ↑ ↓ on mobile. You can add up to 10 active products.",
          )}
        </p>
      </div>

      {ids.length ? (
        <ol className="hp-products">
          {ids.map((id, index) => {
            const product = byId.get(id);
            const name = product?.name ?? (ar ? "منتج مش موجود بالكتالوج" : "Not in the catalog");
            return (
              <li
                key={id}
                draggable
                onDragStart={(event) => event.dataTransfer.setData("manual-product-id", id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const sourceId = event.dataTransfer.getData("manual-product-id");
                  reorder(ids.indexOf(sourceId), index);
                }}
              >
                <span className="hp-products-place">{index + 1}</span>
                <Thumb src={product?.image} />
                <div className="grow">
                  <bdi className="sc-one-line sc-strong">{name}</bdi>
                  <span className="sc-sub-line">
                    {[product?.brand, product?.category].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  aria-label={`${t("Move up")}: ${name}`}
                  disabled={index === 0}
                  onClick={() => reorder(index, index - 1)}
                >
                  <ArrowUp aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  aria-label={`${t("Move down")}: ${name}`}
                  disabled={index === ids.length - 1}
                  onClick={() => reorder(index, index + 1)}
                >
                  <ArrowDown aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  aria-label={`${t("Remove")}: ${name}`}
                  onClick={() => onChange(ids.filter((entry) => entry !== id))}
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="hp-none">{t("No products selected yet. Search below and tap Add.")}</p>
      )}

      {ids.length >= 10 ? (
        <p className="sc-notice" role="status">
          {t("Product limit reached. Remove one product before adding another.")}
        </p>
      ) : (
        <>
          <div className="sc-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              aria-label={t("Search product name, brand, category or SKU…")}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search product name, brand, category or SKU…")}
            />
          </div>
          <ul className="hp-products is-choices">
            {available.map((product) => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange([...ids, product.id]);
                    setQuery("");
                  }}
                >
                  <Thumb src={product.image} />
                  <span className="grow">
                    <bdi className="sc-one-line sc-strong">{product.name}</bdi>
                    <span className="sc-sub-line">
                      {[product.brand, product.category, product.sku].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="sc-link">
                    <Plus aria-hidden="true" />
                    {t("Add")}
                  </span>
                </button>
              </li>
            ))}
            {!available.length ? (
              <li className="hp-none">{ar ? "ما في منتج بهالاسم." : "No product matches."}</li>
            ) : null}
          </ul>
        </>
      )}
    </div>
  );
}

/** Names on and off a list; what was saved before and is not on the list stays. */
function NameChecks({
  names,
  chosen,
  onChange,
}: {
  names: { value: string; label: string }[];
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  const extra = chosen.filter((value) => !names.some((name) => name.value === value));
  return (
    <div className="hp-checks">
      {[...names, ...extra.map((value) => ({ value, label: value }))].map(({ value, label }) => (
        <label key={value}>
          <input
            type="checkbox"
            className="sc-check"
            checked={chosen.includes(value)}
            onChange={() =>
              onChange(
                chosen.includes(value)
                  ? chosen.filter((entry) => entry !== value)
                  : [...chosen, value],
              )
            }
          />
          <bdi>{label}</bdi>
        </label>
      ))}
    </div>
  );
}

function CategoryChoice({
  chosen,
  onChange,
}: {
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  const { t } = useLanguage();
  const { options } = useSourceOptions("category");
  if (!options)
    return (
      <TextField
        label={t("Categories (comma separated)")}
        value={chosen.join(", ")}
        onChange={(value) =>
          onChange(
            value
              .split(",")
              .map((entry) => entry.trim())
              .filter(Boolean),
          )
        }
      />
    );
  // The section keeps names, as it always did.
  return (
    <NameChecks
      names={options.map((option) => ({ value: option.names[1]!, label: option.label }))}
      chosen={chosen}
      onChange={onChange}
    />
  );
}

function Editor({
  section,
  update,
  moveTo,
  position,
  places,
  brands,
  products,
  productsReady,
  productsError,
  productsLoading,
  retryProducts,
  openBanners,
}: {
  brands: DashboardBrand[];
  products: DashboardProduct[];
  productsReady: boolean;
  productsError: string;
  productsLoading: boolean;
  retryProducts: () => void;
  section: HomepageSection;
  /** Where the section stands among the rows, and where it may go, counted from 1. */
  position: number;
  places: number[];
  update: (patch: Partial<HomepageSection>) => void;
  moveTo: (position: number) => void;
  openBanners: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const set = (key: keyof HomepageSection, value: unknown) => update({ [key]: value });
  const settings = section.settings;
  const setSetting = (key: string, value: unknown) =>
    update({ settings: { ...settings, [key]: value } });
  const text = (key: string, fallback = "") => String(settings[key] ?? fallback);
  const productSource = productSourceOf(section);
  const manualProductIds = chosenProductIds(section);
  /** A collection's address is not a list of products, nor the other way round. */
  const changeSource = (source: string) =>
    update({
      settings: {
        ...settings,
        source,
        sourceValue: source === "manual" ? manualProductIds.join(",") : "",
        // An emptied own choice leaves a count of 0, which would show one product.
        ...(source !== "manual" && !(Number(settings.count ?? 5) >= 1) ? { count: 5 } : {}),
        ...(source === "manual" ? { manualProductIds } : {}),
        ...(typeof settings.collection === "string" ? { collection: "" } : {}),
      },
    });
  const core = CORE_HOMEPAGE_SECTION_KEYS.has(section.sectionId);
  const hasProducts = ["product-carousel", "featured-products"].includes(section.type);
  const idle = !storeUses(section, "settings");
  const layouts = [
    { value: "carousel", label: t("Horizontal carousel") },
    { value: "grid", label: t("Product grid") },
  ];
  const backwards = Boolean(
    section.startDate && section.endDate && section.startDate > section.endDate,
  );

  return (
    <div className="hp-editor">
      <div className="hp-editor-main">
        {section.sectionId === "hero" ? (
          <div className="sc-notice" data-tone="neutral">
            <span className="grow">
              {ar
                ? "الصور والكلام والأزرار بصفحة البنرات. هون بتقرّر إذا القسم ظاهر ووين مكانو."
                : "Pictures, words and buttons live on the banners page. Here you decide whether the section shows, and where."}
            </span>
            <button type="button" className="sc-link" onClick={openBanners}>
              {ar ? "البنرات الرئيسية" : "Hero banners"}
            </button>
          </div>
        ) : null}

        {hasProducts ? (
          <Card
            title={t("Products and order")}
            idle={idle}
            note={t(
              "Choose an automatic source or take full manual control of exactly what appears first.",
            )}
          >
            <div className="hp-pair">
              <SelectField
                label={t("Products source")}
                value={productSource}
                onChange={changeSource}
                options={[
                  { value: "best_sellers", label: t("Automatic · Best sellers") },
                  { value: "newest", label: t("Automatic · Newest products") },
                  { value: "manual", label: t("Manual · I choose and order products") },
                  { value: "collection", label: t("Collection") },
                  { value: "brand", label: t("Brand") },
                  { value: "category", label: t("Category") },
                ]}
                hint={
                  productSource === "best_sellers"
                    ? t("Uses products marked Best Seller and keeps their storefront sort order.")
                    : productSource === "newest"
                      ? t("Uses the newest active products automatically.")
                      : undefined
                }
              />
              {productSource === "collection" ? (
                <SourceField
                  kind="collection"
                  // The store reads "collection" first when a section has it.
                  value={
                    typeof settings.collection === "string"
                      ? settings.collection
                      : text("sourceValue")
                  }
                  onChange={(value) =>
                    update({
                      settings: {
                        ...settings,
                        sourceValue: value,
                        ...(typeof settings.collection === "string" ? { collection: value } : {}),
                      },
                    })
                  }
                />
              ) : productSource === "brand" || productSource === "category" ? (
                <SourceField
                  key={productSource}
                  kind={productSource}
                  value={text("sourceValue")}
                  onChange={(value) => setSetting("sourceValue", value)}
                />
              ) : null}
              {productSource !== "manual" ? (
                <NumberField
                  label={t("Number of products")}
                  value={Number(settings.count ?? 5) || 5}
                  min={1}
                  fallback={5}
                  hint={ar ? "المتجر بيعرض لحد 10." : "The store shows up to 10."}
                  onChange={(value) => setSetting("count", value)}
                />
              ) : null}
              <SelectField
                label={t("Display layout")}
                value={text("layout", "carousel")}
                options={layouts}
                onChange={(value) => setSetting("layout", value)}
                hint={
                  ar
                    ? "بيبيّن بالمعاينة بس؛ بالمتجر الزبون بيختار الشكل."
                    : "Kept with the section; in the store the customer picks the view."
                }
              />
            </div>
            {productSource === "manual" ? (
              productsReady ? (
                <ManualProductPicker
                  products={products}
                  selectedIds={manualProductIds}
                  onChange={(ids) =>
                    update({
                      settings: {
                        ...settings,
                        source: "manual",
                        manualProductIds: ids,
                        sourceValue: ids.join(","),
                        count: ids.length,
                      },
                    })
                  }
                />
              ) : productsError ? (
                <div role="alert" className="sc-notice" data-tone="bad">
                  <span className="grow">
                    {ar
                      ? "ما قدرنا نحمّل المنتجات."
                      : "Products could not be loaded for manual selection."}{" "}
                    {localizeMessage(productsError)}
                  </span>
                  <button
                    type="button"
                    className="sc-link"
                    disabled={productsLoading}
                    onClick={retryProducts}
                  >
                    {t("Retry")}
                  </button>
                </div>
              ) : (
                <p role="status" className="sc-muted sc-inline">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  {t("Loading products only when you need manual ordering…")}
                </p>
              )
            ) : null}
          </Card>
        ) : null}

        {["collection", "collection-grid"].includes(section.type) ? (
          <Card title={t("Collection source")} idle={idle}>
            <div className="hp-pair">
              <SourceField
                kind="collection"
                value={text("collection")}
                onChange={(value) => setSetting("collection", value)}
              />
              <NumberField
                label={t("Number of products")}
                value={Number(settings.count ?? 8) || 8}
                min={1}
                fallback={8}
                onChange={(value) => setSetting("count", value)}
              />
              <SelectField
                label={t("Layout")}
                value={text("layout", "carousel")}
                options={layouts}
                onChange={(value) => setSetting("layout", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "faq" ? (
          <Card title={t("FAQ items")} idle={idle}>
            <FaqItems section={section} update={update} />
          </Card>
        ) : null}

        <Card
          title={t("Content and CTAs")}
          idle={!storeUses(section, "text")}
          note={
            section.sectionId === "featured_products"
              ? ar
                ? "المتجر بيعرض العنوان والعنوان الفرعي بس."
                : "The store shows the title and the subtitle only."
              : section.sectionId === "categories" || section.sectionId === "brands"
                ? ar
                  ? "المتجر بيعرض العنوان بس."
                  : "The store shows the title only."
                : undefined
          }
        >
          <div className="hp-pair">
            <TextField
              label={t("Title")}
              value={section.title}
              onChange={(value) => set("title", value)}
            />
            <TextField
              label={t("Small label / eyebrow")}
              value={section.eyebrow}
              onChange={(value) => set("eyebrow", value)}
            />
            <TextField
              wide
              label={t("Subtitle")}
              value={section.subtitle}
              onChange={(value) => set("subtitle", value)}
            />
            <RichTextField
              label={t("Description / rich text")}
              value={section.description}
              onChange={(value) => set("description", value)}
            />
            <TextField
              label={t("Button text")}
              value={section.buttonText}
              onChange={(value) => set("buttonText", value)}
            />
            <TextField
              ltr
              label={t("Button link")}
              value={section.buttonLink}
              placeholder="/collections/…"
              onChange={(value) => set("buttonLink", value)}
            />
            <TextField
              label={t("Secondary button")}
              value={section.secondaryButtonText}
              onChange={(value) => set("secondaryButtonText", value)}
            />
            <TextField
              ltr
              label={t("Secondary link")}
              value={section.secondaryButtonLink}
              placeholder="/collections/…"
              onChange={(value) => set("secondaryButtonLink", value)}
            />
          </div>
        </Card>

        {["hero", "text", "image-text", "banner", "promo", "custom"].includes(section.type) ? (
          <Card
            title={t("Media")}
            idle={section.sectionId === "hero"}
            note={
              section.sectionId === "hero"
                ? undefined
                : ar
                  ? "المتجر بيستعمل صورة الكمبيوتر على كل الأجهزة."
                  : "The store uses the desktop picture on every device."
            }
          >
            <div className="hp-pair hp-media">
              <DashboardMediaPicker
                label="Desktop image"
                value={text("media")}
                onChange={(value) => setSetting("media", value)}
              />
              <DashboardMediaPicker
                label="Mobile image (optional)"
                value={text("mobileMedia")}
                onChange={(value) => setSetting("mobileMedia", value)}
              />
            </div>
            <div className="hp-pair">
              <NumberField
                label={t("Overlay opacity")}
                value={Number(settings.overlay ?? 0) || 0}
                min={0}
                fallback={0}
                onChange={(value) => setSetting("overlay", value)}
              />
              <SelectField
                label={t("Image position")}
                value={text("imagePosition", "right")}
                options={[
                  { value: "left", label: t("left") },
                  { value: "right", label: t("right") },
                ]}
                onChange={(value) => setSetting("imagePosition", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "brands" ? (
          <Card title={t("Brands selection")} idle={idle}>
            <NameChecks
              names={brands.map((brand) => ({ value: brand.name, label: brand.name }))}
              chosen={words(settings.brands)}
              onChange={(next) => setSetting("brands", next)}
            />
            <div className="hp-pair">
              <SelectField
                label={t("Layout")}
                value={text("layout", "grid")}
                options={layouts}
                onChange={(value) => setSetting("layout", value)}
              />
              <SelectField
                label={t("Logo size")}
                value={text("logoSize", "medium")}
                options={[
                  { value: "small", label: ar ? "صغير" : "Small" },
                  { value: "medium", label: ar ? "وسط" : "Medium" },
                  { value: "large", label: ar ? "كبير" : "Large" },
                ]}
                onChange={(value) => setSetting("logoSize", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "categories" ? (
          <Card title={t("Categories selection")} idle={idle}>
            <CategoryChoice
              chosen={words(settings.categories)}
              onChange={(next) => setSetting("categories", next)}
            />
            <div className="hp-pair">
              <NumberField
                label={t("Grid columns")}
                value={Number(settings.columns ?? 4) || 4}
                min={1}
                fallback={2}
                onChange={(value) => setSetting("columns", value)}
              />
              <SwitchRow
                title={t("Horizontal scroll on mobile")}
                checked={Boolean(settings.mobileScroll)}
                onChange={(value) => setSetting("mobileScroll", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "trust" ? (
          <Card title={t("Benefits")} idle={idle}>
            <TrustItems section={section} update={update} />
          </Card>
        ) : null}

        {section.type === "announcement" ? (
          <Card title={t("Announcement settings")} idle={idle}>
            <div className="hp-pair">
              <TextField
                ltr
                label={t("Icon name")}
                value={text("icon", "Zap")}
                onChange={(value) => setSetting("icon", value)}
              />
              <TextField
                ltr
                label={t("Link")}
                value={text("link", "#")}
                onChange={(value) => setSetting("link", value)}
              />
              <TextField
                ltr
                label={t("Background")}
                value={text("background", "navy")}
                onChange={(value) => setSetting("background", value)}
              />
              <TextField
                ltr
                label={t("Text color")}
                value={text("textColor", "light")}
                onChange={(value) => setSetting("textColor", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "countdown" ? (
          <Card title={t("Countdown settings")} idle={idle}>
            <div className="hp-pair">
              <TextField
                ltr
                type={
                  // A browser's date box shows no date with an offset: that one stays as text.
                  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?)?$/.test(text("targetDate"))
                    ? "datetime-local"
                    : "text"
                }
                label={t("Target date and time")}
                value={text("targetDate")}
                onChange={(value) => setSetting("targetDate", value)}
              />
              <TextField
                label={t("Timezone label")}
                value={text("timezone", "Local time")}
                onChange={(value) => setSetting("timezone", value)}
              />
            </div>
          </Card>
        ) : null}

        {section.type === "video" ? (
          <Card title={t("Video settings")} idle={idle}>
            <TextField
              ltr
              type="url"
              label={t("Safe video URL")}
              value={text("videoUrl")}
              onChange={(value) => setSetting("videoUrl", value)}
              placeholder={t("https://video.example.com/...")}
            />
          </Card>
        ) : null}
      </div>

      <div className="hp-editor-aside">
        <Card title={ar ? "الظهور بالمتجر" : "Visibility"}>
          <SelectField
            label={t("Status")}
            value={section.status}
            options={[
              { value: "published", label: t("Published") },
              { value: "draft", label: t("Draft") },
            ]}
            onChange={(value) => set("status", value)}
            hint={
              section.status === "draft"
                ? ar
                  ? "المسودة ما بتبيّن للزباين أبداً."
                  : "Customers never see a draft."
                : undefined
            }
          />
          <div className="hp-switches">
            <SwitchRow
              title={ar ? "ظاهر بالمتجر" : "Show on storefront"}
              description={ar ? "نفس المفتاح اللي بالقائمة" : "The same switch as in the list"}
              checked={isSectionOn(section)}
              onChange={(on) => update(switchPatch(on))}
            />
            {(
              [
                ["showOnDesktop", "Show on desktop", "على الكمبيوتر"],
                ["showOnTablet", "Show on tablet", "على التابلت"],
                ["showOnMobile", "Show on mobile", "على التليفون"],
              ] as const
            ).map(([key, english, arabic]) => (
              <SwitchRow
                key={key}
                title={ar ? arabic : english}
                checked={section[key]}
                onChange={(value) => set(key, value)}
              />
            ))}
          </div>
          <DateField
            label={t("Start date (optional)")}
            value={section.startDate}
            onChange={(value) => set("startDate", value)}
          />
          <DateField
            label={t("End date (optional)")}
            value={section.endDate}
            onChange={(value) => set("endDate", value)}
            hint={ar ? "اليوم كامل، بتوقيت UTC." : "Whole days, in UTC."}
            error={
              backwards
                ? ar
                  ? "تاريخ النهاية قبل البداية، فالقسم ما رح يبيّن."
                  : "The end is before the start, so the section will not show."
                : undefined
            }
          />
        </Card>

        <Card title={ar ? "المكان والاسم" : "Place and name"}>
          {section.sectionId === "trust" ? null : (
            <SelectField
              label={t("Display order")}
              value={String(position)}
              options={places.map((place) => ({ value: String(place), label: String(place) }))}
              onChange={(value) => moveTo(Number(value))}
            />
          )}
          <TextField
            label={t("Internal name")}
            value={section.name}
            hint={ar ? "بتشوفو أنت بس، هون باللوحة." : "Only seen here, in the dashboard."}
            onChange={(value) => set("name", value)}
          />
          <TextField
            ltr
            label={t("Section ID")}
            value={section.sectionId}
            readOnly={core}
            hint={
              core
                ? t("Core storefront key — locked for safety.")
                : ar
                  ? "أحرف إنكليزية صغيرة وأرقام و - أو _"
                  : "Small letters, numbers, - or _"
            }
            onChange={(value) => set("sectionId", value)}
          />
        </Card>

        <Card title={ar ? "الشكل" : "Look"} idle={core}>
          <SelectField
            label={t("Background style")}
            value={section.background}
            options={[
              { value: "surface", label: t("White surface") },
              { value: "mist", label: t("Soft gray") },
              { value: "navy", label: t("Dark navy") },
              { value: "purple", label: t("Purple campaign") },
            ]}
            onChange={(value) => set("background", value)}
          />
          <SelectField
            label={t("Text alignment")}
            value={section.alignment}
            options={[
              { value: "left", label: t("Left") },
              { value: "center", label: t("Center") },
              { value: "right", label: t("Right") },
            ]}
            onChange={(value) => set("alignment", value)}
          />
        </Card>
      </div>
    </div>
  );
}

function createHomepageUuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (token) => {
    const random = Math.floor(Math.random() * 16);
    const value = token === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function createHomepageSectionKey(type: string, suffix = Date.now()) {
  const base = type.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "section";
  return `${base}_${suffix}`.slice(0, 80);
}

/** The store draws the service promises right under the banners, wherever they are saved. */
function asInStore(sections: HomepageSection[]) {
  const trust = sections.find((section) => section.sectionId === "trust");
  const hero = sections.findIndex((section) => section.sectionId === "hero");
  if (!trust || hero < 0) return sections;
  const rest = sections.filter((section) => section !== trust);
  rest.splice(rest.findIndex((section) => section.sectionId === "hero") + 1, 0, trust);
  return rest;
}

export default function HomepageBuilderPage({
  initialDeals = false,
}: { initialDeals?: boolean } = {}) {
  const [, navigate] = useLocation();
  const search = useSearch();
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [brands, setBrands] = useState<DashboardBrand[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [productsReady, setProductsReady] = useState(false);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState("");
  const [facts, setFacts] = useState<HomepageFacts | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [sections, setSections] = useState<HomepageSection[]>([]);
  const featured = sections.find((section) => section.sectionId === "featured_products");
  const featuredSource = featured ? productSourceOf(featured) : "";
  const { options: sourceOptions } = useSourceOptions(
    isSourceKind(featuredSource) ? featuredSource : null,
  );
  const [selectedId, setSelectedId] = useState("");
  const [persistedIds, setPersistedIds] = useState<Set<string>>(new Set());
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const mutationLock = useRef(false);
  const [dirty, setDirty] = useState(false);
  useDashboardUnsavedChanges(dirty);
  const [showAdd, setShowAdd] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<HomepageSection | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  // What is open is in the address, so the browser's Back closes it.
  const editing = initialDeals ? DEALS : (new URLSearchParams(search).get("edit") ?? "");
  const dealsOpen = editing === DEALS;
  const edited = sections.find((section) => section.id === editing);
  const dealsSection = sections.find((section) => section.sectionId === "featured_products");
  const open = (id: string) => {
    setSelectedId(id);
    navigate(`${HOME_PAGE}?edit=${encodeURIComponent(id)}`);
  };
  const closeEditor = () => navigate(HOME_PAGE);

  // A new screen starts at its top; coming back lands on the row that was open.
  const lastEditing = useRef(editing);
  useEffect(() => {
    if (loading || lastEditing.current === editing) return;
    const from = lastEditing.current;
    lastEditing.current = editing;
    if (editing) {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>(".hp-page h1")?.focus({ preventScroll: true });
    } else {
      const row = document.getElementById(`hp-edit-${from}`)?.closest("li");
      row?.scrollIntoView({ block: "nearest" });
      row?.querySelector<HTMLElement>(".hp-row-main")?.focus({ preventScroll: true });
    }
  }, [editing, loading]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    Promise.all([loadDashboardHomepageWorkspace(), listDashboardBrands()])
      .then(([{ sections: liveSections, role, savedAt: lastSave }, liveBrands]) => {
        if (cancelled) return;
        setBrands(liveBrands);
        setSections(liveSections);
        setPersistedIds(new Set(liveSections.map((section) => section.id)));
        setSelectedId(liveSections[0]?.id ?? "");
        setCanDelete(role === "admin");
        setSavedAt(lastSave);
        setDirty(false);
      })
      .catch((cause) => {
        if (!cancelled) {
          setLoadError("Unable to load homepage. Check your connection and retry.");
          toast.error(cause instanceof Error ? cause.message : "Unable to load homepage sections.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    // Counts for the rows; the list works without them.
    loadHomepageFacts()
      .then((next) => {
        if (!cancelled) setFacts(next);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [reload]);

  const needsManualProducts =
    dealsOpen ||
    (Boolean(edited) &&
      ["product-carousel", "featured-products"].includes(edited!.type) &&
      productSourceOf(edited!) === "manual");

  useEffect(() => {
    if (!needsManualProducts || productsReady) return;

    let cancelled = false;
    setProductsLoading(true);
    setProductsError("");
    listDashboardProducts()
      .then((liveProducts) => {
        if (!cancelled) {
          setProducts(liveProducts);
          setProductsReady(true);
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          const message = cause instanceof Error ? cause.message : "Unable to load products.";
          setProductsError(message);
          toast.error(message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setProductsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [needsManualProducts, productsReady]);

  const retryProducts = async () => {
    if (productsLoading) return;
    setProductsLoading(true);
    setProductsError("");
    try {
      const liveProducts = await listDashboardProducts();
      setProducts(liveProducts);
      setProductsReady(true);
    } catch (cause) {
      setProductsError(cause instanceof Error ? cause.message : "Unable to load products.");
    } finally {
      setProductsLoading(false);
    }
  };

  const rows = useMemo(() => asInStore(sections), [sections]);

  const change = (id: string, patch: Partial<HomepageSection>) => {
    if (mutationLock.current) return;
    setDirty(true);
    setSections((current) =>
      current.map((section) => (section.id === id ? { ...section, ...patch } : section)),
    );
  };

  /** Puts a section at a place among the rows as they are on screen. */
  const place = useCallback((id: string, to: (rows: HomepageSection[]) => number) => {
    if (mutationLock.current) return;
    setSections((current) => {
      const list = asInStore(current).filter((item) => item.sectionId !== "trust");
      const from = list.findIndex((item) => item.id === id);
      const target = to(list);
      if (from < 0 || target < 0 || target >= list.length || from === target) return current;
      const [moved] = list.splice(from, 1);
      list.splice(target, 0, moved!);
      const trust = current.find((item) => item.sectionId === "trust");
      setDirty(true);
      return asInStore(trust ? [...list, trust] : list).map((item, position) => ({
        ...item,
        order: position + 1,
      }));
    });
  }, []);
  const move = (id: string, direction: "up" | "down") =>
    place(id, (list) => list.findIndex((item) => item.id === id) + (direction === "up" ? -1 : 1));
  const dropOn = (source: string, target: HomepageSection) =>
    place(source, (list) =>
      list.findIndex((item) =>
        target.sectionId === "trust" ? item.sectionId === "hero" : item.id === target.id,
      ),
    );
  /** `position` counts every row, the promises under the banners too. */
  const moveTo = (id: string, position: number) => {
    const other = rows[position - 1];
    if (other) dropOn(id, other);
  };

  const addSection = (type: SectionType) => {
    if (mutationLock.current) return;
    const base = createSection(type, sections.length + 1);
    const item: HomepageSection = {
      ...base,
      id: createHomepageUuid(),
      sectionId: createHomepageSectionKey(type),
      status: "draft",
    };
    setSections((current) => [...current, item]);
    setShowAdd(false);
    setDirty(true);
    open(item.id);
    toast.success(
      `${sectionTypeLabel(type, ar)} added as an unsaved draft. Save changes to persist it.`,
    );
  };

  const duplicate = (section: HomepageSection) => {
    if (mutationLock.current) return;
    const copy: HomepageSection = {
      ...section,
      id: createHomepageUuid(),
      name: `${section.name} copy`,
      sectionId: createHomepageSectionKey(
        section.sectionId
          .slice(0, 48)
          .replace(/[^a-z0-9]+/gi, "_")
          .toLowerCase() || section.type,
      ),
      order: sections.length + 1,
      status: "draft",
      settings: { ...section.settings },
    };
    setSections((current) => [...current, copy]);
    setSelectedId(copy.id);
    if (editing) open(copy.id);
    setDirty(true);
    toast.success("Section duplicated locally. Save changes to persist it.");
  };

  const removeFromState = (id: string, unsaved: boolean) => {
    const next = sections
      .filter((item) => item.id !== id)
      .map((item, index) => ({ ...item, order: index + 1 }));
    setSections(next);
    setSelectedId(next[0]?.id ?? "");
    if (unsaved) setDirty(true);
    if (editing === id) closeEditor();
  };

  const deleteSection = (id: string) => {
    if (mutationLock.current) return;
    if (sections.length <= 1) {
      toast.error("Keep at least one homepage section.");
      return;
    }

    const section = sections.find((item) => item.id === id);
    if (!section) return;

    if (CORE_HOMEPAGE_SECTION_KEYS.has(section.sectionId)) {
      toast.info("Core storefront sections cannot be deleted. Hide or set them to Draft instead.");
      return;
    }

    if (!persistedIds.has(id)) {
      removeFromState(id, true);
      toast.success("Unsaved section removed.");
      return;
    }

    if (!canDelete) {
      toast.error("Only admins can permanently delete published sections.");
      return;
    }
    setDeleteTarget(section);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || mutationLock.current) return;
    const { id } = deleteTarget;
    mutationLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardHomepageSection(id);
      setPersistedIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      // Deleted for good already; the places of the others are kept as they were.
      removeFromState(id, true);
      setDeleteTarget(null);
      setSavedCount((count) => count + 1);
      toast.success("Homepage section deleted.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Deleting homepage section failed.");
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };

  const persist = async (nextSections: HomepageSection[], message: string) => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      const saved = await saveDashboardHomepageSections(nextSections);
      setSections(saved);
      setPersistedIds(new Set(saved.map((section) => section.id)));
      setSelectedId((current) =>
        current === DEALS || current === AD_CARDS || saved.some((item) => item.id === current)
          ? current
          : (saved[0]?.id ?? ""),
      );
      setDirty(false);
      setSavedAt(new Date().toISOString());
      setSavedCount((count) => count + 1);
      setPublishOpen(false);
      toast.success(message);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Saving homepage sections failed.");
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };

  const saveChanges = () => persist(sections, "Homepage changes saved.");

  const updateDeals = (patch: Record<string, unknown>) => {
    if (!dealsSection || mutationLock.current) return;
    setDirty(true);
    setSections((current) =>
      current.map((section) =>
        section.id === dealsSection.id
          ? { ...section, settings: { ...section.settings, ...patch } }
          : section,
      ),
    );
  };

  const publishAll = async () => {
    if (mutationLock.current) return;
    const next = sections.map((section) => ({
      ...section,
      status: "published" as const,
    }));
    await persist(next, "Homepage sections published.");
  };

  if (loadError)
    return (
      <div className="sc-page hp-page">
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">
            {ar ? "ما قدرنا نحمّل الصفحة الرئيسية. تأكّد من الإنترنت وجرّب مرة تانية." : loadError}
          </span>
          <button
            type="button"
            className="sc-btn"
            onClick={() => {
              if (confirmDashboardDiscard()) setReload((n) => n + 1);
            }}
          >
            {t("Retry")}
          </button>
        </div>
      </div>
    );

  if (loading)
    return (
      <div className="sc-page hp-page">
        <div
          role="status"
          aria-busy="true"
          aria-label={t("Loading live homepage sections…")}
          className="hp-loading"
        >
          <i />
          {Array.from({ length: 6 }, (_, index) => (
            <i key={index} />
          ))}
        </div>
      </div>
    );

  const name = (section: HomepageSection) => sectionName(section, ar);
  const drafts = sections.filter((section) => section.status === "draft");
  const canPublish = drafts.length > 0;
  const saveState = saving
    ? t("Saving…")
    : dirty
      ? ar
        ? "في تعديلات ما انحفظت"
        : "Unsaved changes"
      : ar
        ? "كل شي محفوظ"
        : "All changes saved";
  const saveTone = dirty || saving ? "warn" : "good";

  const buttons = (
    <>
      <button
        type="button"
        className="sc-btn hp-publish"
        onClick={() => setPublishOpen(true)}
        disabled={!canPublish || saving}
        title={canPublish ? undefined : ar ? "ما في ولا قسم مسودة." : "There is no draft section."}
      >
        {t("Publish all")}
      </button>
      <button
        type="button"
        className="sc-btn is-primary hp-save"
        onClick={() => void saveChanges()}
        disabled={!dirty || saving}
        aria-busy={saving}
      >
        {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {saving ? t("Saving…") : t("Save changes")}
      </button>
    </>
  );

  const dialogs = (
    <>
      {showAdd ? <AddSectionDialog onAdd={addSection} onClose={() => setShowAdd(false)} /> : null}
      {previewOpen ? <DraftPreview sections={rows} onClose={() => setPreviewOpen(false)} /> : null}
      <DashboardConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget
            ? ar
              ? `حذف «${name(deleteTarget)}»؟`
              : `Delete “${name(deleteTarget)}”?`
            : ""
        }
        description={
          ar
            ? "بينحذف القسم نهائياً هلق، بلا ما تكبس حفظ. ما فيك ترجّعو."
            : "The section is deleted for good now, without Save changes. This cannot be undone."
        }
        confirmLabel={ar ? "احذف القسم" : "Delete section"}
        pendingLabel="Deleting..."
        pending={saving}
        destructive
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
      <DashboardConfirmDialog
        open={publishOpen}
        title={ar ? "نشر كل المسودات؟" : "Publish every draft?"}
        description={
          ar
            ? `هالأقسام بتصير منشورة: ${drafts.map(name).join("، ")}. وبتنحفظ معهن باقي تعديلاتك، وبيبيّنوا للزباين.`
            : `These sections become published: ${drafts.map(name).join(", ")}. Your other changes are saved with them, and customers see them.`
        }
        confirmLabel="Publish all"
        pendingLabel="Saving…"
        pending={saving}
        onClose={() => setPublishOpen(false)}
        onConfirm={() => void publishAll()}
      />
    </>
  );

  if (dealsOpen && dealsSection)
    return (
      <DealsManager
        section={dealsSection}
        products={products}
        productsReady={productsReady}
        loading={productsLoading}
        error={productsError}
        retry={() => void retryProducts()}
        update={updateDeals}
        save={() => void saveChanges()}
        saving={saving}
        dirty={dirty}
        back={() => (initialDeals ? navigate(HOME_PAGE) : closeEditor())}
      />
    );

  /** Everything rare that can be done with a section, in its row and in its editor. */
  const sectionMenu = (section: HomepageSection, inEditor = false): (MoreMenuItem | false)[] => {
    const movable = rows.filter((item) => item.sectionId !== "trust");
    const index = movable.findIndex((item) => item.id === section.id);
    const core = CORE_HOMEPAGE_SECTION_KEYS.has(section.sectionId);
    return [
      index >= 0 && {
        key: "up",
        label: t("Move up"),
        icon: ArrowUp,
        disabled: index === 0,
        onSelect: () => move(section.id, "up"),
      },
      index >= 0 && {
        key: "down",
        label: t("Move down"),
        icon: ArrowDown,
        disabled: index === movable.length - 1,
        onSelect: () => move(section.id, "down"),
      },
      section.sectionId === "hero" &&
        !inEditor && {
          key: "settings",
          label: t("Section settings"),
          icon: SlidersHorizontal,
          onSelect: () => open(section.id),
        },
      {
        key: "status",
        label:
          section.status === "draft"
            ? ar
              ? "حوّلو لمنشور"
              : "Mark as published"
            : ar
              ? "حوّلو لمسودة"
              : "Set as draft",
        icon: section.status === "draft" ? Check : EyeOff,
        onSelect: () =>
          change(section.id, { status: section.status === "draft" ? "published" : "draft" }),
      },
      {
        key: "duplicate",
        label: t("Duplicate"),
        icon: Copy,
        onSelect: () => duplicate(section),
      },
      !core && {
        key: "delete",
        label: t("Delete"),
        icon: Trash2,
        danger: true,
        onSelect: () => deleteSection(section.id),
      },
    ];
  };

  const today = new Date().toISOString().slice(0, 10);
  const schedulePill = (section: HomepageSection) =>
    section.status === "draft" ? (
      <Pill tone="neutral">{t("Draft")}</Pill>
    ) : isSectionOn(section) && !isSectionLive(section) ? (
      <Pill tone="warn">
        {section.endDate && today > section.endDate
          ? ar
            ? "خلص وقتو"
            : "Ended"
          : ar
            ? "مجدول"
            : "Scheduled"}
      </Pill>
    ) : undefined;

  if (edited) {
    const Icon = sectionIcon(edited.type);
    return (
      <fieldset disabled={saving} aria-busy={saving} className="sc-page hp-page hp-detail">
        <EditorHead
          title={name(edited)}
          icon={<Icon />}
          onBack={closeEditor}
          pills={
            <>
              {schedulePill(edited) ?? (
                <Pill tone={isSectionOn(edited) ? "good" : "neutral"}>
                  {isSectionOn(edited) ? (ar ? "ظاهر" : "Shown") : ar ? "مخفي" : "Hidden"}
                </Pill>
              )}
              <span className="sc-muted">{sectionTypeLabel(edited.type, ar)}</span>
              <span className="sc-muted" role="status">
                {saveState}
              </span>
            </>
          }
        >
          <button type="button" className="sc-btn is-ghost" onClick={() => setPreviewOpen(true)}>
            <Eye aria-hidden="true" />
            {ar ? "معاينة" : "Preview"}
          </button>
          <MoreMenu
            label={ar ? `خيارات ${name(edited)}` : `Options for ${name(edited)}`}
            items={sectionMenu(edited, true)}
          />
          <button
            type="button"
            className="sc-btn is-primary hp-save"
            onClick={() => void saveChanges()}
            disabled={!dirty || saving}
            aria-busy={saving}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving ? t("Saving…") : t("Save changes")}
          </button>
        </EditorHead>
        <Editor
          key={edited.id}
          section={edited}
          position={rows.findIndex((row) => row.id === edited.id) + 1}
          places={rows.flatMap((row, index) => (row.sectionId === "trust" ? [] : [index + 1]))}
          update={(patch) => change(edited.id, patch)}
          moveTo={(position) => moveTo(edited.id, position)}
          brands={brands}
          products={products}
          productsReady={productsReady}
          productsError={productsError}
          productsLoading={productsLoading}
          retryProducts={() => void retryProducts()}
          openBanners={() => navigate(`${HOME_PAGE}/hero`)}
        />
        {dirty || saving ? (
          <div className="hp-bar" role="region" aria-label={t("Save changes")}>
            <button type="button" className="sc-btn" onClick={closeEditor}>
              {ar ? "رجوع" : "Back"}
            </button>
            <button
              type="button"
              className="sc-btn is-primary"
              onClick={() => void saveChanges()}
              disabled={!dirty || saving}
            >
              {saving ? t("Saving…") : t("Save changes")}
            </button>
          </div>
        ) : null}
        {dialogs}
      </fieldset>
    );
  }

  /** What each row says under its name: only what is known. */
  const detail = (section: HomepageSection) => {
    const after = section.status === "draft" || !isSectionOn(section);
    const dates =
      section.startDate && today < section.startDate
        ? ar
          ? ` · من ${section.startDate}`
          : ` · from ${section.startDate}`
        : section.endDate
          ? ar
            ? ` · لغاية ${section.endDate}`
            : ` · until ${section.endDate}`
          : "";
    const kind = sectionTypeLabel(section.type, ar);
    const say = () => {
      switch (section.sectionId) {
        case "hero":
          return facts?.banners == null
            ? kind
            : facts.banners === 0
              ? ar
                ? "ما في بنر منشور"
                : "No published banner"
              : `${counted(facts.banners, ar, ["banner", "banners"], ["بنر واحد", "بنرين", "بنرات", "بنر"])}${
                  facts.banners > 1
                    ? ar
                      ? " · بيتبدّلوا كل 5 ثواني"
                      : " · change every 5 seconds"
                    : ""
                }`;
        case "categories":
          return facts?.categories?.length
            ? facts.categories
                .slice(0, 6)
                .map((category) => (ar && category.nameAr) || category.name)
                .join(ar ? "، " : ", ")
            : kind;
        case "brands": {
          const count = brands.filter((brand) => brand.active).length;
          return counted(
            count,
            ar,
            ["brand", "brands"],
            ["علامة وحدة", "علامتين", "علامات", "علامة"],
          );
        }
        case "trust":
          return ar ? "دايماً تحت البنرات" : "Always under the banners";
        case "featured_products": {
          const source = productSourceOf(section);
          const count = Math.min(10, Number(section.settings.count ?? 5) || 5);
          if (source === "best_sellers")
            return ar
              ? "تلقائي، من المنتجات المعلّمة «الأكثر مبيعاً»"
              : "Automatic, from products marked Best Seller";
          if (source === "newest")
            return ar ? `تلقائي، آخر ${productCount(count, true)}` : `Automatic, the last ${count}`;
          if (source === "manual")
            return ar
              ? `${productCount(chosenProductIds(section).length, true)} اخترتهن أنت`
              : `${productCount(chosenProductIds(section).length, false)} you chose`;
          const value = sourceValueOf(section);
          const found = sourceOptions?.find((option) =>
            option.names.some((entry) => entry.toLowerCase() === value.toLowerCase()),
          );
          return found?.label ?? (value || kind);
        }
        default:
          return section.title && section.title !== name(section)
            ? `${kind} · ${section.title}`
            : kind === name(section)
              ? sectionTypeDescription(section.type, ar)
              : kind;
      }
    };
    return `${say()}${after ? "" : dates}`;
  };

  const deals = readDealsConfig(dealsSection?.settings);
  const dealsParentOff = dealsSection ? !isSectionLive(dealsSection) : true;
  const dealsRow = dealsSection ? (
    <SectionRow
      key={DEALS}
      id={DEALS}
      nested
      name={ar ? "عروض اليوم" : "Today's deals"}
      icon={DealsIcon}
      detail={[
        deals.manual
          ? productCount(deals.ids.length, ar)
          : ar
            ? `تلقائي من المخفّضين، لحد ${deals.count}`
            : `Automatic from discounted products, up to ${deals.count}`,
        deals.startDate && today < deals.startDate
          ? ar
            ? `بتبلّش ${deals.startDate}`
            : `starts ${deals.startDate}`
          : deals.endDate
            ? today > deals.endDate
              ? ar
                ? "خلصت"
                : "ended"
              : endsIn(deals.endDate, ar)
            : "",
      ]
        .filter(Boolean)
        .join(" · ")}
      state={
        deals.enabled && dealsParentOff ? (
          <Pill tone="warn">{ar ? "القسم فوقها مخفي" : "Section above is off"}</Pill>
        ) : deals.enabled && !dealsVisible(deals, today) ? (
          <Pill tone="warn">
            {deals.endDate && today > deals.endDate
              ? ar
                ? "خلصت"
                : "Ended"
              : ar
                ? "مجدولة"
                : "Scheduled"}
          </Pill>
        ) : undefined
      }
      on={deals.enabled}
      off={!deals.enabled}
      selected={selectedId === DEALS}
      onToggle={() => updateDeals({ dealsEnabled: !deals.enabled })}
      onSelect={() => setSelectedId(DEALS)}
      onEdit={() => open(DEALS)}
    />
  ) : null;

  const adCards = facts?.adCards;
  const adCardsAfter = (adCards?.placement && AD_CARD_AFTER[adCards.placement]) || "";
  const adCardsRow = (
    <SectionRow
      key={AD_CARDS}
      id={AD_CARDS}
      name={ar ? "كروت الإعلانات" : "Ad cards"}
      icon={AdCardsIcon}
      detail={
        !adCards
          ? ar
            ? "كل كرت إلو مفتاحو"
            : "Each card has its own switch"
          : !adCards.total
            ? ar
              ? "ما في كروت بعد"
              : "No cards yet"
            : counted(adCards.total, ar, ["card", "cards"], ["كرت واحد", "2 كرت", "كروت", "كرت"])
      }
      state={
        adCards?.total ? (
          <span className="hp-row-word" data-quiet={!adCards.live || undefined}>
            {adCards.live
              ? ar
                ? `${adCards.live} ظاهر`
                : `${adCards.live} shown`
              : ar
                ? "مخفي"
                : "Hidden"}
          </span>
        ) : (
          <span />
        )
      }
      off={!adCards?.live}
      selected={selectedId === AD_CARDS}
      onSelect={() => setSelectedId(AD_CARDS)}
      onEdit={() => navigate(`${HOME_PAGE}/ad-cards`)}
    />
  );
  const adCardsHasHome = rows.some((section) => section.sectionId === adCardsAfter);

  const list = rows.flatMap((section): ReactNode[] => [
    <SectionRow
      key={section.id}
      id={section.id}
      name={name(section)}
      detail={detail(section)}
      icon={sectionIcon(section.type)}
      state={schedulePill(section)}
      on={isSectionOn(section)}
      off={!isSectionOn(section)}
      selected={selectedId === section.id}
      menu={sectionMenu(section)}
      dragId={section.sectionId === "trust" ? undefined : section.id}
      onDropOn={(source) => dropOn(source, section)}
      onToggle={() => change(section.id, switchPatch(!isSectionOn(section)))}
      onSelect={() => setSelectedId(section.id)}
      onEdit={() =>
        section.sectionId === "hero" ? navigate(`${HOME_PAGE}/hero`) : open(section.id)
      }
    />,
    ...(section === dealsSection ? [dealsRow] : []),
    ...(section.sectionId === adCardsAfter ? [adCardsRow] : []),
  ]);
  if (!adCardsHasHome) list.push(adCardsRow);

  const selectedSection = sections.find((section) => section.id === selectedId);
  const markKey = selectedSection?.sectionId ?? selectedId;
  const mark =
    STORE_MARKS[markKey] ??
    (selectedSection && /^[a-z0-9_-]+$/i.test(markKey) ? `[data-cms-section="${markKey}"]` : "");

  return (
    <fieldset disabled={saving} aria-busy={saving} className="sc-page hp-page">
      <header className="dashboard-page-header hp-head">
        <div className="dashboard-page-heading">
          <div>
            <span className="hp-eyebrow">{ar ? "واجهة المتجر" : "Storefront"}</span>
            <h1 className="dashboard-page-title" tabIndex={-1}>
              {ar ? "الصفحة الرئيسية" : "Homepage"}
            </h1>
          </div>
          <span role="status">
            <Pill tone={saveTone}>{saveState}</Pill>
          </span>
        </div>
        <div className="dashboard-page-actions">
          <button
            type="button"
            className="sc-btn is-ghost"
            onClick={() => setPreviewOpen(true)}
            disabled={!sections.length}
          >
            <Eye aria-hidden="true" />
            {ar ? "معاينة" : "Preview"}
          </button>
          {buttons}
        </div>
      </header>

      {sections.length ? (
        <div className="hp-state" data-tone={saveTone} role="status">
          <span>{saveState}</span>
          <button type="button" className="sc-link" onClick={() => setPreviewOpen(true)}>
            {ar ? "معاينة" : "Preview"}
          </button>
        </div>
      ) : null}

      {initialDeals ? (
        <p role="alert" className="sc-notice">
          {ar
            ? "العروض جزء من قسم «الأكثر مبيعاً»، وهالقسم مش موجود."
            : "Deals belong to the featured products section, and it is missing."}
        </p>
      ) : null}

      {!sections.length ? (
        <div className="sc-box sc-empty">
          <p className="sc-strong">{t("No homepage sections yet.")}</p>
          <p>
            {ar
              ? "بلّش بالبنرات الرئيسية، وبعدها ضيف التصنيفات والمنتجات."
              : "Start with the hero, then add categories and featured products."}
          </p>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="sc-btn is-tall is-primary"
          >
            <Plus aria-hidden="true" /> {t("Add first section")}
          </button>
        </div>
      ) : (
        <div className="hp-body">
          <section
            className="hp-list"
            aria-label={ar ? "أقسام الصفحة الرئيسية" : "Homepage sections"}
          >
            <div className="hp-list-head">
              <h2 title={ar ? "اسحب القسم لتغيّر مكانو" : "Drag a section to move it"}>
                {ar ? "أقسام الصفحة بالترتيب" : "Sections in order"}
              </h2>
              <button type="button" className="sc-btn" onClick={() => setShowAdd(true)}>
                <Plus aria-hidden="true" />
                {t("Add section")}
              </button>
            </div>
            <ol className="hp-rows">{list}</ol>
            <button type="button" className="sc-btn hp-add-phone" onClick={() => setShowAdd(true)}>
              <Plus aria-hidden="true" />
              {t("Add section")}
            </button>
            {canPublish && !dirty ? (
              <button
                type="button"
                className="sc-btn is-ghost hp-add-phone"
                onClick={() => setPublishOpen(true)}
              >
                {t("Publish all")} ({drafts.length})
              </button>
            ) : null}
            <p className="hp-foot">
              <Clock aria-hidden="true" />
              <span>
                {savedAt
                  ? `${ar ? "آخر حفظ" : "Last saved"}: ${formatShortTime(savedAt, lang)} · `
                  : ""}
                {ar
                  ? "الزباين بيشوفوا المنشور والظاهر بس"
                  : t("Only published, visible sections appear on the storefront.")}
              </span>
            </p>
          </section>
          <StorePreview
            dirty={dirty}
            savedCount={savedCount}
            mark={mark}
            markName={
              selectedSection
                ? name(selectedSection)
                : selectedId === DEALS
                  ? ar
                    ? "عروض اليوم"
                    : "Today's deals"
                  : ar
                    ? "كروت الإعلانات"
                    : "Ad cards"
            }
          />
        </div>
      )}

      {dirty || saving ? (
        <div className="hp-bar" role="region" aria-label={t("Save changes")}>
          {buttons}
        </div>
      ) : null}
      {dialogs}
    </fieldset>
  );
}
