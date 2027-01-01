import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { SIDE_PANEL_QUERY, useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatShortTime } from "@/dashboard/lib/format";
import { toast } from "@/dashboard/lib/toast";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { isFeedbackNotReleasedError } from "@/lib/productFeedbackRelease";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Flag,
  Info,
  MessageCircleQuestion,
  RefreshCw,
  Star,
} from "lucide-react";
import { useId, useState } from "react";
import "@/dashboard/styles/feedback.css";

type FeedbackState = "pending" | "published" | "hidden";
type FeedbackRow = {
  id: string;
  kind: "review" | "question";
  rating: number | null;
  body: string;
  state: FeedbackState;
  reply: string | null;
  moderation_reason: string | null;
  updated_at: string;
  product_title: string;
  reports: number;
};
const PAGE = 50;
const STATES = ["pending", "published", "hidden", "all"] as const;
type Filter = (typeof STATES)[number];

const STATE_LABEL: Record<Filter, { en: string; ar: string }> = {
  pending: { en: "Pending", ar: "بانتظار المراجعة" },
  published: { en: "Published", ar: "منشورة" },
  hidden: { en: "Hidden", ar: "مخفية" },
  all: { en: "All", ar: "الكل" },
};
const STATE_TONE: Record<FeedbackState, PillTone> = {
  pending: "warn",
  published: "good",
  hidden: "bad",
};

/** Stars of a review, or the mark of a question. */
function Kind({ item, ar }: { item: FeedbackRow; ar: boolean }) {
  if (item.kind === "question")
    return (
      <span className="sc-feedback-kind">
        <MessageCircleQuestion aria-hidden="true" />
        {ar ? "سؤال عن المنتج" : "Product question"}
      </span>
    );
  return (
    <span className="sc-feedback-kind" title={ar ? "مراجعة موثقة" : "Verified review"}>
      <span className="sr-only">
        {ar ? "مراجعة موثقة" : "Verified review"} · {item.rating ?? "—"}/5
      </span>
      <span className="sc-feedback-stars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star key={star} data-on={star <= (item.rating ?? 0) || undefined} />
        ))}
      </span>
    </span>
  );
}

/** The chosen review: its full text, the store's answer and what happens to it. */
function FeedbackEditor({
  item,
  onSaved,
  onDirty,
}: {
  item: FeedbackRow;
  onSaved: () => Promise<unknown>;
  onDirty: (dirty: boolean) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const id = useId();
  const [reply, setReplyText] = useState(item.reply ?? "");
  const [reason, setReasonText] = useState(item.moderation_reason ?? "");
  const mark = (nextReply: string, nextReason: string) =>
    onDirty(nextReply !== (item.reply ?? "") || nextReason !== (item.moderation_reason ?? ""));
  const mutation = useMutation({
    mutationFn: async (state: FeedbackState) => {
      const { error } = await looseSupabase.rpc("moderate_product_feedback", {
        p_id: item.id,
        p_state: state,
        p_reply: reply.trim() || null,
        p_reason: reason.trim() || null,
      });
      if (error) throw new Error("Moderation failed");
    },
    onSuccess: async () => {
      onDirty(false);
      toast.success(ar ? "تم تحديث الملاحظة." : "Feedback updated.");
      await onSaved();
    },
    onError: () => toast.error(ar ? "تعذّر تحديث الملاحظة." : "Unable to update feedback."),
  });
  return (
    <div className="sc-feedback-editor">
      <div className="sc-feedback-about">
        <Kind item={item} ar={ar} />
        <time className="sc-muted" dateTime={item.updated_at}>
          {formatDateTime(item.updated_at, lang)}
        </time>
      </div>
      <p className="sc-feedback-body" dir="auto">
        {item.body}
      </p>
      {item.reports ? (
        <p className="sc-notice" data-tone="bad">
          <Flag aria-hidden="true" />
          <span className="grow">
            {ar
              ? `${item.reports} بلاغ على هالملاحظة`
              : `${item.reports} ${item.reports === 1 ? "report" : "reports"} on this feedback`}
          </span>
        </p>
      ) : null}
      <label className="sc-field-line" htmlFor={`${id}-reply`}>
        <span>{ar ? "رد المتجر" : "Store response"}</span>
        <textarea
          id={`${id}-reply`}
          rows={4}
          maxLength={2000}
          value={reply}
          aria-describedby={`${id}-reply-help`}
          onChange={(event) => {
            setReplyText(event.target.value);
            mark(event.target.value, reason);
          }}
        />
        <small id={`${id}-reply-help`} className="sc-muted">
          {ar
            ? "يظهر للعملاء تحت المراجعة بعد النشر."
            : "Shown to customers under the review once published."}
        </small>
      </label>
      <label className="sc-field-line" htmlFor={`${id}-reason`}>
        <span>{ar ? "سبب الإشراف (مطلوب للإخفاء)" : "Moderation reason (required to hide)"}</span>
        <input
          id={`${id}-reason`}
          maxLength={500}
          value={reason}
          aria-describedby={`${id}-reason-help`}
          onChange={(event) => {
            setReasonText(event.target.value);
            mark(reply, event.target.value);
          }}
        />
        <small id={`${id}-reason-help`} className="sc-muted">
          {ar
            ? "لا يراه العملاء. لا تخفِ مراجعة لمجرد أنها سلبية."
            : "Not shown to customers. Never hide a review only because it is negative."}
        </small>
      </label>
      <div className="sc-feedback-actions">
        <button
          type="button"
          className="sc-btn is-primary is-tall is-wide"
          disabled={mutation.isPending}
          aria-busy={mutation.isPending || undefined}
          onClick={() => mutation.mutate("published")}
        >
          {item.state === "published"
            ? ar
              ? "حفظ الرد"
              : "Save response"
            : ar
              ? "نشر"
              : "Publish"}
        </button>
        <button
          type="button"
          className="sc-btn is-tall"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate("pending")}
        >
          {ar ? "إعادة للمراجعة" : "Return to review"}
        </button>
        <button
          type="button"
          className="sc-btn is-tall is-danger"
          disabled={mutation.isPending || !reason.trim()}
          title={reason.trim() ? undefined : ar ? "اكتب السبب أولاً" : "Write the reason first"}
          onClick={() => mutation.mutate("hidden")}
        >
          {ar ? "إخفاء" : "Hide"}
        </button>
      </div>
    </div>
  );
}

