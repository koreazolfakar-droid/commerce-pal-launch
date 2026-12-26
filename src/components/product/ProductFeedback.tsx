import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Star, BadgeCheck, ThumbsUp, Flag } from "lucide-react";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { isStorefrontFeedbackKnownUnreleased, rememberStorefrontFeedbackUnreleased } from "@/lib/productFeedbackRelease";

type Kind = "review" | "question";
type Item = { id: string; rating: number | null; body: string; reply: string | null; created_at: string; helpful: number; voted: boolean };
type Feedback = { count: number; average: number | null; histogram: number[]; eligible: boolean; own: { rating: number; body: string; state: string } | null; items: Item[] };
const PAGE = 20;
const FEEDBACK_NOT_RELEASED = "PGRST202";

export default function ProductFeedback({ productId, language }: { productId: string; language: string }) {
  const ar = language === "ar";
  const t = (en: string, arabic: string) => ar ? arabic : en;
  const { user, loading, openAuth } = useCustomerAuth();
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind>("review");
  const [filter, setFilter] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const key = ["product-feedback", productId, user?.id ?? "guest", kind, filter, page];
  const query = useQuery({
    queryKey: key, enabled: !loading,
    queryFn: async (): Promise<Feedback | null> => {
      // Already learned in this page session that feedback is not released: skip the request.
      if (isStorefrontFeedbackKnownUnreleased()) return null;
      const { data, error } = await looseSupabase.rpc("read_product_feedback", { p_product_id: productId, p_kind: kind, p_rating: kind === "review" ? filter : null, p_offset: page * PAGE });
      // PGRST202: the reviews database functions are not released yet (supabase/drafts/product_feedback.sql), so the section stays hidden.
      if (error?.code === FEEDBACK_NOT_RELEASED) {
        rememberStorefrontFeedbackUnreleased();
        return null;
      }
      if (error) throw new Error("Feedback unavailable");
      return data as Feedback;
    },
    retry: false, staleTime: 30_000,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ["product-feedback", productId] });
  const submit = useMutation({
    mutationFn: async () => {
      const { error } = await looseSupabase.rpc("submit_product_feedback", { p_product_id: productId, p_kind: kind, p_rating: kind === "review" ? rating : null, p_body: body.trim() });
      if (error) throw new Error("Submission failed");
    },
    onSuccess: async () => {
      setBody(""); setEditing(false); setNotice(t("Submitted for moderation.", "تم الإرسال للمراجعة."));
      await refresh();
    },
    onError: () => toast.error(t("Unable to submit. Please try again later.", "تعذر الإرسال. حاول مجدداً لاحقاً.")),
  });
  const react = useMutation({
    mutationFn: async ({ id, action, reason }: { id: string; action: string; reason?: string }) => {
      const { error } = await looseSupabase.rpc("react_product_feedback", { p_id: id, p_action: action, p_reason: reason ?? null });
      if (error) throw new Error("Action failed");
    },
    onSuccess: async (_data, variables) => { if (variables.action === "report") toast.success(t("Report received.", "تم استلام البلاغ.")); await refresh(); },
    onError: () => toast.error(t("Unable to complete this action.", "تعذر تنفيذ العملية.")),
  });
  const data = query.data;
  const canWrite = kind === "question" || data?.eligible;
  const switchKind = (next: Kind) => { setKind(next); setFilter(null); setPage(0); setBody(""); setEditing(false); setNotice(""); };
  const loginOr = (action: () => void) => user ? action() : openAuth();
  // Hidden while unreleased; also skips the brief "Loading feedback…" on later product views.
  if (data === null || isStorefrontFeedbackKnownUnreleased()) return null;
  return (
    <section id="product-feedback" aria-labelledby="feedback-heading" className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <h2 id="feedback-heading" className="text-xl font-semibold">{t("Customer reviews & questions", "مراجعات العملاء والأسئلة")}</h2>
      <div className="flex flex-wrap gap-2" aria-label={t("Feedback type", "نوع المشاركة")}>
        <Button variant={kind === "review" ? "default" : "outline"} onClick={() => switchKind("review")} disabled={submit.isPending}>{t("Reviews", "المراجعات")}</Button>
        <Button variant={kind === "question" ? "default" : "outline"} onClick={() => switchKind("question")} disabled={submit.isPending}>{t("Questions & answers", "الأسئلة والأجوبة")}</Button>
      </div>
      {loading || query.isPending ? <p role="status" className="text-sm text-muted-foreground">{t("Loading feedback…", "جارٍ التحميل…")}</p> : query.isError || !data ? <div className="space-y-2"><p role="status" className="text-sm text-muted-foreground">{t("Feedback is temporarily unavailable.", "المراجعات غير متاحة مؤقتاً.")}</p><Button variant="outline" onClick={() => void query.refetch()}>{t("Retry", "إعادة المحاولة")}</Button></div> : <>
        {kind === "review" && <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
          <div className="space-y-2">
            <p className="text-3xl font-semibold tabular-nums">{data.average === null ? "—" : data.average.toFixed(1)}<span className="text-base text-muted-foreground"> / 5</span></p>
            <p className="text-sm text-muted-foreground">{data.count} {t("verified reviews", "مراجعة موثقة")}</p>
            <Button variant="outline" size="sm" onClick={() => { setFilter(null); setPage(0); }}>{t("All ratings", "كل التقييمات")}</Button>
          </div>
          <div className="space-y-1">
            {[5,4,3,2,1].map(n => <button key={n} type="button" aria-pressed={filter === n} onClick={() => { setFilter(n); setPage(0); }} className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-sm hover:bg-muted focus-visible:outline-2">
              <span className="flex w-8 items-center gap-1">{n}<Star className="size-3 fill-amber-400 text-amber-500" /></span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-amber-400" style={{width: (data.count ? (data.histogram[n-1] ?? 0) / data.count * 100 : 0) + "%"}} /></span>
              <span className="w-8 text-end tabular-nums">{data.histogram[n-1] ?? 0}</span>
            </button>)}
          </div>
        </div>}
        <div className="space-y-3 border-y border-border py-4">
          {!user ? <Button onClick={openAuth}>{t("Sign in to participate", "سجّل الدخول للمشاركة")}</Button> : !canWrite ? <p className="text-sm text-muted-foreground">{t("Only customers who received this product can review it.", "يمكن تقييم المنتج بعد استلامه فقط.")}</p> : !editing ? <Button onClick={() => { setEditing(true); setNotice(""); if (kind === "review" && data.own) { setRating(data.own.rating); setBody(data.own.body); } else { setRating(5); setBody(""); } }}>{kind === "question" ? t("Ask a question", "اطرح سؤالاً") : data.own ? t("Edit your review", "عدّل مراجعتك") : t("Write a review", "اكتب مراجعة")}</Button> : <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (body.trim() && !submit.isPending) submit.mutate(); }}>
            {kind === "review" && <fieldset><legend className="text-sm font-medium">{t("Your rating", "تقييمك")}</legend><div className="flex gap-1">{[1,2,3,4,5].map(n => <button type="button" key={n} aria-label={t(n + " stars", n + " نجوم")} aria-pressed={rating === n} onClick={() => setRating(n)} className="grid size-11 place-items-center rounded-md focus-visible:outline-2"><Star className={"size-6 " + (n <= rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} /></button>)}</div></fieldset>}
            <label className="block text-sm font-medium" htmlFor="product-feedback-body">{kind === "review" ? t("Your experience", "تجربتك") : t("Your question", "سؤالك")}</label>
            <textarea id="product-feedback-body" rows={4} required maxLength={2000} value={body} onChange={e => setBody(e.target.value)} className="w-full rounded-lg border border-border bg-background p-3 text-sm" />
            <p className="text-xs text-muted-foreground">{t("Do not include personal information. All submissions are moderated.", "لا تدرج معلومات شخصية. تتم مراجعة المشاركات قبل نشرها.")}</p>
            <div className="flex gap-2"><Button type="submit" disabled={!body.trim() || submit.isPending}>{t("Submit", "إرسال")}</Button><Button type="button" variant="outline" disabled={submit.isPending} onClick={() => setEditing(false)}>{t("Cancel", "إلغاء")}</Button></div>
          </form>}
          {notice && <p role="status" className="text-sm">{notice}</p>}
          {kind === "review" && data.own && data.own.state !== "published" && <p className="text-sm text-muted-foreground">{data.own.state === "pending" ? t("Your review is awaiting moderation.", "مراجعتك بانتظار المراجعة.") : t("Your review is not publicly visible.", "مراجعتك غير منشورة.")}</p>}
        </div>
        {!data.items.length ? <p className="text-sm text-muted-foreground">{kind === "review" ? t("No published reviews for this selection.", "لا توجد مراجعات منشورة لهذا الاختيار.") : t("No published questions yet.", "لا توجد أسئلة منشورة بعد.")}</p> : data.items.slice(0,PAGE).map(item => <article key={item.id} className="space-y-2 border-b border-border pb-4">
          {item.rating !== null && <><p className="flex items-center gap-1" aria-label={item.rating + "/5"}>{Array.from({length: 5}, (_,i) => <Star key={i} aria-hidden className={"size-4 " + (i < (item.rating ?? 0) ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} />)}</p><p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400"><BadgeCheck className="size-4" />{t("Verified purchase", "شراء موثّق")}</p></>}
          <time className="text-xs text-muted-foreground" dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString(ar ? "ar" : "en")}</time>
          <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>
          {item.reply && <div className="rounded-lg bg-muted p-3 text-sm"><p className="font-semibold">{t("Space Call response", "رد Space Call")}</p><p className="mt-1 whitespace-pre-wrap break-words">{item.reply}</p></div>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="ghost" aria-pressed={item.voted} disabled={react.isPending} onClick={() => loginOr(() => react.mutate({id:item.id,action:item.voted ? "unvote" : "vote"}))}><ThumbsUp className="size-4" /> {t("Helpful", "مفيد")} ({item.helpful})</Button><Button size="sm" variant="ghost" disabled={react.isPending} onClick={() => loginOr(() => { if (window.confirm(t("Report this content for moderation?", "إبلاغ الإدارة عن هذا المحتوى؟"))) react.mutate({id:item.id,action:"report",reason:"other"}); })}><Flag className="size-4" />{t("Report", "إبلاغ")}</Button></div>
        </article>)}
        <div className="flex justify-between"><Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p-1)}>{t("Previous", "السابق")}</Button><Button variant="outline" disabled={data.items.length <= PAGE} onClick={() => setPage(p => p+1)}>{t("Next", "التالي")}</Button></div>
      </>}
    </section>
  );
}
