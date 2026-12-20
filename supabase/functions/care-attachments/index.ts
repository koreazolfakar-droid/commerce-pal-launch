import {
  careExtraOrigins,
  careJson,
  careRateLimit,
  careResponseHeaders,
  careServiceKey,
  type CareRpcDb,
  isCareOriginAllowed,
  isPlainObject,
} from "../_shared/care.ts";
import { careAttachmentMaxBytes, inspectAttachmentBytes } from "../_shared/fileSignature.ts";
import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";

// Space Call Care staff attachments: reads the bytes a staff member stored in
// the private repair-private bucket and confirms the file only when they match
// the declared type. Fails closed:
// - the gateway (verify_jwt) and this function both require a real session;
// - who may verify is decided by the database with the caller's own token
//   (their own open reservation on a repair they work on);
// - the bytes are read with the service role, checked for signature,
//   structure, size and PDF active content, and hashed; only then does the
//   database record the verification and the caller confirm the file;
// - a file that fails is closed with its reason and its object removed;
// - the storage path, the bytes and tokens are never logged.
// This is a format check, not malware protection: a confirmed file stays in
// quarantine (scan_status pending) until a malware scanner marks it clean.

const EXTRA_ORIGINS = careExtraOrigins(Deno.env.get("CARE_PUBLIC_ALLOWED_ORIGINS"));
const MAX_BODY_BYTES = 2 * 1024;
const USER_WINDOW_SECONDS = 10 * 60;
const USER_LIMIT = 60;
const FILES_BUCKET = "repair-private";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AuthUser = { id: string; is_anonymous?: boolean };
type Target = { id: string; storage_path: string; mime_type: string };
type Storage = {
  from(bucket: string): {
    download(path: string): PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
    remove(paths: string[]): PromiseLike<{ error: { message: string } | null }>;
  };
};
type ServiceDb = CareRpcDb & {
  storage: Storage;
  auth: {
    getUser(token: string): PromiseLike<{
      data: { user: AuthUser | null };
      error: { message: string } | null;
    }>;
  };
};

const json = (req: Request, status: number, body: Record<string, unknown>) =>
  careJson(req, EXTRA_ORIGINS, status, body);

function bearerToken(req: Request) {
  const authorization = req.headers.get("authorization")?.trim() || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) return "";
  return authorization.slice(7).trim();
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function staffError(req: Request, step: string, error: { message: string; code?: string }) {
  switch (error.message) {
    case "care_attachment_not_found":
      return json(req, 404, { error: "not_found" });
    case "care_attachment_not_uploaded":
      return json(req, 409, { error: "not_uploaded" });
    case "care_permission_denied":
      return json(req, 403, { error: "permission_denied" });
    case "care_authentication_required":
      return json(req, 401, { error: "invalid_session" });
  }
  console.error(`care-attachments ${step} failed`, error.code ?? "");
  return json(req, 503, { error: "temporarily_unavailable" });
}

/** Closes the reservation and removes the stored bytes. */
async function refuse(req: Request, db: ServiceDb, target: Target, reason: string) {
  const { error } = await db.rpc("care_reject_attachment_upload", {
    p_attachment_id: target.id,
    p_reason: reason,
  });
  if (error) return staffError(req, "reject", error);
  const removed = await db.storage.from(FILES_BUCKET).remove([target.storage_path]);
  if (removed.error) console.error("care-attachments remove failed");
  return json(req, 422, { error: "file_rejected", reason });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin")?.trim() || "";
  if (!isCareOriginAllowed(origin, EXTRA_ORIGINS)) {
    console.warn("care-attachments rejected origin");
    return json(req, 403, { error: "origin_not_allowed" });
  }
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: careResponseHeaders(req, EXTRA_ORIGINS) });
  }
  if (req.method !== "POST") return json(req, 405, { error: "method_not_allowed" });
  const contentType = req.headers.get("content-type")?.toLowerCase() || "";
  if (!contentType.includes("application/json")) {
    return json(req, 415, { error: "content_type_required" });
  }
  const contentLength = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return json(req, 413, { error: "payload_too_large" });
  }

  const url = Deno.env.get("SUPABASE_URL")?.trim() || "";
  const secret = careServiceKey((name) => Deno.env.get(name));
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY")?.trim() || "";
  if (!url || !secret || !publicKey) return json(req, 500, { error: "server_not_configured" });

  const token = bearerToken(req);
  if (!token) return json(req, 401, { error: "authentication_required" });

  const db: ServiceDb = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await db.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return json(req, 401, { error: "invalid_session" });
  if (user.is_anonymous === true) return json(req, 403, { error: "account_required" });

  const limited = await careRateLimit(
    req,
    EXTRA_ORIGINS,
    db,
    "care-attachments",
    `care-attachments:user:${user.id}`,
    USER_WINDOW_SECONDS,
    USER_LIMIT,
  );
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(await readBoundedText(req, MAX_BODY_BYTES));
    if (!isPlainObject(parsed)) return json(req, 400, { error: "invalid_request" });
    body = parsed;
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return json(req, 413, { error: "payload_too_large" });
    }
    return json(req, 400, { error: "invalid_json" });
  }
  const attachmentId = body.attachment_id;
  if (body.action !== "verify" || typeof attachmentId !== "string" || !UUID.test(attachmentId)) {
    return json(req, 400, { error: "invalid_request" });
  }

  // The caller's own client: the database decides with their token and AAL.
  const asCaller: CareRpcDb = createClient(url, publicKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: targetData, error: targetError } = await asCaller.rpc(
    "care_attachment_upload_target",
    { p_attachment_id: attachmentId },
  );
  if (targetError) return staffError(req, "target", targetError);
  if (
    !isPlainObject(targetData) ||
    typeof targetData.storage_path !== "string" ||
    typeof targetData.mime_type !== "string"
  ) {
    return json(req, 404, { error: "not_found" });
  }
  const target: Target = {
    id: attachmentId,
    storage_path: targetData.storage_path,
    mime_type: targetData.mime_type,
  };

  const { data: blob, error: downloadError } = await db.storage
    .from(FILES_BUCKET)
    .download(target.storage_path);
  if (downloadError || !blob) return json(req, 409, { error: "not_uploaded" });
  if (blob.size > careAttachmentMaxBytes(target.mime_type)) {
    return refuse(req, db, target, "too_large");
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const inspection = inspectAttachmentBytes(bytes, target.mime_type);
  if (!inspection.ok) return refuse(req, db, target, inspection.reason);

  const { error: verifyError } = await db.rpc("care_record_attachment_verification", {
    p_attachment_id: target.id,
    p_size_bytes: bytes.length,
    p_sha256: await sha256Hex(buffer),
  });
  if (verifyError) {
    // The stored object's metadata disagrees with what was read.
    if (verifyError.message === "care_attachment_invalid") {
      return refuse(req, db, target, "size_mismatch");
    }
    return staffError(req, "verify", verifyError);
  }

  const { data: confirmed, error: confirmError } = await asCaller.rpc("care_confirm_attachment", {
    p_attachment_id: target.id,
  });
  if (confirmError) return staffError(req, "confirm", confirmError);
  return json(req, 200, { ok: true, attachment: isPlainObject(confirmed) ? confirmed : null });
});
