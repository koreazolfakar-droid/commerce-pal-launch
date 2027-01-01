import MoreMenu, { type MoreMenuItem } from "@/dashboard/components/page/MoreMenu";
import { useLanguage } from "@/dashboard/i18n";
import { ArrowLeft } from "lucide-react";
import { useId, type ReactNode } from "react";

/**
 * One order or one invoice as a page: its number, state and the next step on
 * top, what it holds in the middle. On phones the page brings its own top bar
 * with the way back, and the buttons stay at the bottom within thumb reach.
 */
export default function RecordPage({
  title,
  word,
  onBack,
  backLabel,
  pills,
  meta,
  menuLabel,
  menu = [],
  actions,
  busy,
  children,
}: {
  title: ReactNode;
  /** Said before the title where there is room: "Order" #60336-23430. */
  word?: string;
  onBack: () => void;
  backLabel: string;
  pills?: ReactNode;
  meta?: ReactNode;
  menuLabel?: string;
  menu?: (MoreMenuItem | false | null | undefined)[];
  /** The page's own buttons, the next step last. */
  actions?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="sc-page sc-od" data-bar={actions ? "" : undefined} aria-busy={busy}>
      <header className="sc-od-header">
        <div className="sc-od-top">
          <button
            type="button"
            className="sc-od-back"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
          >
            <ArrowLeft className="dashboard-directional" aria-hidden="true" />
          </button>
          <h1 className="dashboard-page-title">
            {word ? <span className="sc-od-word">{word} </span> : null}
            {title}
          </h1>
          {pills ? <span className="sc-od-pills">{pills}</span> : null}
          {menu.some(Boolean) ? (
            <MoreMenu
              label={menuLabel ?? t("More Actions")}
              triggerClassName="sc-btn is-icon"
              items={menu}
            />
          ) : null}
        </div>
        {meta ? <div className="sc-od-meta">{meta}</div> : null}
        {actions ? <div className="sc-od-bar">{actions}</div> : null}
      </header>
      {children}
    </div>
  );
}

/** A titled part of the page: a card beside others, a plain block on phones. */
export function RecordCard({
  title,
  aside,
  flush = false,
  className = "",
  children,
}: {
  title: string;
  aside?: ReactNode;
  /** Rows that reach the card's edges bring their own padding. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={`sc-box sc-od-card ${className}`} aria-labelledby={id}>
      <div className="sc-od-card-head">
        <h2 id={id}>{title}</h2>
        {aside}
      </div>
      {flush ? children : <div className="sc-od-card-body">{children}</div>}
    </section>
  );
}

/** The page's outline while its record loads. */
export function RecordSkeleton({ label }: { label: string }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div className="sc-od-grid animate-pulse" aria-hidden="true">
        <div className="sc-od-col">
          <div className="sc-od-skel h-11" />
          <div className="sc-od-skel h-72" />
        </div>
        <div className="sc-od-col">
          <div className="sc-od-skel h-44" />
          <div className="sc-od-skel h-36" />
        </div>
      </div>
    </div>
  );
}
