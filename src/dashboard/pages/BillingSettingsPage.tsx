import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { Loader2, Save, Store } from "lucide-react";
import { toast } from "sonner";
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

const inputClass =
  "h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-4 focus:ring-primary/15 disabled:opacity-60";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium text-foreground">
      {label}
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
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
    <label className="flex items-start gap-3 rounded-xl border border-border p-3">
      <input
        type="checkbox"
        className="mt-1 size-4"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
    </label>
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
      <div
        role="alert"
        className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
      >
        {error}
        <button
          type="button"
          onClick={() => void load()}
          className="ms-3 rounded-lg border border-current px-3 py-1 text-xs font-semibold"
        >
          {L("Retry", "إعادة المحاولة")}
        </button>
      </div>
    ) : (
      <div
        role="status"
        className="grid min-h-[320px] place-items-center text-sm text-muted-foreground"
      >
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  const readOnly = !settings.canEdit;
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
    <form onSubmit={save}>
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
        <p className="mb-4 rounded-xl border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
          {L("Only an admin can change billing settings.", "تعديل إعدادات الفوترة للمدير فقط.")}
        </p>
      ) : null}

      <fieldset disabled={readOnly} className="grid gap-4 lg:grid-cols-2">
        <section className="grid content-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-foreground">{L("Currency", "العملة")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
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
            <Field
              label={L("Cash rounding", "تقريب النقد")}
              hint={L(
                "Amounts in the second currency round to this step.",
                "تُقرَّب مبالغ العملة الثانية لأقرب قيمة من هذه.",
              )}
            >
              <input
                inputMode="numeric"
                value={draft.secondaryRounding}
                onChange={(e) => set("secondaryRounding", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
            <div className="rounded-xl bg-muted/50 p-3 text-sm">
              <div className="text-xs text-muted-foreground">{L("Example", "مثال")}</div>
              <div className="mt-1 font-semibold tabular-nums text-foreground">
                $25.00 ={" "}
                {rate > 0
                  ? formatMoney(fromUsd(25, rate, step >= 0 ? step : 0), draft.secondaryCurrency)
                  : "—"}
              </div>
            </div>
          </div>
        </section>

        <section className="grid content-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-foreground">{L("Tax", "الضريبة")}</h2>
          <Toggle
            checked={draft.taxEnabled}
            onChange={(value) => set("taxEnabled", value)}
            label={L("Charge tax (TVA)", "تطبيق الضريبة (TVA)")}
            hint={L(
              "Shown on receipts and invoices as a separate line.",
              "تظهر على الإيصالات والفواتير كسطر منفصل.",
            )}
          />
          <div className="grid gap-3 sm:grid-cols-2">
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
          <p className="text-sm text-muted-foreground">
            {L("A $100 item →", "صنف بـ100$ ←")}{" "}
            <strong className="tabular-nums text-foreground">
              {formatMoney(example.total)} ({L("tax", "ضريبة")} {formatMoney(example.tax)})
            </strong>
          </p>
        </section>

        <section className="grid content-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-foreground">
            {L("Business on invoices", "بيانات المتجر على الفواتير")}
          </h2>
          <Field label={L("Business name", "اسم المتجر")}>
            <input
              value={draft.businessName}
              maxLength={160}
              onChange={(e) => set("businessName", e.target.value)}
              className={inputClass}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={L("Receipt footer (Arabic)", "تذييل الإيصال (عربي)")}>
              <textarea
                value={draft.footerAr}
                maxLength={500}
                rows={2}
                onChange={(e) => set("footerAr", e.target.value)}
                className="rounded-xl border border-border bg-card p-3 text-sm text-foreground outline-none focus:border-primary"
                dir="rtl"
              />
            </Field>
            <Field label={L("Receipt footer (English)", "تذييل الإيصال (إنجليزي)")}>
              <textarea
                value={draft.footerEn}
                maxLength={500}
                rows={2}
                onChange={(e) => set("footerEn", e.target.value)}
                className="rounded-xl border border-border bg-card p-3 text-sm text-foreground outline-none focus:border-primary"
                dir="ltr"
              />
            </Field>
          </div>
        </section>

        <section className="grid content-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-foreground">
            {L("Register rules", "قواعد الصندوق")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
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
            <Field label={L("Cashier discount limit %", "حد خصم الكاشير %")}>
              <input
                inputMode="decimal"
                value={draft.maxCashierDiscountPercent}
                onChange={(e) => set("maxCashierDiscountPercent", e.target.value)}
                className={inputClass}
                dir="ltr"
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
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
          <p className="text-xs text-muted-foreground">
            {L("Next invoice looks like", "شكل الفاتورة التالية")}{" "}
            <span className="font-semibold text-foreground" dir="ltr">
              {draft.invoicePrefix || "INV"}-{formatNumber(123).padStart(6, "0")}
            </span>
          </p>
          <Toggle
            checked={draft.requireOpenShift}
            onChange={(value) => set("requireOpenShift", value)}
            label={L("Require an open shift to sell", "اشتراط فتح وردية للبيع")}
            hint={L(
              "Cash is counted at open and close so differences are caught.",
              "يُعدّ النقد عند الفتح والإغلاق لاكتشاف أي فرق.",
            )}
          />
        </section>
      </fieldset>
    </form>
  );
}
