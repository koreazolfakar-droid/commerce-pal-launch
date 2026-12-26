// Space Call Care attachments: byte verification before confirmation, the
// fail-closed malware-scan quarantine before anything reaches a customer, and
// the real Supabase Storage API (upload, download, signed links, isolation,
// deletion) against the repair-private bucket policies.
//
// Run against the LOCAL stack only, started with the Storage API:
//   SPACE_CALL_STACK_WITH_STORAGE=1 node e2e/helpers/prepare-commerce-stack.mjs
//   node --test e2e/care/care-attachment-verification.stack.mjs
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import {
  anon,
  dashboardRole,
  elevateToAal2,
  idem,
  prefix,
  rejects,
  rpc,
  service,
  setSettings,
  signedInUser,
  sql,
  status,
} from "./stack.mjs";

const BUCKET = "repair-private";
const actors = {};
const ids = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();

// A small, structurally valid JPEG (start marker, JFIF header, end marker).
const JPEG = Uint8Array.from([
  0xff,
  0xd8,
  0xff,
  0xe0,
  0x00,
  0x10,
  0x4a,
  0x46,
  0x49,
  0x46,
  0x00,
  ...new Array(48).fill(7),
  0xff,
  0xd9,
]);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function failsWith(client, name, args, code, detail) {
  const { error } = await client.rpc(name, args);
  assert.ok(error, `${name} should fail with ${code}`);
  assert.equal(error.message, code, `${name}: ${error.message} (${error.details})`);
  if (detail !== undefined) assert.equal(error.details, detail, `${name} detail`);
}

async function version(id) {
  const [row] = await sql`select version from public.repair_requests where id = ${id}`;
  return row.version;
}

async function staffRepair() {
  return rpc(actors.reception.client, "care_create_repair_request", {
    p_payload: {
      device: { device_type_id: ids.tablet },
      contact: { name: "Walk-in Customer", phone: "+961 70 000 000" },
      problem: { description: "Screen flickers" },
    },
    p_idempotency_key: idem(),
  });
}

async function assign(id, actor) {
  await rpc(actors.manager.client, "care_assign_technician", {
    p_repair_id: id,
    p_technician_user_id: actors[actor].user.id,
    p_expected_version: await version(id),
    p_reason: "Verification test",
  });
}

const prepare = (actor, repairId, overrides = {}) =>
  rpc(actors[actor].client, "care_prepare_attachment", {
    p_repair_id: repairId,
    p_payload: {
      kind: "damage",
      mime_type: "image/jpeg",
      size_bytes: JPEG.length,
      file_name: "IMG_0001.JPG",
      ...overrides,
    },
  });

/** Uploads through the real Storage API as the actor. */
const put = (actor, path, bytes = JPEG, contentType = "image/jpeg", options = {}) =>
  (actor ? actors[actor].client : anon).storage
    .from(BUCKET)
    .upload(path, new Blob([bytes], { type: contentType }), {
      contentType,
      upsert: false,
      ...options,
    });

const download = (actor, path) =>
  (actor ? actors[actor].client : anon).storage.from(BUCKET).download(path);

async function readable(actor, path) {
  const { data, error } = await download(actor, path);
  return !error && data instanceof Blob;
}

const verify = (attachmentId, size = JPEG.length, hash = sha256(JPEG)) =>
  rpc(service, "care_record_attachment_verification", {
    p_attachment_id: attachmentId,
    p_size_bytes: size,
    p_sha256: hash,
  });

const confirm = (actor, attachmentId) =>
  rpc(actors[actor].client, "care_confirm_attachment", { p_attachment_id: attachmentId });

const scan = (attachmentId, result, signature = null) =>
  rpc(service, "care_record_attachment_scan", {
    p_attachment_id: attachmentId,
    p_result: result,
    p_engine: "test-scanner",
    p_signature: signature,
  });

/** Reserve, upload through Storage, verify and confirm. */
async function ready(actor, repairId) {
  const row = await prepare(actor, repairId);
  const { error } = await put(actor, row.storage_path);
  assert.ifError(error);
  await verify(row.id);
  return confirm(actor, row.id);
}

