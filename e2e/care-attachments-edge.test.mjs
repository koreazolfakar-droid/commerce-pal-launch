// Contract and attack tests for supabase/functions/care-attachments, which
// reads the bytes a staff member stored and confirms the file only when they
// match the declared type. Stub database, storage and auth; the database side
// runs for real in e2e/care/care-attachment-verification.stack.mjs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { careAttachmentsSource, loadHandler, request } from "./care/edge-harness.mjs";

const env = {
  SUPABASE_URL: "https://fixture.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-server-only",
  SUPABASE_ANON_KEY: "fixture-public",
};
const path = "/functions/v1/care-attachments";
const staffUser = "11111111-1111-4111-8111-111111111111";
const attachmentId = "33333333-3333-4333-8333-333333333333";
const storagePath = `repairs/44444444-4444-4444-8444-444444444444/${attachmentId}.jpg`;
// Low-entropy on purpose: fixtures, not credentials (Gitleaks generic-api-key).
const bearer = "fixture-session-token";
const auth = { authorization: `Bearer ${bearer}`, "cf-connecting-ip": "203.0.113.9" };

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new Array(40).fill(1), 0xff, 0xd9]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

function harness({
  target = {
    id: attachmentId,
    storage_path: storagePath,
    mime_type: "image/jpeg",
    declared_size_bytes: JPEG.length,
    verified: false,
  },
  targetError = null,
  stored = JPEG,
  downloadError = null,
  verifyError = null,
  confirmError = null,
  user = { id: staffUser, is_anonymous: false },
  rateAllowed = true,
  logs,
} = {}) {
  const calls = [];
  const confirmed = {
    id: attachmentId,
    confirmed_at: "2026-12-20T00:00:00Z",
    scan_status: "pending",
  };
  const makeClient = (who) => ({
    auth: {
      getUser: async (token) => {
        calls.push({ who, name: "auth.getUser", args: { token } });
        return { data: { user }, error: user ? null : { message: "bad" } };
      },
    },
    storage: {
      from: (bucket) => ({
        download: async (objectPath) => {
          calls.push({ who, name: "storage.download", args: { bucket, path: objectPath } });
          if (downloadError) return { data: null, error: { message: downloadError } };
          return { data: new Blob([stored]), error: null };
        },
        remove: async (paths) => {
          calls.push({ who, name: "storage.remove", args: { bucket, paths: [...paths] } });
          return { data: [], error: null };
        },
      }),
    },
    rpc: async (name, args) => {
      calls.push({ who, name, args: JSON.parse(JSON.stringify(args)) });
      if (name === "consume_edge_rate_limit")
        return { data: [{ allowed: rateAllowed }], error: null };
      if (name === "care_attachment_upload_target") {
        return targetError
          ? { data: null, error: { message: targetError } }
          : { data: target, error: null };
      }
      if (name === "care_record_attachment_verification") {
        return verifyError
          ? { data: null, error: { message: verifyError, details: "verification" } }
          : { data: { id: attachmentId }, error: null };
      }
      if (name === "care_reject_attachment_upload")
        return { data: { id: attachmentId }, error: null };
      if (name === "care_confirm_attachment") {
        return confirmError
          ? { data: null, error: { message: confirmError } }
          : { data: confirmed, error: null };
      }
      throw new Error("Unexpected RPC " + name);
    },
  });
  const handler = loadHandler(careAttachmentsSource, {
    createClient: (url, key, options) => {
      const header = options?.global?.headers?.Authorization;
      if (header) {
        assert.equal(key, env.SUPABASE_ANON_KEY, "the caller's client uses the public key");
        assert.equal(header, `Bearer ${bearer}`);
        return makeClient("user");
      }
      assert.equal(key, env.SUPABASE_SERVICE_ROLE_KEY);
      return makeClient("service");
    },
    env,
    console: logs,
  });
  const invoke = async (body, headers = auth) => {
    const response = await handler(request(body, headers, path));
    return { response, body: response.status === 204 ? null : await response.json() };
  };
  return { invoke, calls };
}

const named = (calls) =>
  calls
    .filter((c) => c.name !== "consume_edge_rate_limit" && c.name !== "auth.getUser")
    .map((c) => `${c.who}:${c.name}`);

test("a matching file is verified with the service role and confirmed as the caller", async () => {
  const { invoke, calls } = harness();
  const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.attachment.scan_status, "pending");
  assert.deepEqual(named(calls), [
    "user:care_attachment_upload_target",
    "service:storage.download",
    "service:care_record_attachment_verification",
    "user:care_confirm_attachment",
  ]);
  const verification = calls.find((c) => c.name === "care_record_attachment_verification");
  assert.deepEqual(verification.args, {
    p_attachment_id: attachmentId,
    p_size_bytes: JPEG.length,
    p_sha256: createHash("sha256").update(JPEG).digest("hex"),
  });
  assert.equal(calls.find((c) => c.name === "storage.download").args.bucket, "repair-private");
});

