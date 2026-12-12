import type { User } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { callPiiGateway } from "@/lib/piiGateway";

const MEDIA_BUCKET = "customer-address-media";

export type CustomerAddressType =
  "apartment" | "house_villa" | "compound" | "office" | "hotel" | "other";

export type CustomerProfile = {
  userId: string;
  fullName: string;
  phone: string;
  email: string;
};

export type CustomerOrderStatusEvent = {
  status: string;
  createdAt: string;
};

export type CustomerOrderPreviewItem = {
  itemId: string;
  productId: string;
  title: string;
  quantity: number;
  imageUrl: string;
};

export type CustomerOrderSummary = {
  orderId: string;
  orderNumber: number;
  publicOrderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  currency: string;
  subtotal: number;
  shippingTotal: number;
  discountTotal: number;
  total: number;
  deliveryAddress: string;
  city: string;
  deliveryLocation: { latitude?: number; longitude?: number } | null;
  createdAt: string;
  completedAt: string;
  statusHistory: CustomerOrderStatusEvent[];
  previewItems: CustomerOrderPreviewItem[];
  itemCount: number;
};

export type CustomerOrderItem = {
  itemId: string;
  productId: string;
  variantId: string;
  title: string;
  variantTitle: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  imageUrl: string;
  options: Record<string, unknown>;
};

export type CustomerAddress = {
  id: string;
  userId: string;
  nickname: string;
  addressType: CustomerAddressType | null;
  formattedAddress: string;
  areaStreet: string;
  buildingName: string;
  buildingNumber: string;
  floor: string;
  unit: string;
  doorDetails: string;
  phone: string;
  deliveryInstructions: string;
  latitude: number | null;
  longitude: number | null;
  placeId: string;
  photoPaths: string[];
  voiceNotePath: string;
  editingAddressId: string;
  isDefault: boolean;
  isDraft: boolean;
  draftStep: number;
  createdAt: string;
  updatedAt: string;
};

export type AddressPatch = Partial<
  Pick<
    CustomerAddress,
    | "nickname"
    | "addressType"
    | "formattedAddress"
    | "areaStreet"
    | "buildingName"
    | "buildingNumber"
    | "floor"
    | "unit"
    | "doorDetails"
    | "phone"
    | "deliveryInstructions"
    | "latitude"
    | "longitude"
    | "placeId"
    | "photoPaths"
    | "voiceNotePath"
    | "draftStep"
  >
>;

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function nullableNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toAddress(row: Record<string, unknown>): CustomerAddress {
  return {
    id: text(row.id),
    userId: text(row.user_id),
    nickname: text(row.nickname),
    addressType:
      row.address_type === "apartment" ||
      row.address_type === "house_villa" ||
      row.address_type === "compound" ||
      row.address_type === "office" ||
      row.address_type === "hotel" ||
      row.address_type === "other"
        ? row.address_type
        : null,
    formattedAddress: text(row.formatted_address),
    areaStreet: text(row.area_street),
    buildingName: text(row.building_name),
    buildingNumber: text(row.building_number),
    floor: text(row.floor),
    unit: text(row.unit),
    doorDetails: text(row.door_details),
    phone: text(row.phone),
    deliveryInstructions: text(row.delivery_instructions),
    latitude: nullableNumber(row.latitude),
    longitude: nullableNumber(row.longitude),
    placeId: text(row.place_id),
    photoPaths: Array.isArray(row.photo_paths)
      ? row.photo_paths.filter((value): value is string => typeof value === "string")
      : [],
    voiceNotePath: text(row.voice_note_path),
    editingAddressId: text(row.editing_address_id),
    isDefault: row.is_default === true,
    isDraft: row.is_draft !== false,
    draftStep:
      typeof row.draft_step === "number" && Number.isFinite(row.draft_step) ? row.draft_step : 1,
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
  };
}

function toProfile(row: Record<string, unknown>, userId: string): CustomerProfile {
  return {
    userId,
    fullName: text(row.full_name),
    phone: text(row.phone),
    email: text(row.email),
  };
}