before(async () => {
  const health = await fetch(new URL("/storage/v1/status", status.API_URL));
  assert.ok(
    health.ok,
    "start the stack with SPACE_CALL_STACK_WITH_STORAGE=1 (Storage API missing)",
  );
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  });
  const staff = ["admin", "manager", "reception", "techA", "techB", "finance"];
  for (const name of [...staff, "customerA", "customerB"]) {
    actors[name] = await signedInUser(`verify-${name}`);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  for (const name of staff) await elevateToAal2(actors[name].client);
  for (const [name, capabilities] of [
    ["manager", ["care.manage"]],
    ["reception", ["care.reception"]],
    ["techA", ["care.technician"]],
    ["techB", ["care.technician"]],
    ["finance", ["care.finance"]],
  ]) {
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: actors[name].user.id,
      p_display_name: name,
      p_capabilities: capabilities,
      p_is_active: true,
    });
  }
  const save = (kind, payload) =>
    rpc(actors.manager.client, "care_save_catalog_entry", {
      p_kind: kind,
      p_id: null,
      p_payload: payload,
    });
  ids.category = (
    await save("category", { slug: slug("tablets"), name_en: "Tablets", name_ar: "أجهزة لوحية" })
  ).id;
  ids.tablet = (
    await save("type", {
      category_id: ids.category,
      slug: slug("tablet"),
      name_en: "Tablet",
      name_ar: "جهاز لوحي",
    })
  ).id;
});

after(async () => {
  await sql.end({ timeout: 5 });
});

describe("byte verification before confirmation", () => {
  let repair;
  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("a stored file cannot be confirmed until its bytes were verified", async () => {
    const row = await prepare("reception", repair.id);
    assert.ifError((await put("reception", row.storage_path)).error);
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: row.id },
      "care_attachment_not_verified",
    );
    const verified = await verify(row.id);
    assert.ok(verified.verified_at);
    assert.equal(verified.verified_size_bytes, JPEG.length);
    assert.equal(verified.verified_sha256, sha256(JPEG));
    const confirmed = await confirm("reception", row.id);
    assert.equal(confirmed.size_bytes, JPEG.length);
    assert.equal(confirmed.scan_status, "pending");
  });

  test("verification must match the stored object's real size and type", async () => {
    const row = await prepare("reception", repair.id);
    // Real Storage computes the size from the bytes it received.
    assert.ifError((await put("reception", row.storage_path)).error);
    await failsWith(
      service,
      "care_record_attachment_verification",
      { p_attachment_id: row.id, p_size_bytes: JPEG.length + 1, p_sha256: sha256(JPEG) },
      "care_attachment_invalid",
      "verification",
    );
    await failsWith(
      service,
      "care_record_attachment_verification",
      { p_attachment_id: row.id, p_size_bytes: JPEG.length, p_sha256: "not-a-hash" },
      "care_attachment_invalid",
      "verification",
    );
    const before = await prepare("reception", repair.id);
    await failsWith(
      service,
      "care_record_attachment_verification",
      { p_attachment_id: before.id, p_size_bytes: JPEG.length, p_sha256: sha256(JPEG) },
      "care_attachment_not_uploaded",
    );
    // A declared PNG stored under a JPEG content type: Storage records the
    // type it was sent, and the database refuses the mismatch.
    const png = await prepare("reception", repair.id, {
      mime_type: "image/png",
      file_name: "a.png",
    });
    assert.ifError((await put("reception", png.storage_path, JPEG, "image/jpeg")).error);
    await failsWith(
      service,
      "care_record_attachment_verification",
      { p_attachment_id: png.id, p_size_bytes: JPEG.length, p_sha256: sha256(JPEG) },
      "care_attachment_invalid",
      "verification",
    );
  });

  test("verification is recorded once and only by the service role", async () => {
    const row = await prepare("reception", repair.id);
    assert.ifError((await put("reception", row.storage_path)).error);
    const first = await verify(row.id);
    const again = await verify(row.id);
    assert.equal(again.verified_at, first.verified_at);
    await failsWith(
      service,
      "care_record_attachment_verification",
      { p_attachment_id: row.id, p_size_bytes: JPEG.length, p_sha256: "b".repeat(64) },
      "care_attachment_immutable",
    );
    for (const client of [actors.reception.client, actors.admin.client, anon]) {
      for (const [name, args] of [
        [
          "care_record_attachment_verification",
          { p_attachment_id: row.id, p_size_bytes: 1, p_sha256: "c".repeat(64) },
        ],
        ["care_reject_attachment_upload", { p_attachment_id: row.id, p_reason: "truncated" }],
        [
          "care_record_attachment_scan",
          { p_attachment_id: row.id, p_result: "clean", p_engine: "x" },
        ],
        ["care_attachments_awaiting_scan", { p_limit: 5 }],
      ]) {
        await rejects(client, name, args, /permission denied/);
      }
    }
    // Direct table writes stay closed.
    await assert.rejects(
      sql.begin(async (tx) => {
        await tx.unsafe("set local role authenticated");
        await tx`update private.repair_attachments set verified_at = now() where id = ${row.id}`;
      }),
      /permission denied/,
    );
  });

  test("the upload target answers only the uploader's own open reservation", async () => {
    const row = await prepare("techA", repair.id);
    const target = await rpc(actors.techA.client, "care_attachment_upload_target", {
      p_attachment_id: row.id,
    });
    assert.deepEqual(target, {
      id: row.id,
      storage_path: row.storage_path,
      mime_type: "image/jpeg",
      declared_size_bytes: JPEG.length,
      verified: false,
    });
    for (const actor of ["reception", "manager", "techB", "finance", "customerA"]) {
      await failsWith(
        actors[actor].client,
        "care_attachment_upload_target",
        { p_attachment_id: row.id },
        "care_attachment_not_found",
      );
    }
    await rejects(
      anon,
      "care_attachment_upload_target",
      { p_attachment_id: row.id },
      /permission denied/,
    );
    const done = await ready("techA", repair.id);
    await failsWith(
      actors.techA.client,
      "care_attachment_upload_target",
      { p_attachment_id: done.id },
      "care_attachment_not_found",
    );
  });

  test("a refused upload is closed with its reason and its object can be removed", async () => {
    const row = await prepare("reception", repair.id);
    assert.ifError(
      (
        await put(
          "reception",
          row.storage_path,
          new TextEncoder().encode("<script>x</script>"),
          "image/jpeg",
        )
      ).error,
    );
    await failsWith(
      service,
      "care_reject_attachment_upload",
      { p_attachment_id: row.id, p_reason: "made up" },
      "care_attachment_invalid",
      "reason",
    );
    const rejected = await rpc(service, "care_reject_attachment_upload", {
      p_attachment_id: row.id,
      p_reason: "signature_mismatch",
    });
    assert.ok(rejected.archived_at);
    assert.equal(rejected.archive_reason, "Upload refused: signature_mismatch");
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: row.id },
      "care_attachment_not_found",
    );
    // The Edge Function removes the bytes with the service role.
    const removed = await service.storage.from(BUCKET).remove([row.storage_path]);
    assert.ifError(removed.error);
    const [{ n }] =
      await sql`select count(*)::int as n from storage.objects where bucket_id = ${BUCKET} and name = ${row.storage_path}`;
    assert.equal(n, 0);
  });
});

