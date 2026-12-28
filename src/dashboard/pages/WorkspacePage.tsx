import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import { AlertCircle, Link2Off, RefreshCw } from "lucide-react";
import "@/dashboard/styles/settings.css";
import { activityLabel, staffDetailLabel } from "@/dashboard/lib/activityLabels";
import { formatDateTime } from "@/dashboard/lib/format";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useLanguage } from "@/dashboard/i18n";
import { pageMeta } from "@/dashboard/config/navigation";
import {
  loadWorkspaceRows,
  type WorkspaceRow,
  type WorkspaceSource,
} from "@/dashboard/data/workspace";

export default function WorkspacePage({ path }: { path: string }) {
  const { lang, t } = useLanguage();
  const ar = lang === "ar";
  const [auditSource, setAuditSource] = useState<"catalog" | "cms">("catalog");
  const source: WorkspaceSource | null =
    path === "/dashboard/activity"
      ? auditSource
      : path === "/dashboard/users"
        ? "users"
        : path === "/dashboard/promotions"
          ? "promotions"
          : null;
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(source));
  const [error, setError] = useState("");
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setRows([]);
    setHasMore(false);
    loadWorkspaceRows(source, page)
      .then((result) => {
        if (!cancelled) {
          setRows(result.rows);
          setHasMore(result.hasMore);
        }
      })
      .catch(() => {
        if (!cancelled)
          setError(
            ar
              ? "تعذر تحميل البيانات. تحقق من الاتصال وصلاحيات حسابك ثم أعد المحاولة."
              : "Unable to load data. Check your connection and account permissions, then retry.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [source, page, reload, ar]);
  const titles: Record<string, string> = {
    "/dashboard/activity": "سجل النشاط",
    "/dashboard/users": "المستخدمون",
    "/dashboard/promotions": "العروض",
    "/dashboard/marketing": "الحملات",
    "/dashboard/coupons": "القسائم",
    "/dashboard/messages": "الرسائل",
    "/dashboard/reviews": "المراجعات",
  };
  const title = ar
    ? (titles[path] ?? "الصفحة غير موجودة")
    : (pageMeta[path]?.title ??
      {
        "/dashboard/marketing": "Campaigns",
        "/dashboard/coupons": "Coupons",
        "/dashboard/reviews": "Reviews",
      }[path] ??
      "Page not found");
  const sourceNote =
    source === "users"
      ? ar
        ? "عرض حسابات الفريق وصلاحياتها الحالية. معرّف المستخدم هو معرّفه الحقيقي؛ إدارة الدعوات غير متاحة هنا بعد."
        : "Read-only staff roles and MFA enrollment. User IDs are real account identifiers; invitations are not available here yet."
      : source === "promotions"
        ? ar
          ? "أسعار المقارنة المحفوظة للمتغيرات النشطة. افتح المنتج لتعديل العرض."
          : "Saved compare-at prices for active variants. Open a product to edit its offer."
        : ar
          ? "أحداث محفوظة فعلًا، حسب صلاحيات حسابك."
          : "Persisted events visible to your account.";
  const isActivity = source === "catalog" || source === "cms";
  const rowTitle = (row: WorkspaceRow) =>
    isActivity ? activityLabel(row.label, row.detail, lang) : row.label;
  const rowDetail = (row: WorkspaceRow) =>
    source === "users"
      ? staffDetailLabel(row.detail, lang)
      : ar
        ? row.detail
            .replace("Compare at", "السعر قبل الخصم")
            .replace("No active discount", "لا يوجد خصم فعّال")
        : row.detail;
  const listLabel =
    source === "users"
      ? ar
        ? "حسابات الفريق"
        : "Staff accounts"
      : source === "promotions"
        ? ar
          ? "العروض"
          : "Offers"
        : ar
          ? "الأحداث"
          : "Events";
  return (
    <section className="sc-set space-y-4">
      <div className="mb-5">
        <PageTitle
          eyebrow={pageMeta[path]?.eyebrow ?? "Workspace"}
          title={title}
          description={source ? pageMeta[path]?.description : undefined}
        />
      </div>
      {!source && !pageMeta[path] ? (
        <div className="sc-set-panel sc-set-empty">
          <strong>{ar ? "هذه الصفحة غير موجودة." : "This page does not exist."}</strong>
          <Link href="/dashboard" className="sc-set-btn mt-4">
            {ar ? "العودة إلى لوحة التحكم" : "Back to dashboard"}
          </Link>
        </div>
      ) : !source ? (
        <div className="sc-set-panel sc-set-empty">
          <Link2Off className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden="true" />
          <p>
            {ar
              ? "هذا القسم غير متصل بعد. يمكنك متابعة إدارة المتجر من قائمة التنقل."
              : "This section is not connected yet. Continue managing your store from the navigation menu."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {path === "/dashboard/marketing" && (
              <Link className="sc-set-btn is-primary" href="/dashboard/homepage/hero">
                {ar ? "إدارة بنرات الحملات المنشورة" : "Manage published campaign banners"}
              </Link>
            )}
            <Link className="sc-set-btn" href="/dashboard">
              {ar ? "العودة للوحة التحكم" : "Back to dashboard"}
            </Link>
          </div>
        </div>
      ) : (
        <div className="sc-list-panel">
          <div className="sc-list-toolbar">
            <p className="sc-set-toolbar-note">{sourceNote}</p>
            {path === "/dashboard/activity" && (
              <div className="sc-list-select is-plain">
                <select
                  aria-label={ar ? "مصدر السجل" : "Activity source"}
                  className="sc-list-control"
                  value={auditSource}
                  onChange={(e) => {
                    setAuditSource(e.target.value as "catalog" | "cms");
                    setPage(0);
                  }}
                >
                  <option value="catalog">{ar ? "الكتالوج" : "Catalog"}</option>
                  <option value="cms">{ar ? "محتوى الموقع" : "Site content"}</option>
                </select>
              </div>
            )}
            <button
              type="button"
              className="sc-set-btn"
              disabled={loading}
              onClick={() => setReload((n) => n + 1)}
            >
              <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden="true" />
              {ar ? "تحديث" : "Refresh"}
            </button>
          </div>
          <div className="border-t border-border">
            {loading ? (
              <div>
                <p role="status" className="sr-only">
                  {ar ? "جارٍ التحميل…" : "Loading…"}
                </p>
                <ul className="sc-set-rows" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <li key={row} className="sc-set-row">
                      <div className="sc-set-row-main">
                        <div className="sc-set-skeleton" style={{ width: `${45 - row * 4}%` }} />
                        <div className="sc-set-skeleton is-short" style={{ width: "25%" }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : error ? (
              <div className="sc-set-empty is-error" role="alert">
                <AlertCircle className="sc-set-error-icon" aria-hidden="true" />
                <strong>{ar ? "تعذّر التحميل" : "Couldn't load this list"}</strong>
                <p>{error}</p>
                <button
                  type="button"
                  className="sc-set-btn"
                  onClick={() => setReload((n) => n + 1)}
                >
                  <RefreshCw aria-hidden="true" />
                  {ar ? "إعادة المحاولة" : "Retry"}
                </button>
              </div>
            ) : rows.length ? (
              <ul className="sc-set-rows" aria-label={listLabel}>
                {rows.map((row) => (
                  <li key={row.id} className="sc-set-row">
                    <div className="sc-set-row-main">
                      <div className="sc-set-row-title">
                        {row.href ? (
                          <Link href={row.href}>{rowTitle(row) || "—"}</Link>
                        ) : source === "users" ? (
                          <bdi dir="ltr" className="tabular-nums">
                            {row.label}
                          </bdi>
                        ) : (
                          rowTitle(row) || (ar ? "حدث بدون اسم" : "Unnamed event")
                        )}
                      </div>
                      {row.detail && !isActivity ? (
                        <p className="sc-set-row-meta">{rowDetail(row)}</p>
                      ) : null}
                    </div>
                    <time className="sc-set-row-time" dateTime={row.date}>
                      {formatDateTime(row.date, lang)}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="sc-set-empty">
                <strong>{ar ? "لا توجد سجلات في هذه الصفحة." : "No records on this page."}</strong>
                <p>
                  {page > 0
                    ? ar
                      ? "ارجع إلى الصفحة السابقة."
                      : "Go back to the previous page."
                    : ar
                      ? "ستظهر السجلات هنا فور تسجيلها."
                      : "Records appear here as soon as they're saved."}
                </p>
              </div>
            )}
          </div>
          <div className="sc-set-footer">
            <span>
              {ar ? "صفحة" : "Page"} {page + 1}
            </span>
            <div className="sc-set-pager">
              <button
                type="button"
                className="sc-set-btn"
                disabled={loading || page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                {ar ? "السابق" : "Previous"}
              </button>
              <button
                type="button"
                className="sc-set-btn"
                disabled={loading || Boolean(error) || !hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                {ar ? "التالي" : "Next"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
