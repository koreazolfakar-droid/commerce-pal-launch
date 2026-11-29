import { looseSupabase } from "@/integrations/supabase/looseClient";

export type SupportMessage = { id: string; customer_id: string; sender: "customer" | "support"; body: string; created_at: string };
export type SupportConversation = Omit<SupportMessage, "id">;
export const SUPPORT_PAGE_SIZE = 50;
export const SUPPORT_MAX_LENGTH = 2000;

export async function loadSupportMessages(customerId: string, page = 0): Promise<SupportMessage[]> {
  const offset = Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE;
  const { data, error } = await looseSupabase.from("store_support_messages")
    .select("id,customer_id,sender,body,created_at").eq("customer_id", customerId)
    .order("created_at", { ascending: false }).order("id", { ascending: false })
    .range(offset, offset + SUPPORT_PAGE_SIZE - 1);
  if (error) throw new Error(error.message);
  return ((data ?? []) as SupportMessage[]).reverse();
}

export async function sendSupportMessage(customerId: string, sender: SupportMessage["sender"], message: string): Promise<void> {
  const body = message.trim();
  if (!body || body.length > SUPPORT_MAX_LENGTH) throw new Error("Invalid message length.");
  const { error } = await looseSupabase.from("store_support_messages").insert({ customer_id: customerId, sender, body });
  if (error) throw new Error(error.message);
}

export async function loadSupportInbox(page = 0): Promise<{ conversations: SupportConversation[]; hasMore: boolean }> {
  const { data, error } = await looseSupabase.rpc("list_store_support_inbox", { p_offset: Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as SupportConversation[];
  return { conversations: rows.slice(0, SUPPORT_PAGE_SIZE), hasMore: rows.length > SUPPORT_PAGE_SIZE };
}
