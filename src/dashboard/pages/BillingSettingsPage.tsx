import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { Loader2, Save, Store } from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import {
  billingErrorMessage,
  getBillingSettings,
  updateBillingSettings,
  type BillingSettings,
} from "@/dashboard/data/billing";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney, formatNumber, parseAmount } from "@/dashboard/lib/billingFormat";
import { computeTotals, fromUsd } from "@/dashboard/lib/posCart";
import "@/dashboard/styles/sales-invoices.css";

type Draft = {
  businessName: string;
  taxNumber: string;
  businessAddress: string;
  businessPhone: string;
  secondaryCurrency: string;
  exchangeRate: string;
  secondaryRounding: string;
  taxEnabled: boolean;
  taxRate: string;
  taxInclusive: boolean;
  taxLabel: string;
  invoicePrefix: string;
  creditNotePrefix: string;
  maxCashierDiscountPercent: string;
  maxCashierPayOutUsd: string;
  requireOpenShift: boolean;
  footerEn: string;
  footerAr: string;
};

const toDraft = (settings: BillingSettings): Draft => ({
  businessName: settings.businessName ?? "",
  taxNumber: settings.taxNumber ?? "",
  businessAddress: settings.businessAddress ?? "",
  businessPhone: settings.businessPhone ?? "",
  secondaryCurrency: settings.secondaryCurrency,
  exchangeRate: String(settings.exchangeRate),
  secondaryRounding: String(settings.secondaryRounding),
  taxEnabled: settings.taxEnabled,
  taxRate: String(settings.taxRate),
  taxInclusive: settings.taxInclusive,
  taxLabel: settings.taxLabel,
  invoicePrefix: settings.invoicePrefix,
  creditNotePrefix: settings.creditNotePrefix,
  maxCashierDiscountPercent: String(settings.maxCashierDiscountPercent),
  maxCashierPayOutUsd: String(settings.maxCashierPayOutUsd),
  requireOpenShift: settings.requireOpenShift,
  footerEn: settings.footerEn ?? "",
  footerAr: settings.footerAr ?? "",
});

const inputClass = "si-input";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="si-field">
      {label}
      {children}
      {hint ? <span className="si-field-hint">{hint}</span> : null}
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className="si-check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <span className="si-check-label">{label}</span>
        {hint ? <span className="si-check-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="si-settings-intro">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="si-fields">{children}</div>
    </section>
  );
}

