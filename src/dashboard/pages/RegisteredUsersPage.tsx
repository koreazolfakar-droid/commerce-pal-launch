import { useEffect, useState } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { listRegisteredAccounts, type RegisteredAccount } from "@/dashboard/data/registeredUsers";
import WorkspacePage from "@/dashboard/pages/WorkspacePage";

export default function RegisteredUsersPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const [team, setTeam] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ accounts: RegisteredAccount[]; total: number } | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (team) return;
    let active = true;
    setResult(null);
    setError(false);
    const timer = setTimeout(() => {
      listRegisteredAccounts(search, page).then(data => {
        if (active) setResult(data);
      }).catch(() => { if (active) setError(true); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [search, page, reload, team]);
  const date = (value: string | null) => value ? new Date(value).toLocaleString(ar ? "ar" : "en-US") : "—";
  const button = "rounded-xl border border-border px-3 py-2 text-sm disabled:opacity-40";
  return <section className="space-y-4">
    <div className="flex flex-wrap gap-2">
      <button className={button} aria-pressed={!team} onClick={() => { setTeam(false); setSelected(null); }}>{t("Registered accounts","الحسابات المسجلة")}</button>
      <button className={button} aria-pressed={team} onClick={() => { setTeam(true); setResult(null); setSelected(null); }}>{t("Team access","صلاحيات الفريق")}</button>
    </div>
    {team ? <WorkspacePage path="/dashboard/users" /> : <>
      <div className="dashboard-panel space-y-3 p-4">
        <h2 className="text-xl font-semibold">{t("Registered accounts","الحسابات المسجلة")}</h2>
        <p className="text-sm text-muted-foreground">{t("All registered accounts, including those without orders.","جميع الحسابات المسجلة، بما فيها الحسابات دون طلبيات.")}</p>
        <p className="text-2xl font-semibold">{result?.total ?? "—"}</p>
        <div className="flex flex-wrap gap-2">
          <input className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2" aria-label={t("Search accounts","البحث عن حساب")} placeholder={t("Name, email, phone or ID","الاسم أو البريد أو الهاتف أو المعرّف")} value={search} maxLength={100} onChange={e => { setSearch(e.target.value); setPage(0); setSelected(null); }} />
          <button className={button} onClick={() => setReload(n => n + 1)}>{t("Refresh","تحديث")}</button>
        </div>
      </div>
      {error ? <p role="alert">{t("Unable to load accounts. Check admin access and retry.","تعذر تحميل الحسابات. تحقق من صلاحيات الإدارة وأعد المحاولة.")}</p> : !result ? <p role="status">{t("Loading…","جارٍ التحميل…")}</p> : <>
        {result.accounts.length === 0 && <p>{t("No matching accounts.","لا توجد حسابات مطابقة.")}</p>}
        <div className="space-y-2">{result.accounts.map(account => <article key={account.id} className="dashboard-panel p-4">
          <button className="w-full text-start" aria-expanded={selected === account.id} onClick={() => setSelected(id => id === account.id ? null : account.id)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 break-all font-semibold">{account.full_name || account.email || account.id}</span>
              <span className="text-sm text-muted-foreground">{account.blocked ? t("Blocked","محظور") : account.email_verified ? t("Verified email","بريد مؤكد") : t("Unverified email","بريد غير مؤكد")}</span>
            </div>
            <p className="break-all text-sm text-muted-foreground">{account.email || "—"} · {account.provider}</p>
          </button>
          {selected === account.id && <dl className="mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            {[[t("Account ID","معرّف الحساب"),account.id],[t("Phone","الهاتف"),account.phone || "—"],[t("Registered","تاريخ التسجيل"),date(account.created_at)],[t("Last sign-in","آخر دخول"),date(account.last_sign_in_at)],[t("Orders","الطلبيات"),String(account.order_count)]].map(([label,value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-all text-sm">{value}</dd></div>)}
          </dl>}
        </article>)}</div>
        <div className="flex items-center justify-between gap-2">
          <button className={button} disabled={page === 0} onClick={() => { setPage(p => p - 1); setSelected(null); }}>{t("Previous","السابق")}</button>
          <span>{page + 1} / {Math.max(1,Math.ceil(result.total / 25))}</span>
          <button className={button} disabled={(page + 1) * 25 >= result.total} onClick={() => { setPage(p => p + 1); setSelected(null); }}>{t("Next","التالي")}</button>
        </div>
      </>}
    </>}
  </section>;
}
