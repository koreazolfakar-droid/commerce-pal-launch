// The store's only way to reach Care: the care-public and care-customer Edge
// Functions. The tracking code travels only in POST bodies, never in a URL.
// Every failure is thrown as a CareApiError.

import { FunctionsHttpError } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

import { CareApiError, careApiError } from "./apiErrors.ts";
import { parseCareFeatures, type CareFeatures } from "./features.ts";
import type {
  CareCatalog,
  CareOwnerRepair,
  CarePublicRepair,
  CareRepairCounts,
  CareRepairFilter,
  CareRepairSummary,
} from "./types.ts";

type CareFunction = "care-public" | "care-public/features" | "care-customer";
type Body = Record<string, unknown>;

async function callCare(name: CareFunction, body: Body): Promise<Body> {
  let result: { data: unknown; error: unknown };
  try {
    result = await supabase.functions.invoke(name, { body });
  } catch {
    throw careApiError(0, null);
  }
  const { data, error } = result;
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const response = error.context as Response;
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        // Not JSON: reported generically.
      }
      throw careApiError(response.status, payload);
    }
    throw careApiError(0, null);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw careApiError(200, null);
  }
  return data as Body;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Which entry points are on. Any failure reads as "all off". */
export async function fetchCareFeatures(): Promise<CareFeatures> {
  const data = await callCare("care-public/features", {});
  return parseCareFeatures(data.features);
}

export async function fetchCareCatalog(): Promise<CareCatalog> {
  const data = await callCare("care-public", { action: "catalog" });
  if (!data.catalog || typeof data.catalog !== "object") throw careApiError(503, null);
  return data.catalog as CareCatalog;
}

export async function trackCareRepair(reference: string, code: string): Promise<CarePublicRepair> {
  const data = await callCare("care-public", { action: "track", reference, secret: code });
  if (!data.repair || typeof data.repair !== "object")
    throw careApiError(404, { error: "not_found" });
  return data.repair as CarePublicRepair;
}

export async function submitGuestCareRequest(
  payload: Body,
  idempotencyKey: string,
  turnstileToken: string,
): Promise<{ reference: string; status: string; trackingCode: string; replayed: boolean }> {
  const data = await callCare("care-public", {
    action: "submit",
    payload,
    idempotency_key: idempotencyKey,
    turnstile_token: turnstileToken,
  });
  return {
    reference: text(data.reference),
    status: text(data.status),
    trackingCode: text(data.tracking_secret),
    replayed: data.replayed === true,
  };
}

export async function listMyCareRepairs(
  filter: CareRepairFilter,
  page: number,
): Promise<{ summary: CareRepairCounts | null; rows: CareRepairSummary[]; pageSize: number }> {
  const data = await callCare("care-customer", { action: "list", filter, page });
  return {
    summary: (data.summary as CareRepairCounts | null) ?? null,
    rows: Array.isArray(data.rows) ? (data.rows as CareRepairSummary[]) : [],
    pageSize: typeof data.page_size === "number" ? data.page_size : 20,
  };
}

export async function getMyCareRepair(reference: string): Promise<CareOwnerRepair> {
  const data = await callCare("care-customer", { action: "get", reference });
  if (!data.repair || typeof data.repair !== "object")
    throw careApiError(404, { error: "not_found" });
  return data.repair as CareOwnerRepair;
}

export async function submitCareRequest(
  payload: Body,
  idempotencyKey: string,
): Promise<{ reference: string; status: string; replayed: boolean }> {
  const data = await callCare("care-customer", {
    action: "submit",
    payload,
    idempotency_key: idempotencyKey,
  });
  return {
    reference: text(data.reference),
    status: text(data.status),
    replayed: data.replayed === true,
  };
}

export async function linkCareRepair(
  reference: string,
  code: string,
): Promise<{ reference: string; claimed: boolean; alreadyOwned: boolean }> {
  const data = await callCare("care-customer", { action: "claim", reference, code });
  return {
    reference: text(data.reference),
    claimed: data.claimed === true,
    alreadyOwned: data.already_owned === true,
  };
}

/** A link to one shared file, valid for a few minutes. Fetched on demand, never stored. */
export async function getMyCareAttachmentLink(
  reference: string,
  attachmentId: string,
): Promise<{ url: string; mimeType: string | null }> {
  const data = await callCare("care-customer", {
    action: "attachment",
    reference,
    attachment_id: attachmentId,
  });
  const url = text(data.url);
  if (!url.startsWith("https://") && !url.startsWith("http://")) throw careApiError(503, null);
  return { url, mimeType: typeof data.mime_type === "string" ? data.mime_type : null };
}

export { CareApiError };
