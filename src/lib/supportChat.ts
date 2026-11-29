import { looseSupabase } from "@/integrations/supabase/looseClient";

export type SupportMessage = { id: string; customer_id: string; sender: "customer" | "support"; body: string; created_at: string };
export type SupportConversation = Omit<SupportMessage, "id">;
export const SUPPORT_PAGE_SIZE = 50;
export const SUPPORT_MAX_LENGTH = 2000;
// Keep the encrypted RPC boundary; poll only while a chat or inbox is mounted.
export const SUPPORT_THREAD_REFRESH_MS = 2000;
export const SUPPORT_INBOX_REFRESH_MS = 3000;
export const SUPPORT_ERROR_REFRESH_MS = 10000;

export async function loadSupportMessages(customerId: string, page = 0): Promise<SupportMessage[]> {
  const offset = Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE;
  const { data, error } = await looseSupabase.rpc("read_store_support_messages", { p_customer_id: customerId, p_offset: offset });
  if (error) throw new Error(error.message);
  return ((data ?? []) as SupportMessage[]).reverse();
}

export async function sendSupportMessage(customerId: string, sender: SupportMessage["sender"], message: string): Promise<void> {
  const body = message.trim();
  if (!body || body.length > SUPPORT_MAX_LENGTH) throw new Error("Invalid message length.");
  const { error } = await looseSupabase.rpc("send_store_support_message", { p_customer_id: customerId, p_sender: sender, p_body: body });
  if (error) throw new Error(error.message);
}

export async function loadSupportInbox(page = 0): Promise<{ conversations: SupportConversation[]; hasMore: boolean }> {
  const { data, error } = await looseSupabase.rpc("list_store_support_inbox", { p_offset: Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as SupportConversation[];
  return { conversations: rows.slice(0, SUPPORT_PAGE_SIZE), hasMore: rows.length > SUPPORT_PAGE_SIZE };
}

export type SupportCustomerProfile = { customer_id: string; full_name: string; phone: string; email: string; phone_verified: boolean; google_account: boolean; avatar_url: string; order_count: number; account_created_at: string };
export async function loadSupportCustomerProfiles(ids: string[]): Promise<SupportCustomerProfile[]> {
  if (!ids.length) return [];
  const { data, error } = await looseSupabase.rpc("support_customer_profiles", { p_customer_ids: [...new Set(ids)].slice(0, 50) });
  if (error) throw new Error(error.message);
  return (data ?? []) as SupportCustomerProfile[];
}
