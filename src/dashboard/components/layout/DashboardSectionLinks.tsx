import { useEffect } from "react";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useCurrentRecordLabel } from "@/dashboard/lib/recordLabel";
import { unavailableDashboardRoutes } from "@/dashboard/config/capabilities";
import { Link, useLocation } from "wouter";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import { canSeeCareHref } from "@/dashboard/care/domain";
import {
  activeDashboardNavigationItem,
  dashboardNavigationSections,
  dashboardPageMeta,
  normalizeDashboardPath,
} from "@/dashboard/config/routes";

const workflows = [
  ["orders", "customers", "sales", "inventory"],
  ["products", "brands", "categories", "collections", "inventory"],
  ["inventory", "purchase-orders", "receiving", "suppliers", "procurement"],
  [
    "homepage",
    "homepage/hero",
    "homepage/section-banners",
    "homepage/ad-cards",
    "navigation",
    "media",
    "seo",
    "promotions",
    "marketing",
  ],
  ["settings", "security", "activity", "users"],
  ["care", "care/new", "care/setup", "care/settings"],
];
const navigation = dashboardNavigationSections.flatMap((section) => section.items);

/**
 * "crumb": the breadcrumb and back link, shown above detail pages only (a
 * section's own page names itself in its heading and in the sidebar).
 * "related": the quiet "Related sections" row, shown under a section's page.
 */
export default function DashboardSectionLinks({ part = "crumb" }: { part?: "crumb" | "related" }) {
  const [location] = useLocation();
  const { t } = useLanguage();
  const { role } = useDashboardIdentity();
  const { capabilities: careCapabilities } = useCareAccess();
  const recordLabel = useCurrentRecordLabel();
  const path = normalizeDashboardPath(location);
  const active = activeDashboardNavigationItem(path);
  // Adding a product is one step inside the products list, though the menu
  // also has its own entry for it.
  const current =
    active?.href === "/dashboard/products/new"
      ? (navigation.find((item) => item.href === "/dashboard/products") ?? active)
      : active;
  const section = current?.href.replace("/dashboard/", "").replace(/\/new$/, "");
  const related = section
    ? (workflows.find(
        (group) =>
          group.includes(section) && (section !== "inventory" || group.includes("purchase-orders")),
      ) ?? ["homepage", "settings"])
    : [];
  const links = related
    .map((slug) => navigation.find((item) => item.href === `/dashboard/${slug}`))
    .filter(
      (item) =>
        item &&
        !unavailableDashboardRoutes.has(item.href) &&
        item.href !== current?.href &&
        (item.href !== "/dashboard/users" || role === "admin") &&
        canSeeCareHref(item.href, careCapabilities),
    );
  const detail = Boolean(current && path !== current.href);
  const pageTitle = dashboardPageMeta[path]?.title;
  useEffect(() => {
    if (part === "crumb") document.title = `${t(current?.label ?? "Dashboard")} · Space Call`;
  }, [current?.label, part, t]);
  if (!current || current.href === "/dashboard") return null;
  if (part === "related") {
    if (detail) return null;
    return (
      <nav
        aria-label={t("Related sections")}
        className="dashboard-related-links"
        data-placement="footer"
      >
        <span>{t("Related sections")}</span>
        {links.map(
          (item) =>
            item && (
              <Link key={item.href} href={item.href}>
                {t(item.label)}
              </Link>
            ),
        )}
      </nav>
    );
  }
  if (!detail) return null;
  return (
    <div className="dashboard-section-links">
      <nav aria-label={t("Breadcrumb")} className="dashboard-breadcrumb">
        <Link href={dashboardListHref(current.href)}>{t(current.label)}</Link>
        <ChevronRight className="dashboard-directional size-3.5" aria-hidden="true" />
        <span aria-current="page" className="dashboard-breadcrumb-record">
          <bdi>{recordLabel || t(pageTitle ?? "Details")}</bdi>
        </span>
      </nav>
      <Link href={dashboardListHref(current.href)} className="dashboard-back-link">
        <ArrowLeft className="dashboard-directional size-3.5" />
        {t("Back to list")}
      </Link>
    </div>
  );
}
