import { looseSupabase } from "@/integrations/supabase/looseClient";

// These tables and RPCs are newer than the generated types (see looseClient.ts).

export type ReceivingGift = {
  id: string;
  receivingId: string;
  variantId: string;
  title: string;
  quantity: number;
  reason: string;
};

function check(error: { message: string; code?: string } | null) {
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
}

export async function loadReceivingGifts(receivingId: string): Promise<ReceivingGift[]> {
  const { data, error } = await looseSupabase
    .from("store_receiving_gifts")
    .select("id,receiving_id,variant_id,title_snapshot,quantity,reason")
    .eq("receiving_id", receivingId)
    .order("created_at", { ascending: true });
  check(error);
  type Row = {
    id: string;
    receiving_id: string;
    variant_id: string;
    title_snapshot: string;
    quantity: number;
    reason: string;
  };
  return ((data ?? []) as Row[]).map((row) => ({
    id: row.id,
    receivingId: row.receiving_id,
    variantId: row.variant_id,
    title: row.title_snapshot,
    quantity: row.quantity,
    reason: row.reason,
  }));
}

export async function addReceivingGift(input: {
  receivingId: string;
  requestId: string;
  code?: string;
  variantId?: string;
  quantity: number;
  reason: string;
}) {
  const { receivingId, requestId, ...gift } = input;
  const { data, error } = await looseSupabase.rpc("add_receiving_gift", {
    p_receiving_id: receivingId,
    p_request_id: requestId,
    p_input: gift,
  });
  check(error);
  return data as ReceivingGift;
}

export async function removeReceivingGift(giftId: string) {
  const { error } = await looseSupabase.rpc("remove_receiving_gift", { p_gift_id: giftId });
  check(error);
}

export type StockLevel = { variantId: string; min: number | null; max: number | null };

export async function loadStockLevels(): Promise<Map<string, StockLevel>> {
  const { data, error } = await looseSupabase
    .from("store_stock_levels")
    .select("variant_id,min_quantity,max_quantity")
    .limit(5000);
  check(error);
  type Row = { variant_id: string; min_quantity: number | null; max_quantity: number | null };
  return new Map(
    ((data ?? []) as Row[]).map((row) => [
      row.variant_id,
      { variantId: row.variant_id, min: row.min_quantity, max: row.max_quantity },
    ]),
  );
}

export async function setStockLevel(level: StockLevel) {
  const { error } = await looseSupabase.rpc("set_stock_level", {
    p_variant_id: level.variantId,
    p_min: level.min,
    p_max: level.max,
  });
  check(error);
}