function number(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toOrder(row: Record<string, unknown>): CustomerOrderSummary {
  const deliveryLocation =
    row.delivery_location && typeof row.delivery_location === "object"
      ? (row.delivery_location as { latitude?: number; longitude?: number })
      : null;

  return {
    orderId: text(row.order_id),
    orderNumber: number(row.order_number),
    publicOrderNumber: text(row.public_order_number) || String(number(row.order_number)),
    status: text(row.status),
    paymentStatus: text(row.payment_status),
    paymentMethod: text(row.payment_method),
    currency: text(row.currency) || "USD",
    subtotal: number(row.subtotal),
    shippingTotal: number(row.shipping_total),
    discountTotal: number(row.discount_total),
    total: number(row.total),
    deliveryAddress: text(row.delivery_address),
    city: text(row.city),
    deliveryLocation,
    createdAt: text(row.created_at),
    completedAt: text(row.completed_at),
    statusHistory: Array.isArray(row.status_history)
      ? row.status_history
          .filter(
            (entry): entry is Record<string, unknown> =>
              Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
          )
          .map((entry) => ({
            status: text(entry.status),
            createdAt: text(entry.created_at),
          }))
          .filter((entry) => Boolean(entry.status && entry.createdAt))
      : [],
    previewItems: Array.isArray(row.preview_items)
      ? row.preview_items
          .filter(
            (entry): entry is Record<string, unknown> =>
              Boolean(entry) && typeof entry === "object" && !Array.isArray(entry),
          )
          .map((entry) => ({
            itemId: text(entry.item_id),
            productId: text(entry.product_id),
            title: text(entry.title),
            quantity: number(entry.quantity),
            imageUrl: text(entry.image_url),
          }))
          .filter((entry) => Boolean(entry.itemId && entry.title))
      : [],
    itemCount: number(row.item_count),
  };
}

function toOrderItem(row: Record<string, unknown>): CustomerOrderItem {
  return {
    itemId: text(row.item_id),
    productId: text(row.product_id),
    variantId: text(row.variant_id),
    title: text(row.title),
    variantTitle: text(row.variant_title),
    sku: text(row.sku),
    unitPrice: number(row.unit_price),
    quantity: number(row.quantity),
    lineTotal: number(row.line_total),
    imageUrl: text(row.image_url),
    options:
      row.options && typeof row.options === "object" && !Array.isArray(row.options)
        ? (row.options as Record<string, unknown>)
        : {},
  };
}

function mapAddressPatch(patch: AddressPatch): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if ("nickname" in patch) payload.nickname = patch.nickname || null;
  if ("addressType" in patch) payload.address_type = patch.addressType;
  if ("formattedAddress" in patch) payload.formatted_address = patch.formattedAddress || null;
  if ("areaStreet" in patch) payload.area_street = patch.areaStreet || null;
  if ("buildingName" in patch) payload.building_name = patch.buildingName || null;
  if ("buildingNumber" in patch) payload.building_number = patch.buildingNumber || null;
  if ("floor" in patch) payload.floor = patch.floor || null;
  if ("unit" in patch) payload.unit = patch.unit || null;
  if ("doorDetails" in patch) payload.door_details = patch.doorDetails || null;
  if ("phone" in patch) payload.phone = patch.phone || null;
  if ("deliveryInstructions" in patch) {
    payload.delivery_instructions = patch.deliveryInstructions || null;
  }
  if ("latitude" in patch) payload.latitude = patch.latitude;
  if ("longitude" in patch) payload.longitude = patch.longitude;
  if ("placeId" in patch) payload.place_id = patch.placeId || null;
  if ("photoPaths" in patch) payload.photo_paths = patch.photoPaths ?? [];
  if ("voiceNotePath" in patch) payload.voice_note_path = patch.voiceNotePath || null;
  if ("draftStep" in patch) payload.draft_step = patch.draftStep;
  return payload;
}

