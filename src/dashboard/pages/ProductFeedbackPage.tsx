import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { toast } from "sonner";

type FeedbackState = "pending" | "published" | "hidden";
type FeedbackRow = { id: string; kind: "review" | "question"; rating: number | null; body: string; state: FeedbackState; reply: string | null; moderation_reason: string | null; updated_at: string; product_title: string; reports: number };
const PAGE = 50;

function FeedbackCard({ item, onSaved }: { item: FeedbackRow; onSaved: () => Promise<unknown> }) {
  const [reply, setReply] = useState(item.reply ?? "");
  const [reason, setReason] = useState(item.moderation_reason ?? "");
  const mutation = useMutation({
    mutationFn: async (state: FeedbackState) => {
      const { error } = await looseSupabase.rpc("moderate_product_feedback", { p_id: item.id, p_state: state, p_reply: reply.trim() || null, p_reason: reason.trim() || null });
      if (error) throw new Error("Moderation failed");
    },
    onSuccess: async () => { toast.success("Feedback updated."); await onSaved(); },
    onError: () => toast.error("Unable to update feedback."),
  });
  return <article className="space-y-3 rounded-xl border border-border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{item.product_title}</h3><span className="rounded-full bg-muted px-2 py-1 text-xs capitalize">{item.state}</span></div>
    <p className="text-xs text-muted-foreground">{item.kind === "review" ? "Verified review · " + item.rating + "/5" : "Product question"} · {item.reports} reports</p>
    <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>
    <label className="block space-y-1 text-sm"><span>Store response</span><textarea rows={3} maxLength={2000} value={reply} onChange={e => setReply(e.target.value)} className="block w-full rounded-lg border border-border bg-background p-2" /></label>
    <label className="block space-y-1 text-sm"><span>Moderation reason (required to hide)</span><input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} className="block w-full rounded-lg border border-border bg-background p-2" /></label>
    <div className="flex flex-wrap gap-2">
      <Button disabled={mutation.isPending} onClick={() => mutation.mutate("published")}>{item.state === "published" ? "Save response" : "Publish"}</Button>
      <Button variant="outline" disabled={mutation.isPending} onClick={() => mutation.mutate("pending")}>Return to review</Button>
      <Button variant="destructive" disabled={mutation.isPending || !reason.trim()} onClick={() => mutation.mutate("hidden")}>Hide</Button>
    </div>
  </article>;
}

export default function ProductFeedbackPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [filter,setFilter] = useState<FeedbackState | "all">("pending");
  const [page,setPage] = useState(0);
  const client = useQueryClient();
  const query = useQuery({
    queryKey:["dashboard-product-feedback",filter,page],
    queryFn:async ():Promise<FeedbackRow[]> => {
      const { data,error } = await looseSupabase.rpc("list_product_feedback_admin",{p_state:filter === "all" ? null : filter,p_offset:page * PAGE});
      if (error) throw new Error("Feedback unavailable");
      return data as FeedbackRow[];
    },
    retry:false,
  });
  const rows=query.data ?? [];
  return <div className="space-y-4">
    <PageTitle
      eyebrow={ar ? "إدارة المتجر" : "Store management"}
      title={ar ? "المراجعات والأسئلة" : "Reviews & Q&A"}
      description={ar ? "إدارة المراجعات الموثقة والأسئلة والبلاغات. لا تخفِ مراجعة لمجرد أنها سلبية." : "Publish genuine customer feedback, answer questions and review reports. Never hide a review solely because it is negative."}
    />
    <div className="flex flex-wrap gap-2">{(["pending","published","hidden","all"] as const).map(state => <Button key={state} variant={filter === state ? "default" : "outline"} className="capitalize" onClick={() => {setFilter(state);setPage(0);}}>{state}</Button>)}</div>
    {query.isPending ? <p role="status">Loading feedback…</p> : query.isError ? <div className="space-y-2"><p role="alert">Feedback is unavailable. Verify the database integration and dashboard session.</p><Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></div> : rows.length ? <div className="grid gap-4 xl:grid-cols-2">{rows.slice(0,PAGE).map(item => <FeedbackCard key={item.id+item.updated_at} item={item} onSaved={() => client.invalidateQueries({queryKey:["dashboard-product-feedback"]})} />)}</div> : <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No feedback in this queue.</p>}
    <div className="flex justify-between"><Button variant="outline" disabled={!page} onClick={() => setPage(p => p-1)}>Previous</Button><Button variant="outline" disabled={rows.length <= PAGE} onClick={() => setPage(p => p+1)}>Next</Button></div>
  </div>;
}
