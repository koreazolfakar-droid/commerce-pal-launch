import { callPiiGateway, phoneSearchDigits, phoneSearchTokens } from "@/lib/piiGateway";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import type { StoreProduct } from "@/lib/storeTypes";
import type { SupportOutboxEntry } from "./supportOutbox";

export type SupportProductContext = {
  product_id: string; variant_id: string | null; handle: string; title: string; title_ar?: string | null;
  image?: string | null; price: number; compare_at?: number | null; currency: string; variant?: string | null;
  options: Record<string, unknown>; available: boolean; brand?: string | null; category?: string | null;
};
export type SupportVariant = StoreProduct["node"]["variants"]["edges"][number]["node"];
export function supportProductPreview(product: StoreProduct, variant?: SupportVariant): SupportProductContext {
  const node = product.node;
  return {
    product_id: node.id, variant_id: variant?.id ?? null, handle: node.handle, title: node.title,
    title_ar: node.titleAr, image: variant?.image?.url ?? node.images.edges[0]?.node.url,
    price: Number(variant?.price.amount ?? node.priceRange.minVariantPrice.amount),
    compare_at: variant?.compareAtPrice ? Number(variant.compareAtPrice.amount) : null,
    currency: variant?.price.currencyCode ?? node.priceRange.minVariantPrice.currencyCode,
    variant: variant?.title, options: Object.fromEntries((variant?.selectedOptions ?? []).map(o => [o.name, o.value])),
    available: variant?.availableForSale ?? Boolean(node.availableForSale), brand: node.vendor, category: node.categoryName,
  };
}
export function supportProductPath(handle: string) { return "/product/" + encodeURIComponent(handle); }
export function supportProductTitle(product: SupportProductContext, ar: boolean) { return (ar && product.title_ar) || product.title; }


export type SupportMessage = {
  id: string; customer_id: string; sender: "customer" | "support"; body: string; created_at: string;
  product_context?: SupportProductContext | null;
  reply_to_message_id?: string | null;
  reply_preview?: SupportReplyPreview | null;
  client_request_id?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
};
export type SupportReplyPreview = {
  sender: SupportMessage["sender"];
  body: string;
  product_title: string | null;
  product_title_ar: string | null;
};
export type SupportConversation = Omit<SupportMessage, "id">;
export const SUPPORT_PAGE_SIZE = 50;
export const SUPPORT_MAX_LENGTH = 2000;
// Keep the encrypted RPC boundary; poll only while a chat or inbox is mounted.
export const SUPPORT_THREAD_REFRESH_MS = 2000;
export const SUPPORT_INBOX_REFRESH_MS = 3000;
export const SUPPORT_ERROR_REFRESH_MS = 10000;

export async function loadSupportMessages(customerId: string, page = 0, signal?: AbortSignal): Promise<SupportMessage[]> {
  const offset = Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE;
  const query = looseSupabase.rpc("read_store_support_messages_v2", { p_customer_id: customerId, p_offset: offset });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message);
  return ((data ?? []) as SupportMessage[]).reverse();
}

export type SupportHistoryCursor = { direction: "older" | "newer" | "around"; id: string };
export type SupportThreadPage = {
  messages: SupportMessage[];
  structured: boolean;
  media_available?: boolean;
  has_older: boolean;
  has_newer: boolean;
};
export const EMPTY_SUPPORT_MESSAGES: SupportMessage[] = [];
let legacyThreadUntil = 0;

export async function loadSupportThread(customerId: string, page: number, cursor: SupportHistoryCursor | null, signal?: AbortSignal): Promise<SupportThreadPage> {
  if (cursor || Date.now() >= legacyThreadUntil) {
    const query = looseSupabase.rpc("read_store_support_thread", {
      p_customer_id: customerId,
      p_direction: cursor?.direction ?? "latest",
      p_anchor_id: cursor?.id ?? null,
    });
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    if (error && error.code !== "PGRST202") throw new Error(error.message);
    if (data != null) {
      // An older-page request can be in flight while the flag changes.
      if (page === 0 || cursor) return { ...(data as Omit<SupportThreadPage, "structured">), structured: true };
    } else {
      legacyThreadUntil = Date.now() + 30_000;
    }
  }
  const messages = await loadSupportMessages(customerId, page, signal);
  return { messages, structured: false, has_older: messages.length === SUPPORT_PAGE_SIZE, has_newer: page > 0 };
}

export class SupportOutboxError extends Error {
  constructor(readonly retryable: boolean) { super("Support message could not be sent"); }
}

