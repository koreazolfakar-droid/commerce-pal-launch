import "@/dashboard/styles/storefront.css";
import { ChevronDown, ChevronUp, ImageOff, Pencil, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";

import AdCardForm from "@/dashboard/components/AdCardForm";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import {
  AD_CARD_PLACE,
  loadAdCardsWorkspace,
  reorderAdCards,
  setAdCardEnabled,
  type AdCardsWorkspace,
  type DashboardAdCard,
} from "@/dashboard/data/adCards";
import { SectionBannerVerificationRequiredError } from "@/dashboard/data/sectionBanners";
import { useLanguage } from "@/dashboard/i18n";
import { adCardStatus, adCardTitle, type AdCardStatus } from "@/lib/adCards";
import { moveSectionBanner } from "@/lib/sectionBanners";

const STATUS: Record<AdCardStatus, { en: string; ar: string; tone?: string }> = {
  live: { en: "Live", ar: "ظاهر بالموقع", tone: "success" },
  off: { en: "Off", ar: "مطفي" },
  scheduled: { en: "Scheduled", ar: "مجدول", tone: "info" },
  expired: { en: "Expired", ar: "منتهي", tone: "warning" },
  blocked: { en: "Not showing", ar: "ما عم يظهر", tone: "warning" },
  waiting: { en: "Waiting for a place", ar: "ناطر دوره", tone: "info" },
};

const EMPTY: AdCardsWorkspace = { cards: [], pages: [], products: [] };

export default function AdCardsPage() {
  const { t, lang } = useLanguage();
  const [workspace, setWorkspace] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState<{ card: DashboardAdCard | null } | null>(null);
  const [switching, setSwitching] = useState<string[]>([]);
  const [ordering, setOrdering] = useState(false);
  const [orderNote, setOrderNote] = useState("");
  const loadVersion = useRef(0);

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const next = await loadAdCardsWorkspace();
      if (version !== loadVersion.current) return;
      setWorkspace(next);
      setLoaded(true);
    } catch (cause) {
      if (version !== loadVersion.current) return;
      setLoadError(cause instanceof Error ? cause.message : "Loading ad cards failed");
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

  const { cards, pages, products } = workspace;
  const setCards = (update: (current: DashboardAdCard[]) => DashboardAdCard[]) =>
    setWorkspace((current) => ({ ...current, cards: update(current.cards) }));

  const pageOf = (card: DashboardAdCard) =>
    pages.find((page) => page.type === card.linkType && page.slug === card.linkSlug);
  const nameOf = (card: DashboardAdCard) => {
    const page = pageOf(card);
    return (lang === "ar" && page?.nameAr) || page?.name || card.linkSlug;
  };
  /** Why customers do not see a card that is on. */
  const problemOf = (card: DashboardAdCard) => {
    const page = pageOf(card);
    if (!page?.onStore) return "The page it opens is not on the store";
    const sellable = products.some(
      (product) =>
        product.state === "available" &&
        (card.productIds.includes(product.id) || page.productIds.has(product.id)),
    );
    return sellable ? "" : "No product in stock";
  };

  const problems = cards.map(problemOf);
  const states = cards.map((card, index) => ({ ...card, blocked: problems[index] !== "" }));

  const toggle = async (card: DashboardAdCard) => {
    if (switching.includes(card.id)) return;
    setSwitching((current) => [...current, card.id]);
    try {
      const saved = await setAdCardEnabled(card.id, !card.isEnabled);
      setCards((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
    } catch (cause) {
      reportError(cause);
    } finally {
      setSwitching((current) => current.filter((id) => id !== card.id));
    }
  };

  const move = async (card: DashboardAdCard, target: DashboardAdCard | undefined) => {
    if (!target || ordering) return;
    const ids = moveSectionBanner(
      cards.map((entry) => entry.id),
      card.id,
      target.id,
    );
    const byId = new Map(cards.map((entry) => [entry.id, entry]));
    setOrdering(true);
    setOrderNote("");
    setCards(() => ids.map((id) => byId.get(id)!));
    try {
      await reorderAdCards(ids);
      setOrderNote(
        t("{name} moved to position {position} of {total}")
          .replace("{position}", `${ids.indexOf(card.id) + 1}`)
          .replace("{total}", `${ids.length}`)
          .replace("{name}", () => nameOf(card)),
      );
    } catch (cause) {
      reportError(cause);
      await load();
    } finally {
      setOrdering(false);
    }
  };

  const newButton = (
    <button
      type="button"
      className="dashboard-button dashboard-button-primary min-h-11"
      disabled={!loaded}
      onClick={() => setEditing({ card: null })}
    >
      <Plus className="size-4" aria-hidden="true" />
      {t("New card")}
    </button>
  );

  return (
    <div className="sc-sf" data-ad-cards-ready={loaded && !loading ? "" : undefined}>
      <PageHeader
        eyebrow="Store content / CMS"
        title="Ad cards"
        description="A picture and three products of one brand or collection on the home page."
      >
        {newButton}
      </PageHeader>

      {loadError ? (
        <DashboardLoadError message={t(loadError)} onRetry={() => void load()} busy={loading} />
      ) : null}

      {!loaded && loading ? (
        <div role="status" className="sc-sf-panel">
          <span className="sr-only">{t("Loading…")}</span>
          {[0, 1].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="flex items-center gap-4 border-b border-border p-4 last:border-b-0"
            >
              <div className="h-12 w-24 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
              <div className="h-4 w-40 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      ) : null}

      {loaded && !cards.length ? (
        <div className="sc-sf-panel sc-sf-empty">
          <div>
            <div className="sc-sf-empty-title">{t("No ad cards yet")}</div>
            <p className="sc-sf-empty-text">
              {t(
                "Show one campaign under today’s deals: a logo, a phrase, a picture and products.",
              )}
            </p>
            {newButton}
          </div>
        </div>
      ) : null}

      {loaded && cards.length ? (
        <>
          <div className="sc-list-panel">
            <ul className="m-0 list-none p-0">
              {cards.map((card, index) => {
                const name = nameOf(card);
                const title = adCardTitle(card, lang);
                const ready = Boolean(card.imageUrl && title);
                const status = adCardStatus(states, index);
                const problem = status === "blocked" ? problems[index] : "";
                return (
                  <li
                    key={card.id}
                    data-ad-card-row={card.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2.5 last:border-b-0 sm:flex-nowrap"
                  >
                    {card.imageUrl ? (
                      <img
                        src={card.imageUrl}
                        alt=""
                        loading="lazy"
                        className="h-12 w-24 shrink-0 rounded-lg bg-muted object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-24 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                        <ImageOff className="size-3.5" aria-hidden="true" />
                        {t("No image")}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <bdi
                          data-ad-card-title
                          className="break-words text-sm font-semibold text-foreground"
                        >
                          {title || name}
                        </bdi>
                        {title ? (
                          <bdi className="text-[13px] text-muted-foreground">{name}</bdi>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                        {ready ? (
                          <span className="sc-sf-pill" data-tone={STATUS[status].tone}>
                            {STATUS[status][lang]}
                          </span>
                        ) : (
                          <span>{t("Add a picture and a phrase to turn it on")}</span>
                        )}
                        {problem ? <span>{t(problem)}</span> : null}
                        <span>{t(AD_CARD_PLACE[card.placement])}</span>
                      </div>
                    </div>

                    <div className="flex w-full items-center justify-end gap-1 sm:w-auto">
                      {(cards.length > 1 ? (["up", "down"] as const) : []).map((direction) => {
                        const target = cards[index + (direction === "up" ? -1 : 1)];
                        const Icon = direction === "up" ? ChevronUp : ChevronDown;
                        return (
                          <button
                            key={direction}
                            type="button"
                            disabled={!target}
                            aria-disabled={ordering}
                            onClick={() => void move(card, target)}
                            aria-label={(direction === "up"
                              ? t("Move {name} up")
                              : t("Move {name} down")
                            ).replace("{name}", () => title || name)}
                            className="sc-sf-icon-button !size-11"
                          >
                            <Icon aria-hidden="true" />
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        // Opened during a switch, the form would hold the old state and undo it.
                        disabled={switching.includes(card.id)}
                        onClick={() => setEditing({ card })}
                        aria-label={`${t("Edit")} ${title || name}`}
                        className="sc-sf-icon-button !size-11"
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={card.isEnabled}
                        aria-label={`${t("Visible on the store")}: ${title || name}`}
                        aria-busy={switching.includes(card.id)}
                        disabled={!ready && !card.isEnabled}
                        onClick={() => void toggle(card)}
                        className="grid size-11 place-items-center disabled:opacity-40"
                      >
                        <span
                          aria-hidden="true"
                          className="sc-sf-switch"
                          data-on={card.isEnabled}
                        />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <p role="status" className="mt-3 min-h-5 text-[13px] text-foreground">
            {orderNote}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
            {t(
              "To move a card up or down the page, open it and change its place. The home page shows the first two live cards of this list. The next one shows when a card ends or is turned off.",
            )}
          </p>
        </>
      ) : null}

      {editing ? (
        <AdCardForm
          key={editing.card?.id ?? "new"}
          card={editing.card}
          pages={pages}
          products={products}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            setCards((current) =>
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