function throwError(error: { message?: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

// Columns that are safe to read directly: no phone, address details or location.
// Everything sensitive is read through the customer-pii gateway, which decrypts
// only the caller's own rows.
const ADDRESS_NON_PII_COLUMNS =
  "id,user_id,nickname,address_type,photo_paths,voice_note_path,editing_address_id,is_default,is_draft,draft_step,created_at,updated_at";

type GatewayProfile = { profile?: Record<string, unknown> | null };
type GatewayAddress = { address?: Record<string, unknown> | null };
type GatewayAddresses = { addresses?: Record<string, unknown>[] };

function requireAddress(data: GatewayAddress, fallback: string) {
  if (!data.address || typeof data.address !== "object") throw new Error(fallback);
  return toAddress(data.address);
}

async function loadAddressById(addressId: string, fallback: string) {
  return requireAddress(
    await callPiiGateway<GatewayAddress>("addresses.get", { id: addressId }),
    fallback,
  );
}

export async function ensureCustomerProfile(user: User): Promise<CustomerProfile> {
  // The gateway creates the profile (encrypting the auth phone) or fills in
  // missing name/email/phone from the auth user, then returns it decrypted.
  const data = await callPiiGateway<GatewayProfile>("profile.ensure");
  if (!data.profile) throw new Error("Loading customer profile failed");
  return toProfile(data.profile, user.id);
}

export async function updateCustomerProfile(
  userId: string,
  patch: Partial<Pick<CustomerProfile, "fullName" | "phone" | "email">>,
) {
  const safePatch: Record<string, unknown> = {};
  if ("fullName" in patch) safePatch.full_name = patch.fullName?.trim() || null;
  if ("email" in patch) safePatch.email = patch.email?.trim() || null;

  // Names and email are non-PII profile fields. Save them directly through the
  // caller's authenticated Supabase session; the owner-only RLS policy remains
  // the authorization boundary. This keeps profile edits working even when
  // the separate PII gateway is unavailable.
  let saved: CustomerProfile | null = null;
  if (Object.keys(safePatch).length) {
    const { data, error } = await supabase
      .from("store_customer_profiles")
      .update(safePatch)
      .eq("user_id", userId)
      .select("user_id,full_name,email")
      .maybeSingle();
    throwError(error, "Saving customer profile failed");
    if (!data) throw new Error("Customer profile was not found");
    saved = {
      userId,
      fullName: text(data.full_name),
      phone: "",
      email: text(data.email),
    };
  }

  // Phone remains on the encrypted PII gateway; it is never written directly
  // from the browser or included in the non-PII update above.
  if ("phone" in patch) {
    const data = await callPiiGateway<GatewayProfile>("profile.update", {
      phone: patch.phone?.trim() || null,
    });
    if (!data.profile) throw new Error("Saving customer phone failed");
    const phoneProfile = toProfile(data.profile, userId);
    return { ...phoneProfile, ...(saved ? { fullName: saved.fullName, email: saved.email } : {}) };
  }

  if (saved) return saved;

  // Preserve the previous no-op behavior for an empty patch.
  return ensureCustomerProfile({ id: userId } as User);
}

type CustomerOrdersEdgeResponse = {
  ok?: boolean;
  orders?: Record<string, unknown>[];
  items?: Record<string, unknown>[];
  error?: string;
};

export async function loadMyOrders(
  limit = 30,
  summaryOnly = false,
): Promise<CustomerOrderSummary[]> {
  const { data, error } = await supabase.functions.invoke<CustomerOrdersEdgeResponse>(
    "customer-orders",
    {
      body: {
        action: "list",
        limit: Math.max(1, Math.min(limit, 100)),
        ...(summaryOnly ? { summary_only: true } : {}),
      },
    },
  );
  throwError(error, "Loading customer orders failed");
  if (!data?.ok) throw new Error(data?.error || "Loading customer orders failed");
  return Array.isArray(data.orders) ? data.orders.map((row) => toOrder(row)) : [];
}

export async function loadMyOrderItems(orderId: string): Promise<CustomerOrderItem[]> {
  const { data, error } = await supabase.functions.invoke<CustomerOrdersEdgeResponse>(
    "customer-orders",
    {
      body: {
        action: "items",
        order_id: orderId,
      },
    },
  );
  throwError(error, "Loading order items failed");
  if (!data?.ok) throw new Error(data?.error || "Loading order items failed");
  return Array.isArray(data.items) ? data.items.map((row) => toOrderItem(row)) : [];
}

export async function loadCustomerAddresses(_userId: string): Promise<CustomerAddress[]> {
  // RLS (via the caller's session inside the gateway) limits this to the caller's addresses.
  const data = await callPiiGateway<GatewayAddresses>("addresses.list");
  return Array.isArray(data.addresses) ? data.addresses.map((row) => toAddress(row)) : [];
}

async function loadAddressDraft(_userId: string): Promise<CustomerAddress | null> {
  const data = await callPiiGateway<GatewayAddress>("addresses.draft");
  return data.address && typeof data.address === "object" ? toAddress(data.address) : null;
}

async function discardAddressDraft(userId: string, draft: CustomerAddress) {
  const draftPrefix = userId + "/" + draft.id + "/";
  const ownedPaths = [...draft.photoPaths, draft.voiceNotePath].filter(
    (path) => path && path.startsWith(draftPrefix),
  );
  if (ownedPaths.length) {
    const { error: mediaError } = await supabase.storage.from(MEDIA_BUCKET).remove(ownedPaths);
    throwError(mediaError, "Removing abandoned address media failed");
  }

  const { error } = await looseSupabase
    .from("store_customer_addresses")
    .delete()
    .eq("id", draft.id)
    .eq("user_id", userId)
    .eq("is_draft", true);
  throwError(error, "Discarding address draft failed");
}

export async function getOrCreateAddressDraft(userId: string): Promise<CustomerAddress> {
  const existing = await loadAddressDraft(userId);
  if (existing && !existing.editingAddressId) return existing;
  if (existing) await discardAddressDraft(userId, existing);

  // A new draft holds no PII yet, so it is created directly under RLS.
  const { data, error } = await looseSupabase
    .from("store_customer_addresses")
    .insert({ user_id: userId, is_draft: true, draft_step: 1 })
    .select(ADDRESS_NON_PII_COLUMNS)
    .single();
  throwError(error, "Creating address draft failed");
  return toAddress(data as unknown as Record<string, unknown>);
}

export async function startAddressEdit(
  userId: string,
  addressId: string,
): Promise<CustomerAddress> {
  const existing = await loadAddressDraft(userId);
  if (existing?.editingAddressId === addressId) return existing;
  if (existing) await discardAddressDraft(userId, existing);

  // The RPC copies the saved address's ciphertext into a new draft; the
  // decrypted draft is then read back through the gateway.
  const { data, error } = await looseSupabase.rpc("start_customer_address_edit", {
    p_address_id: addressId,
  });
  throwError(error, "Starting address edit failed");
  const draftId = (data as { id?: unknown } | null)?.id;
  if (typeof draftId !== "string") throw new Error("Starting address edit failed");
  return loadAddressById(draftId, "Starting address edit failed");
}

export async function saveAddressDraft(
  _userId: string,
  addressId: string,
  patch: AddressPatch,
): Promise<CustomerAddress> {
  const data = await callPiiGateway<GatewayAddress>("address.save_draft", {
    id: addressId,
    patch: mapAddressPatch(patch),
  });
  return requireAddress(data, "Saving address draft failed");
}

export async function finalizeAddress(addressId: string): Promise<CustomerAddress> {
  const data = await callPiiGateway<GatewayAddress>("address.finalize", { id: addressId });
  return requireAddress(data, "Finalizing address failed");
}

export async function setDefaultAddress(addressId: string): Promise<CustomerAddress> {
  const { data, error } = await looseSupabase.rpc("set_customer_default_address", {
    p_address_id: addressId,
  });
  throwError(error, "Updating default address failed");
  const savedId = (data as { id?: unknown } | null)?.id;
  return loadAddressById(
    typeof savedId === "string" ? savedId : addressId,
    "Updating default address failed",
  );
}

export async function deleteAddress(userId: string, address: CustomerAddress) {
  for (const path of [...address.photoPaths, address.voiceNotePath].filter(Boolean)) {
    const { error: mediaError } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
    throwError(mediaError, "Deleting address media failed");
  }
  const { error } = await looseSupabase
    .from("store_customer_addresses")
    .delete()
    .eq("id", address.id)
    .eq("user_id", userId);
  throwError(error, "Deleting address failed");
}

function extensionFromFile(file: File) {
  const nameExtension = file.name
    .split(".")
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (nameExtension && nameExtension.length <= 8) return nameExtension;
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "audio/webm") return "webm";
  if (file.type === "audio/mp4") return "m4a";
  return "bin";
}

export async function createAddressMediaUrls(paths: string[]) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  if (!uniquePaths.length) return {} as Record<string, string>;

  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrls(uniquePaths, 60 * 60);
  throwError(error, "Loading address media failed");

  const urls: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  }
  return urls;
}

