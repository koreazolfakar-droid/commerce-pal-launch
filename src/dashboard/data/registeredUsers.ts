import { looseSupabase } from "@/integrations/supabase/looseClient";

export type RegisteredAccount = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  email_verified: boolean;
  provider: string;
  blocked: boolean;
  order_count: number;
};

export async function listRegisteredAccounts(search: string, page: number) {
  const { data, error } = await looseSupabase.rpc("dashboard_registered_accounts", {
    p_search: search.trim().slice(0, 100),
    p_offset: Math.max(0, Math.trunc(page)) * 25,
  });
  if (error || !data || !Array.isArray(data.accounts) || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new Error("Unable to load registered accounts.");
  }
  return data as { accounts: RegisteredAccount[]; total: number };
}