test("spoofed bytes are refused, the reservation closed and the object removed", async () => {
  const { invoke, calls } = harness({ stored: HTML });
  const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
  assert.equal(response.status, 422);
  assert.deepEqual(body, { error: "file_rejected", reason: "signature_mismatch" });
  assert.deepEqual(named(calls), [
    "user:care_attachment_upload_target",
    "service:storage.download",
    "service:care_reject_attachment_upload",
    "service:storage.remove",
  ]);
  assert.deepEqual(calls.find((c) => c.name === "storage.remove").args, {
    bucket: "repair-private",
    paths: [storagePath],
  });
  assert.ok(!named(calls).includes("user:care_confirm_attachment"));
});

test("truncated, empty and PDF-with-script files are refused with their reason", async () => {
  const cases = [
    [JPEG.slice(0, -1), "image/jpeg", "truncated"],
    [new Uint8Array(0), "image/jpeg", "empty"],
    [
      new TextEncoder().encode("%PDF-1.7\n<< /OpenAction << /JavaScript (x) >> >>\n%%EOF"),
      "application/pdf",
      "active_content",
    ],
  ];
  for (const [stored, mime, reason] of cases) {
    const { invoke, calls } = harness({
      stored,
      target: {
        id: attachmentId,
        storage_path: storagePath,
        mime_type: mime,
        declared_size_bytes: 10,
        verified: false,
      },
    });
    const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
    assert.equal(response.status, 422, reason);
    assert.equal(body.reason, reason);
    assert.equal(
      calls.find((c) => c.name === "care_reject_attachment_upload").args.p_reason,
      reason,
    );
  }
});

test("a size that disagrees with the stored object is refused as size_mismatch", async () => {
  const { invoke, calls } = harness({ verifyError: "care_attachment_invalid" });
  const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
  assert.equal(response.status, 422);
  assert.equal(body.reason, "size_mismatch");
  assert.ok(named(calls).includes("service:storage.remove"));
});

test("someone else's reservation looks like one that does not exist, and nothing is read", async () => {
  const { invoke, calls } = harness({ targetError: "care_attachment_not_found" });
  const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
  assert.equal(response.status, 404);
  assert.deepEqual(body, { error: "not_found" });
  assert.deepEqual(named(calls), ["user:care_attachment_upload_target"]);
});

test("nothing stored yet answers not_uploaded and changes nothing", async () => {
  const { invoke, calls } = harness({ downloadError: "Object not found" });
  const { response, body } = await invoke({ action: "verify", attachment_id: attachmentId });
  assert.equal(response.status, 409);
  assert.deepEqual(body, { error: "not_uploaded" });
  assert.ok(!named(calls).some((n) => /reject|remove|verification|confirm/.test(n)));
});

test("requests without a real session, with bad input or over the limit are refused before any read", async () => {
  const cases = [
    [{}, { action: "verify", attachment_id: attachmentId }, {}, 401],
    [
      { user: { id: staffUser, is_anonymous: true } },
      { action: "verify", attachment_id: attachmentId },
      auth,
      403,
    ],
    [{}, { action: "verify", attachment_id: "../../etc/passwd" }, auth, 400],
    [{}, { action: "verify" }, auth, 400],
    [{}, { action: "delete", attachment_id: attachmentId }, auth, 400],
    [{}, "not json", auth, 400],
    [{ rateAllowed: false }, { action: "verify", attachment_id: attachmentId }, auth, 429],
  ];
  for (const [options, body, headers, status] of cases) {
    const { invoke, calls } = harness(options);
    const { response } = await invoke(body, headers);
    assert.equal(response.status, status, JSON.stringify(body));
    assert.ok(
      !named(calls).some((n) => /download|verification|confirm|reject/.test(n)),
      JSON.stringify(body),
    );
  }
});

test("large request bodies and other methods are refused", async () => {
  const { invoke } = harness();
  const { response } = await invoke({
    action: "verify",
    attachment_id: attachmentId,
    pad: "x".repeat(5000),
  });
  assert.equal(response.status, 413);
});

test("the storage path, the bytes and the token are never logged", async () => {
  const lines = [];
  const logs = {
    warn: (...a) => lines.push(a.join(" ")),
    error: (...a) => lines.push(a.join(" ")),
    log: (...a) => lines.push(a.join(" ")),
  };
  for (const options of [
    {},
    { stored: HTML },
    { downloadError: "x" },
    { confirmError: "care_unexpected_boom" },
  ]) {
    const { invoke } = harness({ ...options, logs });
    await invoke({ action: "verify", attachment_id: attachmentId });
  }
  const all = lines.join("\n");
  assert.ok(!all.includes(storagePath));
  assert.ok(!all.includes(bearer));
  assert.ok(!all.includes("script"));
});

test("only care-attachments calls the service-only verification paths, behind verify_jwt", () => {
  const dir = new URL("../supabase/functions/", import.meta.url);
  const servicePaths =
    /care_record_attachment_verification|care_reject_attachment_upload|care_record_attachment_scan|care_attachments_awaiting_scan/;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_") || entry.name === "care-attachments")
      continue;
    const source = readFileSync(new URL(`${entry.name}/index.ts`, dir), "utf8");
    assert.doesNotMatch(source, servicePaths, entry.name);
  }
  const config = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");
  assert.match(config, /\[functions\.care-attachments\][^[]*verify_jwt\s*=\s*true/);
  const workflow = readFileSync(
    new URL("../.github/workflows/security-pentest.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /deno check[^\n]*supabase\/functions\/care-attachments\/index\.ts/);
});
