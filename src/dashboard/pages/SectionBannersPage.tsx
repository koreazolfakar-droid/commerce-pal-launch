import "@/dashboard/styles/storefront.css";
import { ChevronDown, ChevronUp, GripVertical, ImageOff, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "@/dashboard/lib/toast";

import { SectionBannerImage } from "@/components/SectionBanner";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import SectionBannerForm from "@/dashboard/components/SectionBannerForm";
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

const STATUS: Record<SectionBannerStatus, { en: string; ar: string; tone?: string }> = {
  live: { en: "Live", ar: "ظاهرة بالموقع", tone: "success" },
  off: { en: "Off", ar: "مطفية" },
  scheduled: { en: "Scheduled", ar: "مجدولة", tone: "info" },
  expired: { en: "Expired", ar: "منتهية", tone: "warning" },
  product_sold_out: { en: "Product sold out", ar: "نفد المنتج", tone: "warning" },
  product_unpublished: { en: "Product not published", ar: "المنتج غير منشور", tone: "warning" },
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
  const [dragId, setDragId] = useState("");
  const [dropId, setDropId] = useState("");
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

  const newButton = (
    <button
      type="button"
      className="dashboard-button dashboard-button-primary min-h-11"
      disabled={!loaded || !freeSections.length}
      onClick={() => setEditing({ banner: null })}
    >
      <Plus className="size-4" aria-hidden="true" />
      {t("New banner")}
    </button>
  );

  return (
    <div className="sc-sf" data-section-banners-ready={loaded && !loading ? "" : undefined}>
      <PageHeader
        eyebrow="Store content / CMS"
        title="Section banners"
        description={lang === "ar" ? "صورة فوق عروض اليوم أو ماركة أو فئة في الصفحة الرئيسية." : "A picture above today’s deals, a brand or a category on the home page."}
      >
        {newButton}
      </PageHeader>

      {loadError ? (
        <DashboardLoadError message={t(loadError)} onRetry={() => void load()} busy={loading} />
      ) : null}

      {!loaded && loading ? (
        <div role="status" className="sc-sf-panel">
          <span className="sr-only">{t("Loading…")}</span>
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="flex items-center gap-4 border-b border-border p-4 last:border-b-0"
            >
              <div className="h-10 w-[104px] animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
              <div className="h-4 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      ) : null}

      {loaded && !banners.length ? (
        <div className="sc-sf-panel sc-sf-empty">
          <div>
            <div className="sc-sf-empty-title">{t("No section banners yet")}</div>
            <p className="sc-sf-empty-text">
              {t(
                "Add a picture above today’s deals, a brand or a category.",
              )}
            </p>
            {newButton}
          </div>
        </div>
      ) : null}

      {loaded && banners.length ? (
        <>
          <div className="sc-list-panel">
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
            <ul className="m-0 list-none p-0">
              {visible.map((banner, index) => {
                const name = nameOf(banner);
                const status = STATUS[statusOf(banner)];
                const hasImage = Boolean(banner.imageUrl);
                return (
                  <li
                    key={banner.id}
                    data-section-banner={banner.id}
                    onDragOver={(event) => {
                      if (!dragId) return;
                      event.preventDefault();
                      setDropId(banner.id);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      const dragged = banners.find((entry) => entry.id === dragId);
                      setDragId("");
                      setDropId("");
                      if (dragged) move(dragged, banner);
                    }}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2.5 last:border-b-0 sm:flex-nowrap ${
                      dropId === banner.id && dragId !== banner.id
                        ? "bg-muted outline-2 -outline-offset-2 outline-ring"
                        : ""
                    } ${dragId === banner.id ? "opacity-50" : ""}`}
                  >
                    <span
                      draggable
                      aria-hidden="true"
                      title={t("Drag to reorder")}
                      onDragStart={(event) => {
                        const row = event.currentTarget.closest("li");
                        if (row) event.dataTransfer.setDragImage(row, 16, 16);
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", banner.id);
                        setDragId(banner.id);
                      }}
                      onDragEnd={() => {
                        setDragId("");
                        setDropId("");
                      }}
                      className="sc-sf-grip h-11 max-sm:!hidden"
                    >
                      <GripVertical className="size-4" />
                    </span>

                    <div className="w-[104px] shrink-0">
                      {hasImage ? (
                        <SectionBannerImage
                          device="mobile"
                          images={banner}
                          alt=""
                          className="h-10 rounded-lg"
                        />
                      ) : (
                        <div className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                          <ImageOff className="size-3.5" aria-hidden="true" />
                          {t("No image")}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span
                          data-section-name
                          className="break-words text-sm font-semibold text-foreground"
                        >
                          {name}
                        </span>
                        <span className="text-[13px] text-muted-foreground">
                          {TYPE[banner.sectionType].one[lang]}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                        {hasImage ? (
                          <span className="sc-sf-pill" data-tone={status.tone}>
                            {status[lang]}
                          </span>
                        ) : (
                          t("Add an image to turn it on")
                        )}
                        {hasImage && banner.isEnabled && !sectionOf(banner)?.onStore ? (
                          <span>{t("The section itself is not on the store")}</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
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
                            className="sc-sf-icon-button !size-11"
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
                        className="sc-sf-icon-button !size-11"
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={banner.isEnabled}
                        aria-label={`${t("Visible on the store")}: ${name}`}
                        aria-busy={switching.includes(banner.id)}
                        disabled={!hasImage && !banner.isEnabled}
                        onClick={() => void toggle(banner)}
                        className="grid size-11 place-items-center disabled:opacity-40"
                      >
                        <span
                          aria-hidden="true"
                          className="sc-sf-switch"
                          data-on={banner.isEnabled}
                        />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {!visible.length ? (
              <p className="m-0 p-6 text-center text-sm text-muted-foreground">
                {t("No banners of this kind yet.")}
              </p>
            ) : null}
          </div>
          <p role="status" className="mt-3 min-h-5 text-[13px] text-foreground">
            {orderNote}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {t(
              "Sections with a visible banner come first on the home page, in this order. The others keep their usual place.",
            )}
          </p>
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
