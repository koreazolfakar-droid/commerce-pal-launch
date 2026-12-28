import { useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "@/dashboard/i18n";

type PageTitleProps = {
  eyebrow: string;
  title: string;
  description?: string;
  badge?: ReactNode;
};

/** One consistent, theme-aware page heading across dashboard workspaces. */
export function PageTitle({
  eyebrow,
  title,
  description,
  badge,
}: PageTitleProps) {
  const { t } = useLanguage();
  return (
    <div className="dashboard-page-heading min-w-0">
      <div className="dashboard-page-eyebrow mb-2 flex items-center gap-2">
        <span aria-hidden="true" className="dashboard-heading-marker" />
        <span>{t(eyebrow)}</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="dashboard-page-title min-w-0 break-words text-foreground">
          <bdi>{t(title)}</bdi>
        </h1>
        {badge}
      </div>
      {description ? (
        <p className="dashboard-page-description mt-2">{t(description)}</p>
      ) : null}
    </div>
  );
}

/** Wide screens move a section page's actions into the top bar, which only
 * offers a slot on section pages (never on a detail page). */
function useHeaderActionsSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const wide = window.matchMedia("(min-width: 1536px)");
    const update = () =>
      setSlot(wide.matches ? document.getElementById("dashboard-page-actions-slot") : null);
    update();
    wide.addEventListener("change", update);
    return () => wide.removeEventListener("change", update);
  }, []);
  return slot;
}

/** Keep the actions in reading order when the heading and controls wrap. */
export function PageHeader({ children, ...heading }: PageTitleProps & { children: ReactNode }) {
  const slot = useHeaderActionsSlot();
  const actions = <div className="dashboard-page-actions">{children}</div>;
  return (
    <header className="dashboard-page-header">
      <PageTitle {...heading} />
      {slot ? createPortal(actions, slot) : actions}
    </header>
  );
}
