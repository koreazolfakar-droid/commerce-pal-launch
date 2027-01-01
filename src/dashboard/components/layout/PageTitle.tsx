import type { ReactNode } from "react";
import { useLanguage } from "@/dashboard/i18n";

type PageTitleProps = {
  eyebrow: string;
  title: string;
  description?: string;
  badge?: ReactNode;
  /** How many records the page lists, shown in grey beside the title. */
  count?: number | null;
};

/** One consistent, theme-aware page heading across dashboard workspaces. */
export function PageTitle({ eyebrow, title, description, badge, count }: PageTitleProps) {
  const { t, lang } = useLanguage();
  return (
    <div className="dashboard-page-heading min-w-0">
      <div className="dashboard-page-eyebrow mb-2 flex items-center gap-2">
        <span aria-hidden="true" className="dashboard-heading-marker" />
        <span>{t(eyebrow)}</span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="dashboard-page-title min-w-0 break-words text-foreground">
          <bdi>{t(title)}</bdi>
          {typeof count === "number" ? (
            <span className="dashboard-page-count" aria-hidden="true">
              {count.toLocaleString(lang === "ar" ? "ar-LB-u-nu-latn" : "en-US")}
            </span>
          ) : null}
        </h1>
        {badge}
      </div>
      {description ? <p className="dashboard-page-description mt-2">{t(description)}</p> : null}
    </div>
  );
}

/** Keep the actions in reading order when the heading and controls wrap. */
export function PageHeader({ children, ...heading }: PageTitleProps & { children: ReactNode }) {
  return (
    <header className="dashboard-page-header">
      <PageTitle {...heading} />
      <div className="dashboard-page-actions">{children}</div>
    </header>
  );
}