describe("quarantine: nothing reaches a customer before a clean scan", () => {
  let repair;
  let owned;
  before(async () => {
    repair = await staffRepair();
    const submitted = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerA.user.id,
      p_payload: {
        device: { device_type_id: ids.tablet },
        contact: { name: "A", phone: "70111222" },
        problem: { description: "Cracked screen" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    const [row] =
      await sql`select id from public.repair_requests where reference = ${submitted.reference}`;
    owned = { id: row.id, reference: submitted.reference };
    await rpc(actors.reception.client, "care_transition_status", {
      p_repair_id: owned.id,
      p_to_status: "received",
      p_expected_version: await version(owned.id),
    });
  });

  test("a file cannot be reserved as shared", async () => {
    await failsWith(
      actors.reception.client,
      "care_prepare_attachment",
      {
        p_repair_id: repair.id,
        p_payload: {
          kind: "damage",
          visibility: "customer",
          mime_type: "image/jpeg",
          size_bytes: 10,
          file_name: "a.jpg",
        },
      },
      "care_attachment_not_scanned",
    );
  });

  test("sharing waits for a clean scan; a failed scan keeps it waiting", async () => {
    const file = await ready("reception", repair.id);
    const share = (row) =>
      actors.reception.client.rpc("care_set_attachment_visibility", {
        p_attachment_id: row.id,
        p_visibility: "customer",
        p_expected_version: row.version,
      });
    assert.equal((await share(file)).error?.message, "care_attachment_not_scanned");
    const failed = await scan(file.id, "failed");
    assert.equal(failed.scan_status, "failed");
    assert.equal((await share(failed)).error?.message, "care_attachment_not_scanned");
    const clean = await scan(file.id, "clean");
    assert.equal(clean.scan_status, "clean");
    const shared = await share(clean);
    assert.ifError(shared.error);
    assert.equal(shared.data.visibility, "customer");
    // A clean result is final.
    await failsWith(
      service,
      "care_record_attachment_scan",
      { p_attachment_id: file.id, p_result: "infected", p_engine: "x", p_signature: "Eicar" },
      "care_attachment_not_found",
    );
  });

  test("the owner view and the download path show only clean, shared files", async () => {
    const clean = await ready("reception", owned.id);
    const cleanScanned = await scan(clean.id, "clean");
    const shared = await rpc(actors.reception.client, "care_set_attachment_visibility", {
      p_attachment_id: clean.id,
      p_visibility: "customer",
      p_expected_version: cleanScanned.version,
    });
    // Defence in depth: a row marked shared without a clean scan (only possible
    // with direct database access) is still hidden.
    const pending = await ready("reception", owned.id);
    await sql`update private.repair_attachments set visibility = 'customer' where id = ${pending.id}`;

    const view = await rpc(service, "care_customer_repair_internal", {
      p_user_id: actors.customerA.user.id,
      p_reference: owned.reference,
    });
    assert.deepEqual(
      view.attachments.map((a) => a.id),
      [shared.id],
    );
    const ask = (id) =>
      rpc(service, "care_customer_attachment_internal", {
        p_user_id: actors.customerA.user.id,
        p_reference: owned.reference,
        p_attachment_id: id,
      });
    assert.deepEqual(await ask(shared.id), {
      storage_path: shared.storage_path,
      mime_type: "image/jpeg",
    });
    assert.equal(await ask(pending.id), null);
  });

  test("an infected file is archived, unshared and unreadable for everyone", async () => {
    await assign(repair.id, "techA");
    const file = await ready("techA", repair.id);
    await failsWith(
      service,
      "care_record_attachment_scan",
      { p_attachment_id: file.id, p_result: "infected", p_engine: "test-scanner" },
      "care_attachment_invalid",
      "signature",
    );
    const infected = await scan(file.id, "infected", "Eicar-Test-Signature");
    assert.equal(infected.scan_status, "infected");
    assert.equal(infected.visibility, "internal");
    assert.ok(infected.archived_at);
    assert.equal(infected.archive_reason, "Malware found by test-scanner");
    for (const actor of ["techA", "reception", "manager", "admin"]) {
      assert.equal(await readable(actor, file.storage_path), false, actor);
      const view = await rpc(actors[actor].client, "care_get_repair", { p_repair_id: repair.id });
      assert.ok(!view.attachments.some((a) => a.id === file.id), actor);
    }
  });

  test("the scanner queue lists confirmed files still waiting, oldest first", async () => {
    const waiting = await ready("reception", repair.id);
    // Earlier suites leave files waiting; scan them like a scanner would until
    // this one comes up, checking the order on the way.
    let entry;
    let queue = [];
    for (let round = 0; round < 50 && !entry; round += 1) {
      queue = await rpc(service, "care_attachments_awaiting_scan", { p_limit: 100 });
      entry = queue.find((item) => item.id === waiting.id);
      if (!entry) for (const item of queue) await scan(item.id, "clean");
    }
    assert.deepEqual(entry, {
      id: waiting.id,
      storage_path: waiting.storage_path,
      mime_type: "image/jpeg",
      size_bytes: JPEG.length,
      verified_sha256: sha256(JPEG),
      scan_status: "pending",
    });
    assert.ok(queue.every((item) => ["pending", "failed"].includes(item.scan_status)));
    const unconfirmed = await prepare("reception", repair.id);
    assert.ok(
      !(await rpc(service, "care_attachments_awaiting_scan", { p_limit: 100 })).some(
        (i) => i.id === unconfirmed.id,
      ),
    );
    assert.ok((await rpc(service, "care_attachments_awaiting_scan", { p_limit: 0 })).length <= 1);
  });
});

describe("real Storage API", () => {
  let repair;
  let otherRepair;
  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
    otherRepair = await staffRepair();
    await assign(otherRepair.id, "techB");
  });

  test("upload goes only into your own reservation, once", async () => {
    const row = await prepare("techA", repair.id);
    assert.ifError((await put("techA", row.storage_path)).error);
    // Overwrite and upsert are refused.
    assert.ok((await put("techA", row.storage_path)).error, "second upload refused");
    assert.ok(
      (await put("techA", row.storage_path, JPEG, "image/jpeg", { upsert: true })).error,
      "upsert refused",
    );
    // Another person, another name, anonymous: refused.
    const other = await prepare("techA", repair.id);
    assert.ok((await put("reception", other.storage_path)).error, "not your reservation");
    assert.ok((await put(null, other.storage_path)).error, "anonymous");
    assert.ok(
      (await put("techA", `repairs/${repair.id}/${randomUUID()}.jpg`)).error,
      "unreserved name",
    );
    // The bucket refuses types outside its allowlist, whatever the reservation.
    const svg = await prepare("techA", repair.id);
    assert.ok(
      (await put("techA", svg.storage_path, new TextEncoder().encode("<svg/>"), "image/svg+xml"))
        .error,
      "svg refused",
    );
  });

  test("download: the uploader before confirmation; the internal-notes group after", async () => {
    const row = await prepare("techA", repair.id);
    assert.ifError((await put("techA", row.storage_path)).error);
    assert.equal(await readable("techA", row.storage_path), true);
    for (const actor of ["reception", "manager", "admin", "techB", "finance", "customerA", null]) {
      assert.equal(await readable(actor, row.storage_path), false, `${actor} before confirmation`);
    }
    await verify(row.id);
    await confirm("techA", row.id);
    const { data } = await download("reception", row.storage_path);
    assert.deepEqual(
      new Uint8Array(await data.arrayBuffer()),
      JPEG,
      "the bytes come back unchanged",
    );
    for (const actor of ["techA", "reception", "manager", "admin"]) {
      assert.equal(await readable(actor, row.storage_path), true, actor);
    }
    for (const actor of ["techB", "finance", "customerA", "customerB", null]) {
      assert.equal(await readable(actor, row.storage_path), false, String(actor));
    }
  });

  test("isolation: a technician reads only the repairs they are assigned to", async () => {
    const mine = await ready("techA", repair.id);
    const theirs = await ready("techB", otherRepair.id);
    assert.equal(await readable("techA", mine.storage_path), true);
    assert.equal(await readable("techA", theirs.storage_path), false);
    assert.equal(await readable("techB", theirs.storage_path), true);
    assert.equal(await readable("techB", mine.storage_path), false);
    const { data: listed } = await actors.techA.client.storage
      .from(BUCKET)
      .list(`repairs/${otherRepair.id}`);
    assert.deepEqual(listed ?? [], [], "listing another repair shows nothing");
  });

  test("signed links: staff who can read get one that works; others get none", async () => {
    const file = await ready("reception", repair.id);
    const signed = await actors.reception.client.storage
      .from(BUCKET)
      .createSignedUrl(file.storage_path, 60);
    assert.ifError(signed.error);
    const response = await fetch(signed.data.signedUrl);
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), JPEG);
    for (const actor of ["techB", "finance", "customerA"]) {
      const denied = await actors[actor].client.storage
        .from(BUCKET)
        .createSignedUrl(file.storage_path, 60);
      assert.ok(denied.error, actor);
    }
    const tampered = signed.data.signedUrl.replace(/token=[^&]+/, "token=forged");
    assert.notEqual((await fetch(tampered)).status, 200);
  });

  test("deletion: no client can delete a stored file; the service role can", async () => {
    const file = await ready("techA", repair.id);
    for (const actor of ["techA", "reception", "manager", "admin"]) {
      await actors[actor].client.storage.from(BUCKET).remove([file.storage_path]);
      const [{ n }] =
        await sql`select count(*)::int as n from storage.objects where bucket_id = ${BUCKET} and name = ${file.storage_path}`;
      assert.equal(n, 1, `${actor} could not delete`);
    }
    const moved = await actors.manager.client.storage
      .from(BUCKET)
      .move(file.storage_path, `repairs/${repair.id}/moved.jpg`);
    assert.ok(moved.error, "no move");
    assert.ifError((await service.storage.from(BUCKET).remove([file.storage_path])).error);
    assert.equal(await readable("reception", file.storage_path), false);
  });
});

describe("rollback", () => {
  test("the rollback restores the Phase 3B functions and removes only what this migration added", async () => {
    const rollback = await readFile(
      new URL(
        "../../supabase/rollbacks/20261220210000_care_attachment_verification.down.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const ABORT = new Error("abort");
    await assert.rejects(
      sql.begin(async (tx) => {
        await tx.unsafe(rollback);
        const [left] = await tx`
          select
            to_regprocedure('public.care_record_attachment_scan(uuid, text, text, text)') as scan,
            to_regprocedure('public.care_attachment_upload_target(uuid)') as target,
            to_regprocedure('public.care_prepare_attachment(uuid, jsonb)') as prepare,
            (select count(*)::int from information_schema.columns
              where table_schema = 'private' and table_name = 'repair_attachments'
                and column_name in ('verified_at', 'scan_status')) as columns`;
        assert.equal(left.scan, null);
        assert.equal(left.target, null);
        assert.ok(left.prepare, "3B stays");
        assert.equal(left.columns, 0);
        await tx.unsafe(rollback);
        throw ABORT;
      }),
      (error) => error === ABORT,
    );
  });
});
