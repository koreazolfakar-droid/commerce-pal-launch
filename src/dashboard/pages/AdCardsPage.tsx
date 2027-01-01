import "@/dashboard/styles/store-content.css";
import { ChevronDown, ChevronUp, LayoutPanelTop, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";

import { AdCardHeading } from "@/components/AdCardHeading";
import AdCardForm from "@/dashboard/components/AdCardForm";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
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
  AD_CARD_PLACE,
  loadAdCardsWorkspace,
  reorderAdCards,
  setAdCardEnabled,
  type AdCardsWorkspace,
  type DashboardAdCard,
} from "@/dashboard/data/adCards";
import { SectionBannerVerificationRequiredError } from "@/dashboard/data/sectionBanners";
import { useLanguage } from "@/dashboard/i18n";
import { AD_CARD_PLACEMENTS, adCardStatus, adCardTitle, type AdCardStatus } from "@/lib/adCards";
import { moveSectionBanner } from "@/lib/sectionBanners";

const STATUS: Record<AdCardStatus, { en: string; ar: string; tone: PillTone }> = {
  live: { en: "Live", ar: "ظاهر بالموقع", tone: "good" },
  off: { en: "Off", ar: "مطفي", tone: "neutral" },
  scheduled: { en: "Scheduled", ar: "مجدول", tone: "info" },
  expired: { en: "Expired", ar: "منتهي", tone: "warn" },
  blocked: { en: "Not showing", ar: "ما عم يظهر", tone: "warn" },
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

  const drag = useRowDrag((source, target) => {
    const dragged = cards.find((entry) => entry.id === source);
    if (dragged)
      void move(
        dragged,
        cards.find((entry) => entry.id === target),
      );
  }, ordering);
  const ar = lang === "ar";
  // Down the page as customers meet them: by place, then by the order of this list.
  const live = cards
    .filter(
      (card, index) =>
        Boolean(card.imageUrl && adCardTitle(card, lang)) && adCardStatus(states, index) === "live",
    )
    .sort(
      (a, b) => AD_CARD_PLACEMENTS.indexOf(a.placement) - AD_CARD_PLACEMENTS.indexOf(b.placement),
    );

  const newButton = (
    <button
      type="button"
      className="sc-btn is-primary"
      disabled={!loaded}
      onClick={() => setEditing({ card: null })}
    >
      <Plus aria-hidden="true" />
      {t("New card")}
    </button>
  );

  return (
    <div
      className="sc-page st-page has-late-actions"
      aria-busy={loading}
      data-ad-cards-ready={loaded && !loading ? "" : undefined}
    >
      <PageHeader
        eyebrow="Store content / CMS"
        title="Ad cards"
        description="A picture and three products of one brand or collection on the home page."
        count={loaded ? cards.length : null}
      >
        {newButton}
      </PageHeader>

      {loadError ? (
        <StoreLoadError
          title={ar ? "ما قدرنا نحمّل الكروت." : "Ad cards could not be loaded."}
          error={loadError}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      {!loaded && loading ? <RowsSkeleton label={t("Loading…")} rows={3} /> : null}

      {loaded && !cards.length ? (
        <div className="sc-box sc-empty">
          <LayoutPanelTop className="size-8" aria-hidden="true" />
          <p className="sc-strong">{t("No ad cards yet")}</p>
          <p>
            {t("Show one campaign under today’s deals: a logo, a phrase, a picture and products.")}
          </p>
          {newButton}
        </div>
      ) : null}

      {loaded && cards.length ? (
        <div className="sc-split has-side">
          <div className="st-stack">
            <ul className="st-rows has-tools">
              {cards.map((card, index) => {
                const name = nameOf(card);
                const title = adCardTitle(card, lang);
                const ready = Boolean(card.imageUrl && title);
                const status = adCardStatus(states, index);
                const problem = status === "blocked" ? problems[index] : "";
                return (
                  <li key={card.id} data-ad-card-row={card.id} {...drag.row(card.id)}>
                    {cards.length > 1 ? drag.grip(card.id) : null}
                    <RowPicture src={card.imageUrl} />
                    <div className="st-row-text">
                      <div className="st-row-name">
                        <bdi data-ad-card-title>{title || name}</bdi>
                        {title ? <bdi className="sc-muted">{name}</bdi> : null}
                      </div>
                      <div className="st-row-facts">
                        {ready ? (
                          <Pill tone={STATUS[status].tone}>{STATUS[status][lang]}</Pill>
                        ) : (
                          <span>{t("Add a picture and a phrase to turn it on")}</span>
                        )}
                        {problem ? <span>{t(problem)}</span> : null}
                        <span>{t(AD_CARD_PLACE[card.placement])}</span>
                      </div>
                    </div>
                    <div className="st-row-tools">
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
                            className="sc-btn is-icon is-ghost"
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
                        className="sc-link"
                      >
                        {t("Edit")}
                      </button>
                    </div>
                    <RowSwitch
                      label={`${t("Visible on the store")}: ${title || name}`}
                      checked={card.isEnabled}
                      busy={switching.includes(card.id)}
                      disabled={!ready && !card.isEnabled}
                      onChange={() => void toggle(card)}
                    />
                  </li>
                );
              })}
            </ul>
            <p role="status" className="st-order-note">
              {orderNote}
            </p>
            <p className="st-note">
              {t(
                "To move a card up or down the page, open it and change its place. The home page shows the first two live cards of this list. The next one shows when a card ends or is turned off.",
              )}
            </p>
          </div>
          <aside className="st-preview-panel st-live">
            <div className="st-preview-head">
              <h2>{ar ? "اللي ظاهر هلق بالرئيسية" : "On the home page now"}</h2>
            </div>
            <PhoneFrame>
              {live.length ? (
                live.map((card) => (
                  <section key={card.id} className="st-phone-part">
                    <p className="sc-muted">{t(AD_CARD_PLACE[card.placement])}</p>
                    <div className="ad-card st-ad-card">
                      <div className="ad-card-header">
                        <AdCardHeading
                          title={adCardTitle(card, lang)}
                          logoUrl={card.logoUrl || pageOf(card)?.logoUrl || ""}
                          linkType={card.linkType}
                          linkSlug={card.linkSlug}
                          linkName={pageOf(card)?.name ?? ""}
                        />
                      </div>
                      <img src={card.imageUrl} alt="" className="st-ad-picture" loading="lazy" />
                      <PhoneTiles />
                    </div>
                  </section>
                ))
              ) : (
                <p className="st-phone-empty">
                  {ar ? "ما في كرت ظاهر هلق." : "No card is visible right now."}
                </p>
              )}
            </PhoneFrame>
          </aside>
        </div>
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