export default function BillingSettingsPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await getBillingSettings();
      setSettings(next);
      setDraft(toDraft(next));
    } catch (cause) {
      setError(billingErrorMessage(cause, lang));
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!settings || !draft) {
    return error ? (
      <div role="alert" className="si-state si-side">
        <div>
          <h2>{L("Billing settings could not be loaded", "تعذّر تحميل إعدادات الفوترة")}</h2>
          <p>{error}</p>
          <div className="si-state-actions">
            <button type="button" onClick={() => void load()} className="si-toolbar-button">
              {L("Retry", "إعادة المحاولة")}
            </button>
          </div>
        </div>
      </div>
    ) : (
      <div role="status" className="si-state">
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {L("Loading…", "جارٍ التحميل…")}
        </span>
      </div>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const readOnly = !settings.canEdit;
  const dirty = !readOnly && JSON.stringify(draft) !== JSON.stringify(toDraft(settings));
  const rate = parseAmount(draft.exchangeRate);
  const step = parseAmount(draft.secondaryRounding);
  const taxRate = parseAmount(draft.taxRate);
  const payOutLimit = parseAmount(draft.maxCashierPayOutUsd);
  const example = computeTotals([{ unitPrice: 100, quantity: 1, discount: 0 } as never], 0, {
    taxEnabled: draft.taxEnabled,
    taxRate: Number.isFinite(taxRate) ? taxRate : 0,
    taxInclusive: draft.taxInclusive,
  });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!(rate > 0) || !(step >= 0) || !(taxRate >= 0 && taxRate <= 100)) {
      toast.error(L("Check the exchange rate and tax rate.", "تحقق من سعر الصرف ونسبة الضريبة."));
      return;
    }
    if (!(payOutLimit >= 0)) {
      toast.error(L("Check the cashier pay-out limit.", "تحقق من حد سحب الكاشير."));
      return;
    }
    setSaving(true);
    try {
      const next = await updateBillingSettings(
        {
          businessName: draft.businessName,
          taxNumber: draft.taxNumber,
          businessAddress: draft.businessAddress,
          businessPhone: draft.businessPhone,
          secondaryCurrency: draft.secondaryCurrency.toUpperCase(),
          exchangeRate: rate,
          secondaryRounding: step,
          taxEnabled: draft.taxEnabled,
          taxRate,
          taxInclusive: draft.taxInclusive,
          taxLabel: draft.taxLabel,
          invoicePrefix: draft.invoicePrefix.toUpperCase(),
          creditNotePrefix: draft.creditNotePrefix.toUpperCase(),
          maxCashierDiscountPercent: parseAmount(draft.maxCashierDiscountPercent),
          maxCashierPayOutUsd: payOutLimit,
          requireOpenShift: draft.requireOpenShift,
          footerEn: draft.footerEn,
          footerAr: draft.footerAr,
        },
        settings.version,
      );
      setSettings(next);
      setDraft(toDraft(next));
      toast.success(L("Billing settings saved.", "حُفظت إعدادات الفوترة."));
    } catch (cause) {
      toast.error(billingErrorMessage(cause, lang));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="billing-settings-form" onSubmit={save}>
      <PageHeader
        eyebrow={L("Sales / Billing", "المبيعات / الفوترة")}
        title={L("Billing settings", "إعدادات الفوترة")}
        description={L(
          "Exchange rate, tax, invoice numbers and what prints on receipts.",
          "سعر الصرف والضريبة وترقيم الفواتير وما يُطبع على الإيصالات.",
        )}
      >
        <Link href="/dashboard/pos" className="dashboard-button">
          <Store className="size-3.5" aria-hidden="true" /> {L("Register", "نقطة البيع")}
        </Link>
        {!readOnly ? (
          <button
            type="submit"
            form="billing-settings-form"
            disabled={saving}
            className="dashboard-button dashboard-button-primary"
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-3.5" aria-hidden="true" />
            )}
            {L("Save", "حفظ")}
          </button>
        ) : null}
      </PageHeader>

      {readOnly ? (
        <p className="si-readonly">
          {L("Only an admin can change billing settings.", "تعديل إعدادات الفوترة للمدير فقط.")}
        </p>
      ) : null}

      <fieldset disabled={readOnly} className="si-settings">
        <SettingsSection
          title={L("Currency", "العملة")}
          description={L(
            "Prices are in USD. Set the rate for the second currency customers pay in, and how cash in it is rounded.",
            "الأسعار بالدولار. حدّد سعر صرف العملة الثانية التي يدفع بها الزبائن، وكيف يُقرَّب النقد بها.",
          )}
        >
          <div className="si-row si-row--3">
            <Field label={L("Exchange rate (1 USD =)", "سعر الصرف (1 دولار =)")}>
              <input
                inputMode="decimal"
                value={draft.exchangeRate}
                onChange={(e) => set("exchangeRate", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <Field label={L("Second currency", "العملة الثانية")}>
              <input
                value={draft.secondaryCurrency}
                maxLength={3}
                onChange={(e) => set("secondaryCurrency", e.target.value.toUpperCase())}
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <Field label={L("Cash rounding", "تقريب النقد")}>
              <input
                inputMode="numeric"
                value={draft.secondaryRounding}
                onChange={(e) => set("secondaryRounding", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
          <p className="si-field-hint">
            {L(
              "Amounts in the second currency round to this step.",
              "تُقرَّب مبالغ العملة الثانية لأقرب قيمة من هذه.",
            )}
          </p>
          <div className="si-example">
            <span>{L("Example", "مثال")}</span>
            <strong dir="ltr">
              $25.00 ={" "}
              {rate > 0
                ? formatMoney(fromUsd(25, rate, step >= 0 ? step : 0), draft.secondaryCurrency)
                : "—"}
            </strong>
          </div>
        </SettingsSection>

        <SettingsSection
          title={L("Tax", "الضريبة")}
          description={L(
            "Whether tax is charged, its rate and name, and whether your prices already include it.",
            "هل تُطبَّق الضريبة، ونسبتها واسمها، وهل تشملها أسعارك أصلًا.",
          )}
        >
          <Toggle
            checked={draft.taxEnabled}
            onChange={(value) => set("taxEnabled", value)}
            label={L("Charge tax (TVA)", "تطبيق الضريبة (TVA)")}
            hint={L(
              "Shown on receipts and invoices as a separate line.",
              "تظهر على الإيصالات والفواتير كسطر منفصل.",
            )}
          />
          <div className="si-row si-row--2">
            <Field label={L("Rate %", "النسبة %")}>
              <input
                inputMode="decimal"
                value={draft.taxRate}
                onChange={(e) => set("taxRate", e.target.value)}
                className={inputClass}
                dir="ltr"
                disabled={!draft.taxEnabled}
              />
            </Field>
            <Field label={L("Label", "الاسم")}>
              <input
                value={draft.taxLabel}
                maxLength={24}
                onChange={(e) => set("taxLabel", e.target.value)}
                className={inputClass}
                disabled={!draft.taxEnabled}
              />
            </Field>
          </div>
          <Toggle
            checked={draft.taxInclusive}
            disabled={!draft.taxEnabled}
            onChange={(value) => set("taxInclusive", value)}
            label={L("Prices already include tax", "الأسعار تشمل الضريبة")}
            hint={L(
              "Off: tax is added on top at the register.",
              "عند الإيقاف: تُضاف الضريبة فوق السعر عند الصندوق.",
            )}
          />
          <div className="si-example">
            <span>{L("A $100 item →", "صنف بـ100$ ←")}</span>
            <strong>
              {formatMoney(example.total)} ({L("tax", "ضريبة")} {formatMoney(example.tax)})
            </strong>
          </div>
        </SettingsSection>

        <SettingsSection
          title={L("Business on invoices", "بيانات المتجر على الفواتير")}
          description={L(
            "Printed at the top of every invoice and receipt. The footer prints at the bottom, in the document's language.",
            "تُطبع أعلى كل فاتورة وإيصال. ويُطبع التذييل في الأسفل بلغة المستند.",
          )}
        >
          <Field label={L("Business name", "اسم المتجر")}>
            <input
              value={draft.businessName}
              maxLength={160}
              onChange={(e) => set("businessName", e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="si-row si-row--2">
            <Field label={L("Tax number", "الرقم الضريبي")}>
              <input
                value={draft.taxNumber}
                maxLength={60}
                onChange={(e) => set("taxNumber", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <Field label={L("Phone", "الهاتف")}>
              <input
                value={draft.businessPhone}
                maxLength={40}
                onChange={(e) => set("businessPhone", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
          <Field label={L("Address", "العنوان")}>
            <input
              value={draft.businessAddress}
              maxLength={300}
              onChange={(e) => set("businessAddress", e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="si-row si-row--2">
            <Field label={L("Receipt footer (Arabic)", "تذييل الإيصال (عربي)")}>
              <textarea
                value={draft.footerAr}
                maxLength={500}
                rows={2}
                onChange={(e) => set("footerAr", e.target.value)}
                className={inputClass}
                dir="rtl"
              />
            </Field>
            <Field label={L("Receipt footer (English)", "تذييل الإيصال (إنجليزي)")}>
              <textarea
                value={draft.footerEn}
                maxLength={500}
                rows={2}
                onChange={(e) => set("footerEn", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
        </SettingsSection>

        <SettingsSection
          title={L("Register rules", "قواعد الصندوق")}
          description={L(
            "Invoice numbering and what a cashier may do without an admin.",
            "ترقيم الفواتير وما يمكن للكاشير فعله دون المدير.",
          )}
        >
          <div className="si-row si-row--2">
            <Field label={L("Invoice prefix", "بادئة الفاتورة")}>
              <input
                value={draft.invoicePrefix}
                maxLength={8}
                onChange={(e) =>
                  set("invoicePrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                }
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <Field label={L("Credit note prefix", "بادئة الإشعار الدائن")}>
              <input
                value={draft.creditNotePrefix}
                maxLength={8}
                onChange={(e) =>
                  set("creditNotePrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))
                }
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
          <div className="si-example">
            <span>{L("Next invoice looks like", "شكل الفاتورة التالية")}</span>
            <strong dir="ltr">
              {draft.invoicePrefix || "INV"}-{formatNumber(123).padStart(6, "0")}
            </strong>
          </div>
          <div className="si-row si-row--2">
            <Field label={L("Cashier discount limit %", "حد خصم الكاشير %")}>
              <input
                inputMode="decimal"
                value={draft.maxCashierDiscountPercent}
                onChange={(e) => set("maxCashierDiscountPercent", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <Field
              label={L("Cashier pay-out limit per shift (USD)", "حد سحب الكاشير لكل وردية (USD)")}
              hint={L(
                "Total cash a cashier can pay out on one shift. Admins are not limited.",
                "مجموع النقد الذي يمكن للكاشير سحبه في وردية واحدة. المدير غير محدود.",
              )}
            >
              <input
                inputMode="decimal"
                value={draft.maxCashierPayOutUsd}
                onChange={(e) => set("maxCashierPayOutUsd", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
          <Toggle
            checked={draft.requireOpenShift}
            onChange={(value) => set("requireOpenShift", value)}
            label={L("Require an open shift to sell", "اشتراط فتح وردية للبيع")}
            hint={L(
              "Cash is counted at open and close so differences are caught.",
              "يُعدّ النقد عند الفتح والإغلاق لاكتشاف أي فرق.",
            )}
          />
        </SettingsSection>
      </fieldset>

      {dirty ? (
        <div
          className="si-savebar"
          role="region"
          aria-label={L("Unsaved changes", "تغييرات غير محفوظة")}
        >
          <span>{L("You have unsaved changes.", "لديك تغييرات غير محفوظة.")}</span>
          <div className="si-savebar-actions">
            <button
              type="button"
              className="dashboard-button"
              disabled={saving}
              onClick={() => setDraft(toDraft(settings))}
            >
              {L("Discard", "تجاهل")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="dashboard-button dashboard-button-primary"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              {L("Save changes", "حفظ التغييرات")}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