export async function sendSupportThreadMessage(customerId: string, sender: SupportMessage["sender"], viewerId: string, entry: SupportOutboxEntry): Promise<{ id: string; created_at: string }> {
  const body = entry.body.trim();
  if (!body || body.length > SUPPORT_MAX_LENGTH) throw new SupportOutboxError(false);
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 15_000);
  const send = (productId: string | null, variantId: string | null) => looseSupabase.rpc("send_store_support_thread_message", {
    p_customer_id: customerId,
    p_sender: sender,
    p_body: body,
    p_viewer_id: viewerId,
    p_request_id: entry.requestId,
    p_reply_to_id: entry.replyId,
    p_product_id: productId,
    p_variant_id: variantId,
  }).abortSignal(abort.signal);
  try {
    let result = await send(entry.productId, entry.variantId);
    // Purchased items can be discussed after the product has left the catalog.
    if (entry.productId && entry.allowTextFallback && result.error?.code === "22023" &&
      result.error.message.includes("Product or variant unavailable")) {
      result = await send(null, null);
    }
    if (!result.error && result.data?.id && result.data?.created_at) return result.data;
    throw new SupportOutboxError(
      [0, 408, 502, 503, 504].includes(result.status) || ["40001", "40P01", "55P03"].includes(result.error?.code)
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendSupportMessage(customerId: string, sender: SupportMessage["sender"], message: string, product?: SupportProductContext | null): Promise<void> {
  const body = message.trim();
  if (!body || body.length > SUPPORT_MAX_LENGTH) throw new Error("Invalid message length.");
  const { error } = product
    ? await looseSupabase.rpc("send_store_support_product", { p_customer_id: customerId, p_sender: sender, p_body: body, p_product_id: product.product_id, p_variant_id: product.variant_id })
    : await looseSupabase.rpc("send_store_support_message", { p_customer_id: customerId, p_sender: sender, p_body: body });
  if (error) throw new Error(error.message);
}

export type SupportInboxFilter = "all" | "needs_reply" | "unread" | "open" | "closed" | "archived" | "blocked" | "pinned" | "vip";
export type SupportInboxCategory = "" | "product" | "order" | "delivery" | "complaint" | "warranty" | "vip";
export type SupportInboxRow = SupportConversation & { pinned?: boolean; archived?: boolean; category?: SupportInboxCategory; closed?: boolean; blocked?: boolean; unread_count?: number; product_inquiry?: boolean };
export type SupportInboxPreferences = { pinned: boolean; archived: boolean; category: SupportInboxCategory; note: string };
export async function loadSupportInbox(page = 0, filter: SupportInboxFilter = "all", search = "", signal?: AbortSignal): Promise<{ conversations: SupportInboxRow[]; hasMore: boolean; enhanced: boolean }> {
  const offset = Math.max(0, Math.floor(page)) * SUPPORT_PAGE_SIZE;
  // Customer phones are encrypted: a phone-like search is sent as keyed
  // blind-index tokens for an exact match, never as the phone itself.
  const phoneTokens = phoneSearchDigits(search) ? await phoneSearchTokens(search).catch(() => [] as string[]) : [];
  const term = phoneTokens.length ? phoneTokens.slice(0, 4).join(",") : search.trim().slice(0,100);
  const request = looseSupabase.rpc("support_inbox_v2", { p_offset: offset, p_filter: filter, p_search: term });
  const result = await (signal ? request.abortSignal(signal) : request);
  if (!result.error) {
    const rows = (result.data ?? []) as SupportInboxRow[];
    return { conversations: rows.slice(0, SUPPORT_PAGE_SIZE), hasMore: rows.length > SUPPORT_PAGE_SIZE, enhanced: true };
  }
  // Only fall back when the additive migration has not been applied. Never hide
  // an authorization, query or connectivity failure behind the old endpoint.
  if (result.error.code !== "PGRST202") throw new Error(result.error.message);
  const fallback = looseSupabase.rpc("list_store_support_inbox", { p_offset: offset });
  const { data, error } = await (signal ? fallback.abortSignal(signal) : fallback);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as SupportInboxRow[];
  return { conversations: rows.slice(0, SUPPORT_PAGE_SIZE), hasMore: rows.length > SUPPORT_PAGE_SIZE, enhanced: false };
}

export async function supportInboxAction(customerId: string, action: "read" | "pin" | "archive" | "category" | "note" | "mark_read" | "mark_all_read" | "mark_unread", value: string | null = null): Promise<SupportInboxPreferences | null> {
  const { data, error } = await looseSupabase.rpc("support_inbox_action", { p_customer_id: customerId, p_action: action, p_value: value });
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error(error.message);
  return data as SupportInboxPreferences;
}
export async function loadSupportUnreadCount(): Promise<number | null> {
  const { data, error } = await looseSupabase.rpc("support_inbox_unread");
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error(error.message);
  return Math.max(0, Number(data) || 0);
}

export type SupportCustomerProfile = { customer_id: string; full_name: string; phone: string; email: string; phone_verified: boolean; google_account: boolean; avatar_url: string; order_count: number; account_created_at: string };
export async function loadSupportCustomerProfiles(ids: string[]): Promise<SupportCustomerProfile[]> {
  if (!ids.length) return [];
  // The gateway is the only path that decrypts phone data. If it is temporarily
  // unavailable, use the same staff-authorized RPC directly for non-phone fields.
  // That RPC returns phone as an empty string; no ciphertext or plaintext phone
  // is exposed, and the database still enforces staff authorization.
  try {
    const data = await callPiiGateway<{ profiles?: SupportCustomerProfile[] }>("support.profiles", { ids: [...new Set(ids)].slice(0, 50) });
    if (Array.isArray(data.profiles)) return data.profiles;
  } catch {
    // Continue with the restricted, phone-free profile RPC below.
  }
  const { data, error } = await looseSupabase.rpc("support_customer_profiles", {
    p_customer_ids: [...new Set(ids)].slice(0, 50),
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Omit<SupportCustomerProfile, "phone">[]).map(profile => ({
    ...profile,
    phone: "",
  }));
}

/** Staff-only, account-bound order status sharing. The server writes the message. */
export async function sendSupportOrderStatus(customerId: string, orderNumber: string, ar: boolean): Promise<void> {
  const number = orderNumber.trim();
  if (!/^\d{5}-\d{5}$/.test(number)) throw new Error("Invalid order number.");
  const { error } = await looseSupabase.rpc("send_store_support_order_status", { p_customer_id: customerId, p_order_number: number, p_ar: ar });
  if (error) throw new Error(error.message);
}

/** The selected order reference is message text, not an authorization claim.
 * The existing product RPC derives the catalog snapshot on the server.
 * Archived catalog entries can still be discussed using the encrypted text RPC.
 */
export function purchasedInquiryPrefix(title: string, variant: string, orderNumber: string, ar: boolean): string {
  const label = [title.slice(0, 250), /^default( title)?$/i.test(variant) ? "" : variant.slice(0, 100)].filter(Boolean).join(" · ");
  return (ar ? "استفسار عن: " : "Inquiry about: ") + label + "\n" + (ar ? "رقم الطلب: " : "Order reference: ") + orderNumber.slice(0, 64) + "\n\n";
}

/** First line of a message the customer started from an order; staff search the inbox by this reference. */
export function orderInquiryPrefix(orderNumber: string, ar: boolean): string {
  return (ar ? "رقم الطلب: " : "Order reference: ") + orderNumber.slice(0, 64) + "\n\n";
}

export async function sendSupportPurchasedInquiry(customerId: string, message: string, productId: string, variantId: string): Promise<void> {
  const body = message.trim();
  if (!body || body.length > SUPPORT_MAX_LENGTH) throw new Error("Invalid message length.");
  if (productId) {
    const { error } = await looseSupabase.rpc("send_store_support_product", { p_customer_id: customerId, p_sender: "customer", p_body: body, p_product_id: productId, p_variant_id: variantId || null });
    if (!error) return;
    // Only the explicit unavailable-product rejection is safe to retry as text.
    // Never retry an ambiguous network or authorization failure as a new message.
    if (error.code !== "22023" || !error.message.includes("Product or variant unavailable")) throw new Error(error.message);
  }
  await sendSupportMessage(customerId, "customer", body);
}

export type SupportLifecycle = { blocked: boolean; closure_id: string | null; closed_at: string | null; closed_by: "customer" | "support" | null; rating: number | null };
export type SupportLifecycleAction = "read" | "close" | "reopen" | "rate" | "block" | "unblock";
export async function supportLifecycle(customerId: string, action: SupportLifecycleAction = "read", closureId: string | null = null, rating: number | null = null): Promise<SupportLifecycle> {
  const { data, error } = await looseSupabase.rpc("support_conversation_lifecycle", { p_customer_id: customerId, p_action: action, p_closure_id: closureId, p_rating: rating });
  if (error) throw new Error(error.message);
  return data as SupportLifecycle;
}
