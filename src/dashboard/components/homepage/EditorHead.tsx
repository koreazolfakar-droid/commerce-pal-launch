import { ArrowLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useLanguage } from "@/dashboard/i18n";

/** The top of an inner screen: where it belongs, its name and state, its buttons. */
export default function EditorHead({
  title,
  icon,
  pills,
  onBack,
  children,
}: {
  title: string;
  icon?: ReactNode;
  pills?: ReactNode;
  onBack: () => void;
  children: ReactNode;
}) {
  const { t, lang } = useLanguage();
  const home = lang === "ar" ? "الصفحة الرئيسية" : "Homepage";
  return (
    <>
      <div className="hp-crumbs">
        <nav aria-label={t("Breadcrumb")}>
          <button type="button" onClick={onBack}>
            {home}
          </button>
          <ChevronRight className="dashboard-directional" aria-hidden="true" />
          <span aria-current="page">{title}</span>
        </nav>
        <button type="button" className="sc-link" onClick={onBack}>
          <ArrowLeft className="dashboard-directional" aria-hidden="true" />
          {lang === "ar" ? "العودة للأقسام" : "Back to sections"}
        </button>
      </div>
      <header className="hp-detail-head">
        <div className="hp-detail-name">
          {icon ? (
            <span className="hp-row-icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <h1 tabIndex={-1}>
            <bdi>{title}</bdi>
          </h1>
          {pills}
        </div>
        <div className="hp-detail-actions">{children}</div>
      </header>
    </>
  );
}