export async function removeAddressMedia(path: string) {
  if (!path) return;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  throwError(error, "Removing address media failed");
}

/** Mirrors the storage bucket allowlist; active formats such as SVG are refused. */
export const ADDRESS_MEDIA_MIME_TYPES: Record<"photo" | "voice", readonly string[]> = {
  photo: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"],
  voice: ["audio/webm", "audio/ogg", "audio/mp4", "audio/aac", "audio/mpeg"],
};

export function isAllowedAddressMedia(file: Pick<Blob, "type">, kind: "photo" | "voice") {
  const mime = (file.type || "").split(";")[0].trim().toLowerCase();
  return ADDRESS_MEDIA_MIME_TYPES[kind].includes(mime);
}

export async function uploadAddressMedia(args: {
  userId: string;
  addressId: string;
  file: File;
  kind: "photo" | "voice";
}) {
  const extension = extensionFromFile(args.file);
  const path =
    args.userId +
    "/" +
    args.addressId +
    "/" +
    args.kind +
    "-" +
    crypto.randomUUID() +
    "." +
    extension;
  if (!isAllowedAddressMedia(args.file, args.kind)) {
    throw new Error("Unsupported address media type");
  }
  const contentType = args.file.type.split(";")[0].trim().toLowerCase();
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, args.file, {
    cacheControl: "3600",
    upsert: false,
    contentType,
  });
  throwError(error, "Uploading address media failed");
  return path;
}

export function addressDisplayLine(address: CustomerAddress) {
  return (
    address.areaStreet ||
    address.formattedAddress ||
    [address.buildingName, address.buildingNumber].filter(Boolean).join(" ") ||
    address.nickname
  );
}

export function addressCheckoutText(address: CustomerAddress) {
  return [
    address.formattedAddress || address.areaStreet,
    address.buildingName
      ? address.buildingName + (address.buildingNumber ? " " + address.buildingNumber : "")
      : address.buildingNumber,
    address.floor ? "Floor: " + address.floor : "",
    address.unit ? "Unit: " + address.unit : "",
    address.doorDetails,
    address.deliveryInstructions,
  ]
    .filter(Boolean)
    .join(", ");
}
