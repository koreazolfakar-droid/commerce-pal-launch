import "@/dashboard/styles/settings.css";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "wouter";
import { PageHeader, PageTitle } from "@/dashboard/components/layout/PageTitle";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useTheme } from "@/dashboard/contexts/ThemeContext";
import { useLanguage } from "@/dashboard/i18n";

/** The parts of the store's own settings, one draft and one save for all of them. */
export type SettingsSection = "identity" | "contact" | "social" | "delivery";
export type SettingsPlace = SettingsSection | "users" | "activity" | "security" | "billing";

const SETTINGS = "/dashboard/settings";
const section = (id: SettingsSection) => `${SETTINGS}?section=${id}`;

type Place = { id: SettingsPlace; href: string; en: string; ar: string; adminOnly?: boolean };
const GROUPS: { en: string; ar: string; places: Place[] }[] = [
  {
    en: "Store",
    ar: "المتجر",
    places: [
      { id: "identity", href: section("identity"), en: "Store identity", ar: "هوية المتجر" },
      { id: "contact", href: section("contact"), en: "Contact & channels", ar: "التواصل والقنوات" },
      { id: "social", href: section("social"), en: "Social media", ar: "وسائل التواصل الاجتماعي" },
      { id: "delivery", href: section("delivery"), en: "Delivery", ar: "التوصيل" },
    ],
  },
  {
    en: "Team and security",
    ar: "الفريق والأمان",
    places: [
      {
        id: "users",
        href: "/dashboard/users",
        en: "Users & permissions",
        ar: "المستخدمون والصلاحيات",
        adminOnly: true,
      },
      { id: "activity", href: "/dashboard/activity", en: "Activity logs", ar: "سجل النشاط" },
      {
        id: "security",
        href: "/dashboard/security",
        en: "Security & sign-in",
        ar: "الأمان وتسجيل الدخول",
      },
    ],
  },
  {
    en: "Account",
    ar: "الحساب",
    places: [
      {
        id: "billing",
        href: "/dashboard/billing-settings",
        en: "Billing settings",
        ar: "إعدادات الفوترة",
      },
    ],
  },
];

export function settingsPlaceLabel(id: SettingsPlace, arabic: boolean) {
  const place = GROUPS.flatMap((group) => group.places).find((item) => item.id === id);
  return place ? (arabic ? place.ar : place.en) : "";
}

/** Dark mode and language, for phones (wide screens have them in the account menu). */
function Appearance() {
  const { lang, setLang } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const ar = lang === "ar";
  return (
    <div className="sc-set-nav-group sc-set-appearance">
      <p id="settings-appearance">{ar ? "المظهر" : "Appearance"}</p>
      <ul aria-labelledby="settings-appearance">
        <li>
          <button
            type="button"
            role="switch"
            aria-checked={theme === "dark"}
            onClick={toggleTheme}
            className="sc-set-nav-item"
          >
            <span>{ar ? "الوضع الداكن" : "Dark mode"}</span>
            <span className="sc-set-switch" aria-hidden="true" />
          </button>
        </li>
        <li>
          <button
            type="button"
            onClick={() => setLang(ar ? "en" : "ar")}
            className="sc-set-nav-item"
          >
            <span>{ar ? "اللغة" : "Language"}</span>
            <span className="sc-set-nav-value">{ar ? "العربية" : "English"}</span>
          </button>
        </li>
      </ul>
    </div>
  );
}

/**
 * One frame for every settings page: the list of sections beside the open one.
 * Phones show the list first and each section as its own page with a way back.
 */
export default function SettingsShell({
  place,
  list = false,
  eyebrow,
  title,
  actions,
  listFoot,
  busy,
  children,
}: {
  place: SettingsPlace;
  /** Phones show the list of sections, not the open one. */
  list?: boolean;
  eyebrow: string;
  title: string;
  actions?: ReactNode;
  /** Phones: what stands under the list of sections. */
  listFoot?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  const { lang } = useLanguage();
  const { role } = useDashboardIdentity();
  const ar = lang === "ar";
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef({ place, list });

  // On phones the list and a section replace each other: start at the top and
  // hand the focus to what is now on screen.
  useEffect(() => {
    const before = shown.current;
    if (before.place === place && before.list === list) return;
    shown.current = { place, list };
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    window.scrollTo(0, 0);
    const target = list
      ? root.current?.querySelector<HTMLElement>(`[data-place="${before.place}"]`)
      : root.current?.querySelector<HTMLElement>(".sc-set-back");
    target?.focus({ preventScroll: true });
    if (list) target?.scrollIntoView({ block: "nearest" });
  }, [place, list]);

  return (
    <div ref={root} className="sc-page sc-set" data-list={list || undefined} aria-busy={busy}>
      <div className="sc-set-top">
        <Link
          href={SETTINGS}
          className="sc-set-back"
          aria-label={ar ? "رجوع للإعدادات" : "Back to settings"}
        >
          <ArrowLeft className="dashboard-directional" aria-hidden="true" />
        </Link>
        <span className="sc-set-phone-title" aria-hidden="true">
          {settingsPlaceLabel(place, ar)}
        </span>
        {actions ? (
          <PageHeader eyebrow={eyebrow} title={title}>
            {actions}
          </PageHeader>
        ) : (
          <header className="dashboard-page-header">
            <PageTitle eyebrow={eyebrow} title={title} />
          </header>
        )}
      </div>
      <div className="sc-set-layout">
        <nav className="sc-set-nav" aria-label={ar ? "أقسام الإعدادات" : "Settings sections"}>
          {GROUPS.map((group, index) => (
            <div key={group.en} className="sc-set-nav-group">
              <p id={`settings-group-${index}`}>{ar ? group.ar : group.en}</p>
              <ul aria-labelledby={`settings-group-${index}`}>
                {group.places
                  .filter((item) => !item.adminOnly || role === "admin")
                  .map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        data-place={item.id}
                        aria-current={item.id === place ? "page" : undefined}
                        className="sc-set-nav-item"
                      >
                        <span>{ar ? item.ar : item.en}</span>
                        <ChevronRight className="dashboard-directional" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <Appearance />
          {listFoot ? <div className="sc-set-list-foot">{listFoot}</div> : null}
        </nav>
        <div className="sc-set-main">{children}</div>
      </div>
    </div>
  );
}