export default function ProductFeedbackPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [filter, setFilter] = useDashboardQueryState<Filter>("status", "pending", [...STATES]);
  const [pageNumber, setPageNumber] = useDashboardQueryState<number>("page", 1);
  const page = Math.max(0, pageNumber - 1);
  const [picked, setPicked] = useState("");
  /** The review being answered. It stays open as it is while the list behind it refreshes. */
  const [answering, setAnswering] = useState<FeedbackRow | null>(null);
  const dirty = answering !== null;
  useDashboardUnsavedChanges(dirty);
  const wide = useMediaQuery(SIDE_PANEL_QUERY);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["dashboard-product-feedback", filter, page],
    // null = the feedback database functions are not installed yet (PGRST202), not an outage.
    queryFn: async (): Promise<FeedbackRow[] | null> => {
      const { data, error } = await looseSupabase.rpc("list_product_feedback_admin", {
        p_state: filter === "all" ? null : filter,
        p_offset: page * PAGE,
      });
      if (isFeedbackNotReleasedError(error)) return null;
      if (error) throw new Error("Feedback unavailable");
      return data as FeedbackRow[];
    },
    retry: false,
  });
  const rows = Array.isArray(query.data) ? query.data : [];
  const shown = rows.slice(0, PAGE);
  // Beside the list there is always one open; on smaller screens a press opens it.
  const selected =
    answering ?? shown.find((item) => item.id === picked) ?? (wide ? shown[0] : undefined);
  /** A typed answer is never dropped without asking. */
  const leave = (then: () => void) => {
    if (dirty && !window.confirm(t("Discard unsaved changes?"))) return;
    setAnswering(null);
    then();
  };
  const move = (state: Filter, next: number) =>
    leave(() => {
      setPicked("");
      setFilter(state);
      setPageNumber(next);
    });
  const editor = selected ? (
    <FeedbackEditor
      key={selected.id + selected.updated_at}
      item={selected}
      onDirty={(typed) => {
        setPicked(selected.id);
        setAnswering(typed ? selected : null);
      }}
      onSaved={async () => {
        if (!wide) setPicked("");
        await client.invalidateQueries({ queryKey: ["dashboard-product-feedback"] });
      }}
    />
  ) : null;
  return (
    <div className="sc-page sc-feedback">
      <header className="dashboard-page-header">
        <PageTitle
          eyebrow={ar ? "إدارة المتجر" : "Store management"}
          title={ar ? "المراجعات والأسئلة" : "Reviews & Q&A"}
          description={
            ar
              ? "إدارة المراجعات الموثقة والأسئلة والبلاغات. لا تخفِ مراجعة لمجرد أنها سلبية."
              : "Publish genuine customer feedback, answer questions and review reports. Never hide a review solely because it is negative."
          }
        />
      </header>
      <div className="sc-tabs-row">
        <ListStatusTabs
          label={ar ? "حالة المراجعات" : "Feedback status"}
          tabs={STATES.map((state) => ({
            value: state,
            label: ar ? STATE_LABEL[state].ar : STATE_LABEL[state].en,
          }))}
          value={filter}
          onChange={(state) => move(state, 1)}
        />
      </div>
      {query.isPending ? (
        <div className="sc-box sc-table-box">
          <p role="status" className="sr-only">
            {ar ? "جارٍ تحميل المراجعات…" : "Loading feedback…"}
          </p>
          <ul className="sc-feedback-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((row) => (
              <li key={row} className="animate-pulse">
                <span />
                <span />
              </li>
            ))}
          </ul>
        </div>
      ) : !query.isError && query.data === null ? (
        <div className="sc-box sc-empty" role="status">
          <Info aria-hidden="true" />
          <strong>
            {ar ? "المراجعات والأسئلة غير مفعّلة بعد" : "Reviews & Q&A aren't switched on yet"}
          </strong>
          <p>
            {ar
              ? "لا يستطيع العملاء نشر مراجعات أو أسئلة قبل تثبيت تحديث قاعدة بيانات المراجعات. لم يُفقد أي شيء، وستعمل هذه الصفحة بعد تثبيته."
              : "Customers can't post reviews or questions until the reviews database update is installed. Nothing is lost; this page works once it is."}
          </p>
          <button
            type="button"
            className="sc-btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw aria-hidden="true" />
            {ar ? "تحقق مجدداً" : "Check again"}
          </button>
        </div>
      ) : !shown.length && !answering && query.isError ? (
        <div className="sc-box sc-empty" role="alert">
          <AlertCircle className="sc-bad" aria-hidden="true" />
          <strong>{ar ? "تعذّر تحميل المراجعات" : "Couldn't load feedback"}</strong>
          <p>
            {ar
              ? "المراجعات غير متاحة. تحقق من ربط قاعدة البيانات وجلسة لوحة التحكم."
              : "Feedback is unavailable. Verify the database integration and dashboard session."}
          </p>
          <button
            type="button"
            className="sc-btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw aria-hidden="true" />
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : shown.length || answering ? (
        <>
          {query.isError ? (
            <div className="sc-notice" data-tone="bad" role="alert">
              <span className="grow">
                {ar ? "ما قدرنا نحدّث القائمة." : "The list could not be refreshed."}
              </span>
              <button type="button" className="sc-btn" onClick={() => void query.refetch()}>
                {ar ? "إعادة المحاولة" : "Retry"}
              </button>
            </div>
          ) : null}
          <div className={`sc-split${wide && selected ? " has-side" : ""}`}>
            <ul className="sc-box sc-feedback-list">
              {shown.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={wide ? item.id === selected?.id : undefined}
                    aria-haspopup={wide ? undefined : "dialog"}
                    onClick={() => {
                      if (item.id !== selected?.id) leave(() => setPicked(item.id));
                    }}
                  >
                    <span className="sc-feedback-line">
                      <span className="grow sc-feedback-name" dir="auto">
                        {item.product_title}
                      </span>
                      <time className="sc-muted" dateTime={item.updated_at}>
                        {formatShortTime(item.updated_at, lang)}
                      </time>
                    </span>
                    <span className="sc-feedback-text" dir="auto">
                      {item.body}
                    </span>
                    <span className="sc-feedback-line">
                      <Kind item={item} ar={ar} />
                      <Pill tone={STATE_TONE[item.state] ?? "neutral"}>
                        {STATE_LABEL[item.state]?.[ar ? "ar" : "en"] ?? item.state}
                      </Pill>
                      {item.reports ? (
                        <Pill tone="bad">
                          {ar
                            ? `${item.reports} بلاغ`
                            : `${item.reports} ${item.reports === 1 ? "report" : "reports"}`}
                        </Pill>
                      ) : null}
                      {item.reply ? (
                        <span className="sc-muted">{ar ? "رد المتجر موجود" : "Answered"}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {wide && selected ? (
              <aside className="sc-box sc-side" aria-labelledby="feedback-side-title">
                <div className="sc-side-head">
                  <h2 id="feedback-side-title" className="sc-side-title grow" dir="auto">
                    {selected.product_title}
                  </h2>
                  <Pill tone={STATE_TONE[selected.state] ?? "neutral"}>
                    {STATE_LABEL[selected.state]?.[ar ? "ar" : "en"] ?? selected.state}
                  </Pill>
                </div>
                {editor}
              </aside>
            ) : null}
          </div>
        </>
      ) : (
        <div className="sc-box sc-empty">
          <Star aria-hidden="true" />
          <strong>{ar ? "لا توجد ملاحظات في هذه القائمة." : "No feedback in this queue."}</strong>
          <p>
            {filter === "pending"
              ? ar
                ? "تظهر هنا المراجعات والأسئلة الجديدة لتراجعها قبل النشر."
                : "New reviews and questions appear here for you to check before they go live."
              : ar
                ? "اختر حالة أخرى لعرض بقية الملاحظات."
                : "Pick another status to see the rest."}
          </p>
        </div>
      )}
      {page || rows.length > PAGE ? (
        <div className="sc-foot">
          <span>
            {ar ? "صفحة" : "Page"} {page + 1}
          </span>
          <div className="sc-foot-end">
            <button
              type="button"
              className="sc-btn"
              disabled={!page}
              onClick={() => move(filter, page)}
            >
              <ChevronLeft className="rtl:rotate-180" aria-hidden="true" />
              {ar ? "السابق" : "Previous"}
            </button>
            <button
              type="button"
              className="sc-btn"
              disabled={rows.length <= PAGE}
              onClick={() => move(filter, page + 2)}
            >
              {ar ? "التالي" : "Next"}
              <ChevronRight className="rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
      {!wide && selected ? (
        <Dialog
          title={selected.product_title}
          subtitle={STATE_LABEL[selected.state]?.[ar ? "ar" : "en"] ?? selected.state}
          typed={dirty}
          onClose={() => leave(() => setPicked(""))}
        >
          {editor}
        </Dialog>
      ) : null}
    </div>
  );
}
