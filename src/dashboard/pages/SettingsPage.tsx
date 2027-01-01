import "@/dashboard/styles/settings.css";
import { ExternalLink, Loader2, RefreshCw, Upload } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { BrandColorPicker } from "@/dashboard/components/BrandColorPicker";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import {
  SettingsError,
  SettingsRow,
  SettingsSaveBar,
  SettingsSkeleton,
} from "@/dashboard/components/settings/SettingsParts";
import SettingsShell, {
  settingsPlaceLabel,
  type SettingsSection,
} from "@/dashboard/components/settings/SettingsShell";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import { getDashboardRole, type DashboardRole } from "@/dashboard/data/catalog";
import {
  loadDashboardSiteSettings,
  saveDashboardSiteSettings,
  uploadDashboardStoreLogo,
  type DashboardSiteSettings,
} from "@/dashboard/data/settings";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { confirmDashboardDiscard } from "@/dashboard/lib/unsavedChanges";
import { SITE_URL } from "@/lib/storeConfig";

/** "" is the plain address: phones show the list there, wide screens the first section. */
const SECTIONS: readonly (SettingsSection | "")[] = [
  "",
  "identity",
  "contact",
  "social",
  "delivery",
];

const EMPTY: DashboardSiteSettings = {
  siteName: "",
  brandColor: "",
  logoUrl: "",
  taglineEn: "",
  taglineAr: "",
  whatsappNumber: "",
  storePhone: "",
  storeEmail: "",
  supportEmail: "",
  addressLine: "",
  city: "",
  countryCode: "",
  instagramUrl: "",
  facebookUrl: "",
  xUrl: "",
  youtubeUrl: "",
  tiktokUrl: "",
  deliveryFee: "2.00",
};

/** An input under its own small name, or named by the row it stands in. */
function Field({
  id: givenId,
  label,
  named = true,
  value,
  onChange,
  placeholder,
  dir,
  type = "text",
  disabled = false,
  help,
  className = "",
}: {
  id?: string;
  label: string;
  /** False where the row already says it: the name is then for screen readers. */
  named?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  dir?: "ltr" | "rtl";
  type?: string;
  disabled?: boolean;
  help?: string;
  className?: string;
}) {
  const ownId = useId();
  const id = givenId ?? ownId;
  return (
    <div className={`sc-set-field ${className}`}>
      {givenId ? null : (
        <label htmlFor={id} className={named ? undefined : "sr-only"}>
          {label}
        </label>
      )}
      <input
        id={id}
        type={type}
        value={value}
        dir={dir}
        inputMode={type === "number" ? "decimal" : undefined}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={help ? `${id}-help` : undefined}
        className="sc-set-input"
      />
      {help ? (
        <span id={`${id}-help`} className="sc-set-help">
          {help}
        </span>
      ) : null}
    </div>
  );
}

