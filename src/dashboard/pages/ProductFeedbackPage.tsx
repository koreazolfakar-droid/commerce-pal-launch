import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime } from "@/dashboard/lib/format";
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Info, RefreshCw } from "lucide-react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { isFeedbackNotReleasedError } from "@/lib/productFeedbackRelease";
import { toast } from "@/dashboard/lib/toast";
import "@/dashboard/styles/settings.css";

type FeedbackState = "pending" | "published" | "hidden";
type FeedbackRow = { id: string; kind: "review" | "question"; rating: number | null; body: string; state: FeedbackState; reply: string | null; moderation_reason: string | null; updated_at: string; product_title: string; reports: number };
const PAGE = 50;

const STATE_LABEL: Record<FeedbackState | "all", { en: string; ar: string }> = {
  pending: { en: "Pending", ar: "بانتظار المراجعة" },
  published: { en: "Published", ar: "منشورة" },
  hidden: { en: "Hidden", ar: "مخفية" },
  all: { en: "All", ar: "الكل" },
};

function FeedbackCard({ item, onSaved }: { item: FeedbackRow; onSaved: () => Promise<unknown> }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const id = useId();
  const [reply, setReply] = useState(item.reply ?? "");
  const [reason, setReason] = useState(item.moderation_reason ?? "");
  const mutation = useMutation({
    mutationFn: async (state: FeedbackState) => {
      const { error } = await looseSupabase.rpc("moderate_product_feedback", { p_id: item.id, p_state: state, p_reply: reply.trim() || null, p_reason: reason.trim() || null });
      if (error) throw new Error("Moderation failed");
    },
    onSuccess: async () => { toast.success(ar ? "تم تحديث الملاحظة." : "Feedback updated."); await onSaved(); },
    onError: () => toast.error(ar ? "تعذّر تحديث الملاحظة." : "Unable to update feedback."),
  });
  const stateDot = item.state === "published" ? "is-ok" : item.state === "hidden" ? "is-danger" : "is-warn";
  const kindLabel =
    item.kind === "review"
      ? `${ar ? "مراجعة موثقة" : "Verified review"} · ${item.rating ?? "—"}/5`
      : ar
        ? "سؤال عن المنتج"
        : "Product question";
  const reportsLabel = ar ? `${item.reports} بلاغ` : `${item.reports} ${item.reports === 1 ? "report" : "reports"}`;
  return (
    <article className="sc-set-feedback" aria-labelledby={`${id}-title`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={`${id}-title`} className="sc-set-row-title min-w-0">{item.product_title}</h3>
          <span className="sc-set-badge">
            <span className={`sc-set-dot ${stateDot}`} aria-hidden="true" />
            {ar ? STATE_LABEL[item.state]?.ar ?? item.state : STATE_LABEL[item.state]?.en ?? item.state}
          </span>
        </div>
        <p className="sc-set-row-meta">
          {kindLabel} · <span className={item.reports ? "font-medium text-foreground" : undefined}>{reportsLabel}</span> ·{" "}
          <time dateTime={item.updated_at}>{formatDateTime(item.updated_at, lang)}</time>
        </p>
        <p className="sc-set-feedback-body">{item.body}</p>
      </div>
      <div className="sc-set-feedback-form">
        <div className="sc-set-field">
          <label htmlFor={`${id}-reply`} className="sc-set-label">{ar ? "رد المتجر" : "Store response"}</label>
          <textarea id={`${id}-reply`} rows={3} maxLength={2000} value={reply} onChange={e => setReply(e.target.value)} className="sc-set-input" />
          <span className="sc-set-help">{ar ? "يظهر للعملاء تحت المراجعة بعد النشر." : "Shown to customers under the review once published."}</span>
        </div>
        <div className="sc-set-field">
          <label htmlFor={`${id}-reason`} className="sc-set-label">{ar ? "سبب الإشراف (مطلوب للإخفاء)" : "Moderation reason (required to hide)"}</label>
          <input id={`${id}-reason`} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="sc-set-input" />
          <span className="sc-set-help">{ar ? "لا يراه العملاء. يُحفظ في سجل الإشراف." : "Not shown to customers. Kept with the moderation record."}</span>
        </div>
        <div className="sc-set-feedback-actions">
          <button type="button" className="sc-set-btn is-primary" disabled={mutation.isPending} onClick={() => mutation.mutate("published")}>
            {item.state === "published" ? (ar ? "حفظ الرد" : "Save response") : ar ? "نشر" : "Publish"}
          </button>
          <button type="button" className="sc-set-btn" disabled={mutation.isPending} onClick={() => mutation.mutate("pending")}>
            {ar ? "إعادة للمراجعة" : "Return to review"}
          </button>
          <button type="button" className="sc-set-btn is-danger" disabled={mutation.isPending || !reason.trim()} onClick={() => mutation.mutate("hidden")}>
            {ar ? "إخفاء" : "Hide"}
          </button>
        </div>
      </div>
    </article>
  );
}

export default function ProductFeedbackPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [filter,setFilter] = useState<FeedbackState | "all">("pending");
  const [page,setPage] = useState(0);
  const client = useQueryClient();
  const query = useQuery({
    queryKey:["dashboard-product-feedback",filter,page],
    // null = the feedback database functions are not installed yet (PGRST202), not an outage.
    queryFn:async ():Promise<FeedbackRow[] | null> => {
      const { data,error } = await looseSupabase.rpc("list_product_feedback_admin",{p_state:filter === "all" ? null : filter,p_offset:page * PAGE});
      if (isFeedbackNotReleasedError(error)) return null;
      if (error) throw new Error("Feedback unavailable");
      return data as FeedbackRow[];
    },
    retry:false,
  });
  const rows = Array.isArray(query.data) ? query.data : [];
  const states = ["pending","published","hidden","all"] as const;
  return <div className="sc-set space-y-4">
    <PageTitle
      eyebrow={ar ? "إدارة المتجر" : "Store management"}
      title={ar ? "المراجعات والأسئلة" : "Reviews & Q&A"}
      description={ar ? "إدارة المراجعات الموثقة والأسئلة والبلاغات. لا تخفِ مراجعة لمجرد أنها سلبية." : "Publish genuine customer feedback, answer questions and review reports. Never hide a review solely because it is negative."}
    />
    <div className="sc-list-panel">
      <ListStatusTabs
        label={ar ? "حالة المراجعات" : "Feedback status"}
        tabs={states.map((state) => ({ value: state, label: ar ? STATE_LABEL[state].ar : STATE_LABEL[state].en }))}
        value={filter}
        onChange={(state) => {setFilter(state);setPage(0);}}
      />
      {query.isPending ? (
        <div>
          <p role="status" className="sr-only">{ar ? "جارٍ تحميل المراجعات…" : "Loading feedback…"}</p>
          <ul className="sc-set-rows" aria-hidden="true">
            {[0, 1, 2].map((row) => (
              <li key={row} className="sc-set-row">
                <div className="sc-set-row-main">
                  <div className="sc-set-skeleton" style={{ width: "35%" }} />
                  <div className="sc-set-skeleton is-short" style={{ width: "70%" }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : query.data === null ? (
        <div className="sc-set-empty" role="status">
          <Info className="sc-set-error-icon" aria-hidden="true" />
          <strong>{ar ? "المراجعات والأسئلة غير مفعّلة بعد" : "Reviews & Q&A aren't switched on yet"}</strong>
          <p>
            {ar
              ? "لا يستطيع العملاء نشر مراجعات أو أسئلة قبل تثبيت تحديث قاعدة بيانات المراجعات. لم يُفقد أي شيء، وستعمل هذه الصفحة بعد تثبيته."
              : "Customers can't post reviews or questions until the reviews database update is installed. Nothing is lost; this page works once it is."}
          </p>
          <button type="button" className="sc-set-btn" onClick={() => void query.refetch()}>
            <RefreshCw aria-hidden="true" />
            {ar ? "تحقق مجدداً" : "Check again"}
          </button>
        </div>
      ) : query.isError ? (
        <div className="sc-set-empty is-error" role="alert">
          <AlertCircle className="sc-set-error-icon" aria-hidden="true" />
          <strong>{ar ? "تعذّر تحميل المراجعات" : "Couldn't load feedback"}</strong>
          <p>
            {ar ? "المراجعات غير متاحة. تحقق من ربط قاعدة البيانات وجلسة لوحة التحكم." : "Feedback is unavailable. Verify the database integration and dashboard session."}
          </p>
          <button type="button" className="sc-set-btn" onClick={() => void query.refetch()}>
            <RefreshCw aria-hidden="true" />
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : rows.length ? (
        <div>{rows.slice(0,PAGE).map(item => <FeedbackCard key={item.id+item.updated_at} item={item} onSaved={() => client.invalidateQueries({queryKey:["dashboard-product-feedback"]})} />)}</div>
      ) : (
        <div className="sc-set-empty">
          <strong>{ar ? "لا توجد ملاحظات في هذه القائمة." : "No feedback in this queue."}</strong>
          <p>
            {filter === "pending"
              ? ar ? "تظهر هنا المراجعات والأسئلة الجديدة لتراجعها قبل النشر." : "New reviews and questions appear here for you to check before they go live."
              : ar ? "اختر حالة أخرى لعرض بقية الملاحظات." : "Pick another status to see the rest."}
          </p>
        </div>
      )}
      <div className="sc-set-footer">
        <span>{ar ? "صفحة" : "Page"} {page + 1}</span>
        <div className="sc-set-pager">
          <button type="button" className="sc-set-btn" disabled={!page} onClick={() => setPage(p => p-1)}>{ar ? "السابق" : "Previous"}</button>
          <button type="button" className="sc-set-btn" disabled={rows.length <= PAGE} onClick={() => setPage(p => p+1)}>{ar ? "التالي" : "Next"}</button>
        </div>
      </div>
    </div>
  </div>;
}
