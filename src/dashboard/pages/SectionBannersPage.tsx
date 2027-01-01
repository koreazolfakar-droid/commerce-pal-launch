import "@/dashboard/styles/store-content.css";
import { ChevronDown, ChevronUp, GalleryHorizontalEnd, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "@/dashboard/lib/toast";

import { SectionBannerImage } from "@/components/SectionBanner";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import SectionBannerForm from "@/dashboard/components/SectionBannerForm";
import {
  PhoneFrame,
  PhoneTiles,
  RowPicture,
  RowsSkeleton,
  RowSwitch,
  StoreLoadError,
} from "@/dashboard/components/store-content/StoreParts";
import { useRowDrag } from "@/dashboard/components/store-content/useRowDrag";
import {
  SectionBannerVerificationRequiredError,
  loadSectionBannersWorkspace,
  reorderSectionBanners,
  setSectionBannerEnabled,
  type DashboardSectionBanner,
  type SectionBannersWorkspace,
} from "@/dashboard/data/sectionBanners";
import { useLanguage } from "@/dashboard/i18n";
import {
  moveSectionBanner,
  sectionBannerStatus,
  type SectionBannerStatus,
  type SectionBannerType,
} from "@/lib/sectionBanners";

const STATUS: Record<SectionBannerStatus, { en: string; ar: string; tone: PillTone }> = {
  live: { en: "Live", ar: "ظاهرة بالموقع", tone: "good" },
  off: { en: "Off", ar: "مطفية", tone: "neutral" },
  scheduled: { en: "Scheduled", ar: "مجدولة", tone: "info" },
  expired: { en: "Expired", ar: "منتهية", tone: "warn" },
  product_sold_out: { en: "Product sold out", ar: "نفد المنتج", tone: "warn" },
  product_unpublished: { en: "Product not published", ar: "المنتج غير منشور", tone: "warn" },
};

const TYPE = {
  deals: { one: { en: "Deals", ar: "العروض" }, many: { en: "Deals", ar: "العروض" } },
  brand: { one: { en: "Brand", ar: "ماركة" }, many: { en: "Brands", ar: "الماركات" } },
  category: { one: { en: "Category", ar: "فئة" }, many: { en: "Categories", ar: "الفئات" } },
};

const EMPTY: SectionBannersWorkspace = { banners: [], sections: [], products: [] };
const keyOf = (type: SectionBannerType, slug: string) => `${type}:${slug}`;

export default function SectionBannersPage() {
  const { t, lang } = useLanguage();
  const [workspace, setWorkspace] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState<"all" | SectionBannerType>("all");
  const [editing, setEditing] = useState<{ banner: DashboardSectionBanner | null } | null>(null);
  const [switching, setSwitching] = useState<string[]>([]);
  const [orderNote, setOrderNote] = useState("");
  const loadVersion = useRef(0);
  const orderToSave = useRef<{ ids: string[]; note: string } | null>(null);
  const savingOrder = useRef(false);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const next = await loadSectionBannersWorkspace();
      if (version !== loadVersion.current) return;
      setWorkspace(next);
      setLoaded(true);
    } catch (cause) {
      if (version !== loadVersion.current) return;
      setLoadError(cause instanceof Error ? cause.message : "Loading section banners failed");
      if (cause instanceof SectionBannerVerificationRequiredError)
        window.location.assign("/dashboard/login?mode=mfa");
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadVersion.current += 1;
    };
  }, [load]);

  const reportError = (cause: unknown) => {
    toast.error(t(cause instanceof Error ? cause.message : "Something went wrong."));
    if (cause instanceof SectionBannerVerificationRequiredError)
      window.location.assign("/dashboard/login?mode=mfa");
  };

  const { banners, sections, products } = workspace;
  const setBanners = (update: (current: DashboardSectionBanner[]) => DashboardSectionBanner[]) =>
    setWorkspace((current) => ({ ...current, banners: update(current.banners) }));

  const sectionOf = (banner: DashboardSectionBanner) =>
    sections.find((s) => s.type === banner.sectionType && s.slug === banner.sectionSlug);
  const nameOf = (banner: DashboardSectionBanner) => {
    const section = sectionOf(banner);
    return (lang === "ar" && section?.nameAr) || section?.name || banner.sectionSlug;
  };
  const statusOf = (banner: DashboardSectionBanner) =>
    sectionBannerStatus(
      banner,
      products.find((product) => product.id === banner.productId)?.state ?? "unpublished",
    );

  const usedSections = new Set(banners.map((b) => keyOf(b.sectionType, b.sectionSlug)));
  const freeSections = sections.filter((s) => !usedSections.has(keyOf(s.type, s.slug)));
  const visible = banners.filter((banner) => filter === "all" || banner.sectionType === filter);

  const toggle = async (banner: DashboardSectionBanner) => {
    if (switching.includes(banner.id)) return;
    setSwitching((current) => [...current, banner.id]);
    try {
      const saved = await setSectionBannerEnabled(banner.id, !banner.isEnabled);
      setBanners((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
    } catch (cause) {
      reportError(cause);
    } finally {
      setSwitching((current) => current.filter((id) => id !== banner.id));
    }
  };

  /** Quick moves in a row are saved one after the other, always as the full list. */
  const saveOrder = async (ids: string[], note: string) => {
    orderToSave.current = { ids, note };
    if (savingOrder.current) return;
    savingOrder.current = true;
    try {
      while (orderToSave.current) {
        const next = orderToSave.current;
        orderToSave.current = null;
        await reorderSectionBanners(next.ids);
        setOrderNote(next.note);
      }
    } catch (cause) {
      orderToSave.current = null;
      reportError(cause);
      await load();
    } finally {
      savingOrder.current = false;
    }
  };

  const move = (banner: DashboardSectionBanner, target: DashboardSectionBanner | undefined) => {
    if (!target || target.id === banner.id) return;
    const ids = moveSectionBanner(
      banners.map((entry) => entry.id),
      banner.id,
      target.id,
    );
    const byId = new Map(banners.map((entry) => [entry.id, entry]));
    const focused = document.activeElement?.id;
    setOrderNote("");
    flushSync(() => setBanners(() => ids.map((id) => byId.get(id)!)));
    // Moving a row in the page drops keyboard focus; the pressed button keeps it.
    if (focused?.startsWith("banner-")) {
      const button = document.getElementById(focused) as HTMLButtonElement | null;
      const other = focused.replace(/^banner-(up|down)/, (part) =>
        part.endsWith("up") ? "banner-down" : "banner-up",
      );
      (button?.disabled ? document.getElementById(other) : button)?.focus();
    }
    const position = `${ids.indexOf(banner.id) + 1}`;
    void saveOrder(
      ids,
      t("{name} moved to position {position} of {total}")
        .replace("{position}", position)
        .replace("{total}", `${ids.length}`)
        .replace("{name}", () => nameOf(banner)),
    );
  };

  const drag = useRowDrag((source, target) => {
    const dragged = banners.find((entry) => entry.id === source);
    if (dragged)
      move(
        dragged,
        banners.find((entry) => entry.id === target),
      );
  });
  const ar = lang === "ar";
  // The same rules as the store: a picture, its own state and a section that is on the store.
  const live = banners.filter(
    (banner) =>
      banner.imageUrl && statusOf(banner) === "live" && Boolean(sectionOf(banner)?.onStore),
  );

  const newButton = (
    <button
      type="button"
      className="sc-btn is-primary"
      disabled={!loaded || !freeSections.length}
      onClick={() => setEditing({ banner: null })}
    >
      <Plus aria-hidden="true" />
      {t("New banner")}
    </button>
  );

  return (
    <div
      className="sc-page st-page has-late-actions"
      aria-busy={loading}
      data-section-banners-ready={loaded && !loading ? "" : undefined}
    >
      <PageHeader
        eyebrow="Store content / CMS"
        title="Section banners"
        description={
          ar
            ? "صورة فوق عروض اليوم أو ماركة أو فئة في الصفحة الرئيسية."
            : "A picture above today’s deals, a brand or a category on the home page."
        }
        count={loaded ? banners.length : null}
      >
        {newButton}
      </PageHeader>

      {loadError ? (
        <StoreLoadError
          title={ar ? "ما قدرنا نحمّل اللوحات." : "Section banners could not be loaded."}
          error={loadError}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      {!loaded && loading ? <RowsSkeleton label={t("Loading…")} /> : null}

      {loaded && !banners.length ? (
        <div className="sc-box sc-empty">
          <GalleryHorizontalEnd className="size-8" aria-hidden="true" />
          <p className="sc-strong">{t("No section banners yet")}</p>
          <p>{t("Add a picture above today’s deals, a brand or a category.")}</p>
          {newButton}
        </div>
      ) : null}

      {loaded && banners.length ? (
        <>
          <div className="sc-tabs-row">
            <ListStatusTabs
              label="Filter section banners"
              value={filter}
              onChange={setFilter}
              tabs={(["all", "brand", "category", "deals"] as const).map((value) => ({
                value,
                label: value === "all" ? t("All") : TYPE[value].many[lang],
                count:
                  value === "all"
                    ? banners.length
                    : banners.filter((banner) => banner.sectionType === value).length,
              }))}
            />
          </div>
          <div className="sc-split has-side">
            <div className="st-stack">
              {visible.length ? (
                <ul className="st-rows has-tools">
                  {visible.map((banner, index) => {
                    const name = nameOf(banner);
                    const status = STATUS[statusOf(banner)];
                    const hasImage = Boolean(banner.imageUrl);
                    return (
                      <li key={banner.id} data-section-banner={banner.id} {...drag.row(banner.id)}>
                        {drag.grip(banner.id)}
                        <RowPicture src={banner.imageUrl}>
                          <SectionBannerImage
                            device="mobile"
                            images={banner}
                            alt=""
                            className="h-10 rounded-lg"
                          />
                        </RowPicture>
                        <div className="st-row-text">
                          <div className="st-row-name">
                            <bdi data-section-name>{name}</bdi>
                            <span className="sc-muted">{TYPE[banner.sectionType].one[lang]}</span>
                          </div>
                          <div className="st-row-facts">
                            {hasImage ? (
                              <Pill tone={status.tone}>{status[lang]}</Pill>
                            ) : (
                              t("Add an image to turn it on")
                            )}
                            {hasImage && banner.isEnabled && !sectionOf(banner)?.onStore ? (
                              <span>{t("The section itself is not on the store")}</span>
                            ) : null}
                          </div>
                        </div>
                        <div className="st-row-tools">
                          {(["up", "down"] as const).map((direction) => {
                            const target = visible[index + (direction === "up" ? -1 : 1)];
                            const Icon = direction === "up" ? ChevronUp : ChevronDown;
                            return (
                              <button
                                key={direction}
                                id={`banner-${direction}-${banner.id}`}
                                type="button"
                                disabled={!target}
                                onClick={() => move(banner, target)}
                                aria-label={(direction === "up"
                                  ? t("Move {name} up")
                                  : t("Move {name} down")
                                ).replace("{name}", () => name)}
                                className="sc-btn is-icon is-ghost"
                              >
                                <Icon aria-hidden="true" />
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            // Opened during a switch, the form would hold the old state and undo it.
                            disabled={switching.includes(banner.id)}
                            onClick={() => setEditing({ banner })}
                            aria-label={`${t("Edit")} ${name}`}
                            className="sc-link"
                          >
                            {t("Edit")}
                          </button>
                        </div>
                        <RowSwitch
                          label={`${t("Visible on the store")}: ${name}`}
                          checked={banner.isEnabled}
                          busy={switching.includes(banner.id)}
                          disabled={!hasImage && !banner.isEnabled}
                          onChange={() => void toggle(banner)}
                        />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="sc-box sc-empty">{t("No banners of this kind yet.")}</p>
              )}
              <p role="status" className="st-order-note">
                {orderNote}
              </p>
              <p className="st-note">
                {t(
                  "Sections with a visible banner come first on the home page, in this order. The others keep their usual place.",
                )}
              </p>
            </div>
            <aside className="st-preview-panel st-live">
              <div className="st-preview-head">
                <h2>{ar ? "اللي ظاهر هلق بالرئيسية" : "On the home page now"}</h2>
              </div>
              <PhoneFrame>
                {live.length ? (
                  live.map((banner) => (
                    <section key={banner.id} className="st-phone-part">
                      <SectionBannerImage
                        device="mobile"
                        images={banner}
                        alt=""
                        className="h-auto aspect-[380/96]"
                      />
                      <h3>
                        <bdi>{nameOf(banner)}</bdi>
                      </h3>
                      <PhoneTiles />
                    </section>
                  ))
                ) : (
                  <p className="st-phone-empty">
                    {ar ? "ما في لوحة ظاهرة هلق." : "No banner is visible right now."}
                  </p>
                )}
              </PhoneFrame>
            </aside>
          </div>
        </>
      ) : null}

      {editing ? (
        <SectionBannerForm
          key={editing.banner?.id ?? "new"}
          banner={editing.banner}
          sections={sections.filter(
            (section) =>
              freeSections.includes(section) ||
              (editing.banner && section === sectionOf(editing.banner)),
          )}
          products={products}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setBanners((current) =>
              current.some((entry) => entry.id === saved.id)
                ? current.map((entry) => (entry.id === saved.id ? saved : entry))
                : [...current, saved],
            );
          }}
        />
      ) : null}
    </div>
  );
}