export default function SettingsPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [section] = useDashboardQueryState<SettingsSection | "">("section", "", SECTIONS);
  const tab: SettingsSection = section || "identity";
  const [settings, setSettings] = useState<DashboardSiteSettings>(EMPTY);
  const [saved, setSaved] = useState<DashboardSiteSettings>(EMPTY);
  const [role, setRole] = useState<DashboardRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingLogo, setEditingLogo] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const requestVersion = useRef(0);
  const operationLock = useRef(false);
  const mounted = useRef(true);
  const [pendingLogo, setPendingLogo] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();

  const load = useCallback(async (manual = false) => {
    if (operationLock.current) return;
    if (manual && !confirmDashboardDiscard()) return;
    const request = ++requestVersion.current;
    if (manual) setRefreshing(true);
    else setLoading(true);
    setLoadError("");
    try {
      const [next, nextRole] = await Promise.all([loadDashboardSiteSettings(), getDashboardRole()]);
      if (request !== requestVersion.current || !mounted.current) return;
      setSettings(next);
      setSaved(next);
      setRole(nextRole);
      setPendingLogo(null);
      setLoaded(true);
      if (manual) toast.success("Settings refreshed.");
    } catch (cause) {
      if (request !== requestVersion.current || !mounted.current) return;
      setLoadError(cause instanceof Error ? cause.message : "Unable to load settings.");
    } finally {
      if (request === requestVersion.current && mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load(false);
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

  const settingsDirty = useMemo(
    () => JSON.stringify(settings) !== JSON.stringify(saved),
    [saved, settings],
  );
  const dirty = settingsDirty || Boolean(pendingLogo);
  useDashboardUnsavedChanges(dirty);
  const busy = saving || uploading || editingLogo || refreshing;

  const update = (key: keyof DashboardSiteSettings, value: string) => {
    if (operationLock.current || refreshing) return;
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const nothingToDo = () => toast.info(L("There is nothing to save yet.", "ما في تعديلات لحفظها."));
  const undo = () => {
    if (operationLock.current || refreshing) return;
    if (!dirty) return nothingToDo();
    setSettings(saved);
    setPendingLogo(null);
  };

  const save = async () => {
    if (loaded && !dirty) return nothingToDo();
    if (!loaded || !settingsDirty || pendingLogo || operationLock.current || refreshing) return;
    operationLock.current = true;
    setSaving(true);
    try {
      const next = await saveDashboardSiteSettings(settings);
      if (!mounted.current) return;
      setSettings(next);
      setSaved(next);
      toast.success("Store settings saved.");
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Saving settings failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file || !loaded || operationLock.current || refreshing) return;
    operationLock.current = true;
    setUploading(true);
    try {
      const url = await uploadDashboardStoreLogo(file);
      if (!mounted.current) return;
      setSettings((current) => ({ ...current, logoUrl: url }));
      setPendingLogo(null);
      toast.success("Logo uploaded. Save changes to publish it.");
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Logo upload failed.");
      // Keep the prepared file available so a failed upload can be retried.
    } finally {
      operationLock.current = false;
      if (mounted.current) setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const editLogo = async (source: File | string) => {
    if (operationLock.current || refreshing) return;
    operationLock.current = true;
    setEditingLogo(true);
    try {
      const options = {
        title: "Adjust store logo",
        preset: "logo" as const,
        transparent: true,
        defaultFit: "contain" as const,
      };
      const edited =
        typeof source === "string"
          ? await imageEditor.editUrl(source, options)
          : await imageEditor.editFile(source, options);
      if (mounted.current && edited) setPendingLogo(edited);
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Logo editor failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setEditingLogo(false);
    }
  };

  const viewStore = () => window.open(SITE_URL, "_blank", "noopener,noreferrer");
  const shell = {
    place: tab,
    list: !section,
    eyebrow: "System / Live configuration",
    title: "Settings",
    actions: (
      <>
        <MoreMenu
          label={L("More actions", "إجراءات إضافية")}
          triggerClassName="sc-btn is-icon is-ghost"
          items={[
            {
              key: "refresh",
              label: t("Refresh"),
              icon: RefreshCw,
              disabled: loading || busy,
              onSelect: () => void load(true),
            },
          ]}
        />
        <button type="button" onClick={viewStore} className="dashboard-button">
          <ExternalLink aria-hidden="true" />
          <span>{t("View store")}</span>
        </button>
      </>
    ),
    listFoot: (
      <>
        <button type="button" className="sc-btn is-ghost" onClick={viewStore}>
          <ExternalLink aria-hidden="true" /> {t("View store")}
        </button>
        <button
          type="button"
          className="sc-btn is-ghost"
          disabled={loading || busy}
          onClick={() => void load(true)}
        >
          <RefreshCw aria-hidden="true" className={refreshing ? "animate-spin" : undefined} />
          {t("Refresh")}
        </button>
      </>
    ),
  };

  if (loading)
    return (
      <SettingsShell {...shell} busy>
        <div className="sc-set-form">
          <SettingsSkeleton label={L("Loading settings", "جارٍ تحميل الإعدادات")} />
        </div>
      </SettingsShell>
    );

  if (!loaded)
    return (
      <SettingsShell {...shell} list={false}>
        <div className="sc-set-form">
          <SettingsError
            title={L("Settings could not be loaded.", "تعذّر تحميل الإعدادات.")}
            text={localizeMessage(loadError)}
            onRetry={() => void load(false)}
          />
        </div>
      </SettingsShell>
    );

  const deliveryFree = Number(settings.deliveryFee || 0) === 0;
  const hasLogo = Boolean(settings.logoUrl || pendingLogo);
  const storedOnly = L(
    "Kept here only: the store does not show it yet.",
    "محفوظ هون بس، المتجر ما بيعرضه بعد.",
  );

  return (
    <SettingsShell {...shell} busy={busy}>
      {imageEditor.dialog}
      <fieldset disabled={busy} className="sc-set-form">
        <h2 className="sr-only">{settingsPlaceLabel(tab, ar)}</h2>
        {loadError ? (
          <div role="alert" className="sc-set-notice is-warn">
            <p>
              {L(
                "Refresh failed. Your last successfully loaded settings are still shown.",
                "تعذّر التحديث. ما زالت إعداداتك المعروضة محفوظة من آخر تحميل ناجح.",
              )}
            </p>
            <p>{localizeMessage(loadError)}</p>
          </div>
        ) : null}
        {refreshing ? (
          <p role="status" className="sr-only">
            {t("Loading…")}
          </p>
        ) : null}

        {tab === "identity" ? (
          <>
            <SettingsRow
              label={L("Logo", "الشعار")}
              hint={L("Shown at the top and bottom of the store", "بيظهر فوق المتجر وبأسفله")}
            >
              <div className="sc-set-logo">
                <span className="sc-set-logo-frame">
                  <img
                    src={settings.logoUrl || "/logo.svg"}
                    alt={
                      settings.logoUrl
                        ? settings.siteName || L("Store logo", "شعار المتجر")
                        : t("Default storefront logo")
                    }
                  />
                </span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="hidden"
                  aria-label={L("Upload a logo", "رفع شعار")}
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    event.currentTarget.value = "";
                    if (!file) return;
                    void editLogo(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  className="sc-btn"
                >
                  {uploading ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload aria-hidden="true" />
                  )}
                  {L("Upload a logo", "رفع شعار")}
                </button>
                {hasLogo ? (
                  <button
                    type="button"
                    onClick={() => {
                      const source = pendingLogo ?? settings.logoUrl;
                      if (!source) return;
                      void editLogo(source);
                    }}
                    disabled={busy}
                    className="sc-btn"
                  >
                    {L("Adjust", "تعديل")}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setPendingLogo(null);
                    update("logoUrl", "");
                  }}
                  disabled={!hasLogo || busy}
                  className="sc-btn is-ghost"
                >
                  {t("Use default")}
                </button>
                <span className="sc-set-help">
                  {L("PNG, JPG, WebP or AVIF", "PNG أو JPG أو WebP أو AVIF")}
                </span>
              </div>
              {pendingLogo ? (
                <div className="sc-set-pending" role="status">
                  <p>
                    {L(
                      "Logo ready to upload. Confirm its upload or cancel it in Store identity before saving settings.",
                      "الشعار جاهز للرفع. أكّد رفعه أو ألغِه من قسم هوية المتجر قبل حفظ الإعدادات.",
                    )}
                  </p>
                  <ImageOptimizationPreview
                    files={[pendingLogo]}
                    resolution="1080"
                    title={t("Store logo compression preview")}
                    compact
                  />
                  <div className="sc-set-pending-actions">
                    <button
                      type="button"
                      onClick={() => setPendingLogo(null)}
                      disabled={busy}
                      className="sc-btn"
                    >
                      {L("Cancel", "إلغاء")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void uploadLogo(pendingLogo)}
                      disabled={busy}
                      className="sc-btn is-primary"
                    >
                      {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                      {t("Confirm & upload")}
                    </button>
                  </div>
                </div>
              ) : null}
            </SettingsRow>

            <SettingsRow label={t("Store name")} htmlFor="settings-store-name">
              <div className="sc-set-name">
                <Field
                  id="settings-store-name"
                  label={t("Store name")}
                  value={settings.siteName}
                  onChange={(value) => update("siteName", value)}
                  placeholder="Space Call"
                />
                <p
                  className="sc-set-help"
                  title={L(
                    "The domain is part of the deployment configuration and can't be edited from the dashboard.",
                    "النطاق جزء من إعدادات النشر ولا يمكن تعديله من لوحة التحكم.",
                  )}
                >
                  {L("Domain, set at deployment", "النطاق، بيتحدد عند النشر")}
                  <bdi dir="ltr">{SITE_URL.replace(/^https?:\/\//, "")}</bdi>
                </p>
              </div>
            </SettingsRow>

            <SettingsRow
              label={L("Tagline", "الشعار النصي")}
              hint={L(
                "A short line under the name, in Arabic and English",
                "سطر قصير تحت الاسم، بالعربي والإنكليزي",
              )}
            >
              <div className="sc-set-pair">
                <Field
                  label={t("Tagline — Arabic")}
                  named={false}
                  value={settings.taglineAr}
                  onChange={(value) => update("taglineAr", value)}
                  placeholder={L("In Arabic", "بالعربي")}
                  dir="rtl"
                />
                <Field
                  label={t("Tagline — English")}
                  named={false}
                  value={settings.taglineEn}
                  onChange={(value) => update("taglineEn", value)}
                  placeholder={L("In English", "بالإنكليزي")}
                  dir="ltr"
                />
              </div>
            </SettingsRow>

            <SettingsRow
              label={L("Brand color", "لون الهوية")}
              hint={L("For buttons and links in the store", "للأزرار والروابط بالمتجر")}
            >
              <BrandColorPicker
                value={settings.brandColor}
                onChange={(value) => update("brandColor", value)}
                arabic={ar}
              />
            </SettingsRow>
          </>
        ) : null}

        {tab === "contact" ? (
          <>
            <SettingsRow
              label={t("WhatsApp number")}
              htmlFor="settings-whatsapp"
              hint={L(
                "On the contact page and at checkout. Country code first, digits only, e.g. 96170123456.",
                "بصفحة التواصل وعند الدفع. رمز البلد أولاً وأرقام بس، مثل 96170123456.",
              )}
            >
              <Field
                id="settings-whatsapp"
                label={t("WhatsApp number")}
                type="tel"
                value={settings.whatsappNumber}
                onChange={(value) => update("whatsappNumber", value)}
                placeholder="961..."
                dir="ltr"
              />
            </SettingsRow>
            <SettingsRow label={t("Store phone")} htmlFor="settings-store-phone" hint={storedOnly}>
              <Field
                id="settings-store-phone"
                label={t("Store phone")}
                type="tel"
                value={settings.storePhone}
                onChange={(value) => update("storePhone", value)}
                dir="ltr"
              />
            </SettingsRow>
            <SettingsRow label={L("Email", "البريد الإلكتروني")} hint={storedOnly}>
              <div className="sc-set-pair">
                <Field
                  label={t("Store email")}
                  value={settings.storeEmail}
                  onChange={(value) => update("storeEmail", value)}
                  type="email"
                  dir="ltr"
                />
                <Field
                  label={t("Support email")}
                  value={settings.supportEmail}
                  onChange={(value) => update("supportEmail", value)}
                  type="email"
                  dir="ltr"
                />
              </div>
            </SettingsRow>
            <SettingsRow label={t("Address")} hint={storedOnly}>
              <div className="sc-set-pair">
                <Field
                  className="is-wide"
                  label={L("Street and building", "الشارع والبناية")}
                  value={settings.addressLine}
                  onChange={(value) => update("addressLine", value)}
                />
                <Field
                  label={t("City")}
                  value={settings.city}
                  onChange={(value) => update("city", value)}
                />
                <Field
                  label={t("Country code")}
                  value={settings.countryCode}
                  onChange={(value) => update("countryCode", value)}
                  placeholder="LB"
                  dir="ltr"
                  help={L("Two letters, e.g. LB.", "حرفان، مثل LB.")}
                />
              </div>
            </SettingsRow>
          </>
        ) : null}

        {tab === "social" ? (
          <>
            {(
              [
                ["instagramUrl", "Instagram", t("Instagram URL")],
                ["facebookUrl", "Facebook", t("Facebook URL")],
                ["xUrl", "X", t("X URL")],
                ["youtubeUrl", "YouTube", t("YouTube URL")],
                ["tiktokUrl", "TikTok", t("TikTok URL")],
              ] as const
            ).map(([key, name, label], index) => (
              <SettingsRow
                key={key}
                label={name}
                hint={
                  key === "tiktokUrl"
                    ? storedOnly
                    : index === 0
                      ? L(
                          "An icon at the bottom of the store. Paste the whole link, or leave it empty to hide the icon.",
                          "أيقونة بأسفل المتجر. الصق الرابط كامل، أو اتركه فاضي لتخفي الأيقونة.",
                        )
                      : undefined
                }
              >
                <Field
                  label={label}
                  named={false}
                  type="url"
                  value={settings[key]}
                  onChange={(value) => update(key, value)}
                  placeholder="https://"
                  dir="ltr"
                />
              </SettingsRow>
            ))}
          </>
        ) : null}

        {tab === "delivery" ? (
          <>
            <SettingsRow
              label={L("Fee per order (USD)", "رسوم كل طلب (دولار)")}
              htmlFor="settings-delivery-fee"
              hint={
                role === "admin"
                  ? L(
                      "Added to every new order at checkout. Staff can still change it on an unpaid order.",
                      "بتنضاف على كل طلب جديد عند الدفع. وبيقدر الفريق يغيّرها على طلب مش مدفوع.",
                    )
                  : L(
                      "Only an admin can change the delivery fee.",
                      "بس المسؤول بيقدر يغيّر رسوم التوصيل.",
                    )
              }
            >
              <Field
                id="settings-delivery-fee"
                className="is-short"
                label={L("Fee per order (USD)", "رسوم كل طلب (دولار)")}
                value={settings.deliveryFee}
                onChange={(value) => update("deliveryFee", value)}
                type="number"
                dir="ltr"
                placeholder="2.00"
                disabled={role !== "admin"}
                help={L("Enter 0 for free delivery.", "اكتب 0 ليصير التوصيل مجاني.")}
              />
            </SettingsRow>
            <SettingsRow label={L("Checkout shows", "بيظهر عند الدفع")}>
              <Pill tone={deliveryFree ? "good" : "neutral"}>
                {deliveryFree ? t("Free Delivery") : t("Paid Delivery")}
              </Pill>
            </SettingsRow>
          </>
        ) : null}
      </fieldset>

      <SettingsSaveBar
        dirty={dirty}
        saving={saving}
        disabled={Boolean(pendingLogo) || busy}
        note={
          pendingLogo
            ? L("Confirm or cancel the new logo first.", "أكّد الشعار الجديد أو ألغِه أولًا.")
            : undefined
        }
        undoLabel={L("Undo", "تراجع")}
        saveLabel={ar ? "حفظ" : t("Save changes")}
        onUndo={undo}
        onSave={() => void save()}
      />
    </SettingsShell>
  );
}
