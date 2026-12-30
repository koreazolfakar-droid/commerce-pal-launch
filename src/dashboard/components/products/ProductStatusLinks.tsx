import { useEffect, useState } from "react";
import { loadDashboardProductStatusCounts, type DashboardProductStatusCounts } from "@/dashboard/data/catalog";

/** Real product counts per status; each one opens the product list filtered by it. */
export default function ProductStatusLinks({
  ar,
  revision,
  onCounts,
}: {
  ar: boolean;
  revision: number;
  /** The same numbers, for the "Resume drafts" row above. */
  onCounts?: (counts: DashboardProductStatusCounts | null) => void;
}) {
  const [counts, setCounts] = useState<DashboardProductStatusCounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadDashboardProductStatusCounts()
      .then((next) => {
        if (cancelled) return;
        setCounts(next);
        onCounts?.(next);
      })
      // The links still work without their numbers.
      .catch(() => {
        if (!cancelled) setCounts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [onCounts, revision]);

  const links = [
    { key: "all", href: "/dashboard/products", label: ar ? "الكل" : "All" },
    { key: "active", href: "/dashboard/products?status=Active", label: ar ? "منشور" : "Published" },
    { key: "draft", href: "/dashboard/products?status=Draft", label: ar ? "مسودات" : "Drafts" },
    { key: "archived", href: "/dashboard/products?status=Archived", label: ar ? "مؤرشف" : "Archived" },
  ] as const;

  return (
    <nav className="pf-status-links" aria-label={ar ? "المنتجات حسب الحالة" : "Products by status"}>
      <span>{ar ? "المنتجات:" : "Products:"}</span>
      {links.map((link) => (
        <a key={link.key} href={link.href}>
          {link.label}
          {counts ? <> <bdi dir="ltr">({counts[link.key]})</bdi></> : null}
        </a>
      ))}
    </nav>
  );
}
