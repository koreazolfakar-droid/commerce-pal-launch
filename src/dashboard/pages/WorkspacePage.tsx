import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import Pill from "@/dashboard/components/page/Pill";
import { SettingsError } from "@/dashboard/components/settings/SettingsParts";
import SettingsShell from "@/dashboard/components/settings/SettingsShell";
import { Link2Off, RefreshCw, UserRound } from "lucide-react";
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
    ar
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
  const refresh = (
    <button
      type="button"
      className="dashboard-button"
      disabled={loading}
      onClick={() => setReload((n) => n + 1)}
    >
      <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden="true" />
      <span>{t("Refresh")}</span>
    </button>
  );
  const list = (
    <>
      {isActivity || sourceNote ? (
        <div className="sc-set-tools">
          <p>{sourceNote}</p>
          {isActivity ? (
            <FilterSelect
              label={ar ? "مصدر السجل" : "Activity source"}
              value={auditSource}
              options={[
                { value: "catalog", label: ar ? "الكتالوج" : "Catalog" },
                { value: "cms", label: ar ? "محتوى الموقع" : "Site content" },
              ]}
              onChange={(value) => {
                setAuditSource(value as "catalog" | "cms");
                setPage(0);
              }}
            />
          ) : null}
        </div>
      ) : null}
      {loading ? (
        <div>
          <p role="status" className="sr-only">
            {ar ? "جارٍ التحميل…" : "Loading…"}
          </p>
          <ul className="sc-set-list" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <li key={row} className="sc-set-item">
                <div className="sc-set-item-main">
                  <span className="sc-set-skeleton" style={{ width: `${45 - row * 4}%` }} />
                  <span className="sc-set-skeleton is-thin" style={{ width: "25%" }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : error ? (
        <SettingsError
          title={ar ? "تعذّر التحميل" : "Couldn't load this list"}
          text={error}
          onRetry={() => setReload((n) => n + 1)}
        />
      ) : rows.length ? (
        <ul className="sc-set-list" aria-label={listLabel}>
          {rows.map((row) => (
            <li key={row.id} className="sc-set-item">
              {source === "users" ? <StaffRow row={row} /> : null}
              {source !== "users" ? (
                <div className="sc-set-item-main">
                  <strong>
                    {row.href ? (
                      <Link href={row.href}>{rowTitle(row) || "—"}</Link>
                    ) : (
                      rowTitle(row) || (ar ? "حدث بدون اسم" : "Unnamed event")
                    )}
                  </strong>
                  {row.detail && !isActivity ? <p>{rowDetail(row)}</p> : null}
                </div>
              ) : null}
              <time dateTime={row.date}>{formatDateTime(row.date, lang)}</time>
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
      <div className="sc-set-pager">
        <span>
          {ar ? "صفحة" : "Page"} {page + 1}
        </span>
        <button
          type="button"
          className="sc-btn"
          disabled={loading || page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          {ar ? "السابق" : "Previous"}
        </button>
        <button
          type="button"
          className="sc-btn"
          disabled={loading || Boolean(error) || !hasMore}
          onClick={() => setPage((p) => p + 1)}
        >
          {ar ? "التالي" : "Next"}
        </button>
      </div>
    </>
  );

  if (source === "users" || isActivity)
    return (
      <SettingsShell
        place={source === "users" ? "users" : "activity"}
        eyebrow={pageMeta[path]?.eyebrow ?? "Workspace"}
        title={title}
        actions={refresh}
        busy={loading}
      >
        <div className="sc-set-form is-list">{list}</div>
      </SettingsShell>
    );

  return (
    <section className="sc-page sc-set-plain">
      <header className="dashboard-page-header">
        <PageTitle
          eyebrow={pageMeta[path]?.eyebrow ?? "Workspace"}
          title={title}
          description={source ? pageMeta[path]?.description : undefined}
        />
        {source ? <div className="dashboard-page-actions">{refresh}</div> : null}
      </header>
      {source ? (
        list
      ) : (
        <div className="sc-set-empty">
          {pageMeta[path] ? (
            <>
              <Link2Off aria-hidden="true" />
              <p>
                {ar
                  ? "هذا القسم غير متصل بعد. يمكنك متابعة إدارة المتجر من قائمة التنقل."
                  : "This section is not connected yet. Continue managing your store from the navigation menu."}
              </p>
            </>
          ) : (
            <strong>{ar ? "هذه الصفحة غير موجودة." : "This page does not exist."}</strong>
          )}
          <div className="sc-set-empty-actions">
            {path === "/dashboard/marketing" && (
              <Link className="sc-btn is-primary" href="/dashboard/homepage/hero">
                {ar ? "إدارة بنرات الحملات المنشورة" : "Manage published campaign banners"}
              </Link>
            )}
            <Link className="sc-btn" href="/dashboard">
              {ar ? "العودة إلى لوحة التحكم" : "Back to dashboard"}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}

/** A staff account: its real id, its role and whether two-step sign-in is on. */
function StaffRow({ row }: { row: WorkspaceRow }) {
  const { lang } = useLanguage();
  const [role, mfa] = staffDetailLabel(row.detail, lang).split(" · ");
  return (
    <>
      <span className="sc-avatar is-round" aria-hidden="true">
        <UserRound />
      </span>
      <div className="sc-set-item-main">
        <strong>{lang === "en" ? role.charAt(0).toUpperCase() + role.slice(1) : role}</strong>
        <p>
          <bdi dir="ltr">{row.label}</bdi>
        </p>
      </div>
      {mfa ? <Pill tone={row.detail.endsWith("not enrolled") ? "warn" : "good"}>{mfa}</Pill> : null}
    </>
  );
}
