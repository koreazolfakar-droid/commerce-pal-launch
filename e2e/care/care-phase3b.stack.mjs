// Space Call Care Phase 3B: attachments and photos. Who may reserve, upload,
// read, share and archive repair files, what the bucket and its policies
// allow, and what the customer sees.
//
// Storage API is not part of the local stack, so object reads and writes run
// in SQL with the same role and JWT claims the Storage API sets for a signed-in
// user. That exercises exactly the storage.objects RLS policies it relies on.
// Run against the LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-phase3b.stack.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
} from "./stack.mjs";

const BUCKET = "repair-private";
const MB = 1024 * 1024;
const actors = {};
const ids = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();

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

async function version(id) {
  const [row] = await sql`select version from public.repair_requests where id = ${id}`;
  return row.version;
}

async function transition(actor, id, to, extra = {}) {
  return rpc(actors[actor].client, "care_transition_status", {
    p_repair_id: id,
    p_to_status: to,
    p_expected_version: await version(id),
    ...extra,
  });
}

async function assign(id, actor) {
  await rpc(actors.manager.client, "care_assign_technician", {
    p_repair_id: id,
    p_technician_user_id: actors[actor].user.id,
    p_expected_version: await version(id),
    p_reason: "Phase 3B test",
  });
}

const photo = (overrides = {}) => ({
  kind: "damage",
  visibility: "internal",
  mime_type: "image/jpeg",
  size_bytes: 120000,
  file_name: "IMG_0001.JPG",
  caption: "Cracked corner",
  ...overrides,
});

const prepare = (actor, repairId, overrides = {}) =>
  rpc(actors[actor].client, "care_prepare_attachment", {
    p_repair_id: repairId,
    p_payload: photo(overrides),
  });

const confirm = (actor, attachmentId) =>
  rpc(actors[actor].client, "care_confirm_attachment", { p_attachment_id: attachmentId });

const SHA256 = "a".repeat(64);

/** What the care-attachments Edge Function records once the stored bytes check out. */
const verify = (attachmentId, size) =>
  rpc(service, "care_record_attachment_verification", {
    p_attachment_id: attachmentId,
    p_size_bytes: size,
    p_sha256: SHA256,
  });

/** A clean malware-scan result, as a scanner would record it. */
const markClean = (attachmentId) =>
  rpc(service, "care_record_attachment_scan", {
    p_attachment_id: attachmentId,
    p_result: "clean",
    p_engine: "test-scanner",
  });

/** Asserts the RPC fails with exactly this code and, when given, this detail. */
async function failsWith(client, name, args, code, detail) {
  const { error } = await client.rpc(name, args);
  assert.ok(error, `${name} should fail with ${code}`);
  assert.equal(error.message, code, `${name}: ${error.message} (${error.details})`);
  if (detail !== undefined) assert.equal(error.details, detail, `${name} detail`);
}

/** The JWT claims of the actor's current session, as the Storage API forwards them. */
async function claimsOf(actor) {
  const { data } = await actor.client.auth.getSession();
  const token = data.session.access_token;
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
}

/** Runs SQL as the Storage API would for this actor (null: anonymous). */
async function asUser(actorName, work) {
  const claims = actorName ? await claimsOf(actors[actorName]) : { role: "anon" };
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
    await tx.unsafe(`set local role ${actorName ? "authenticated" : "anon"}`);
    return work(tx);
  });
}

/** An upload as the Storage API performs it: insert ... returning. */
const upload = (actorName, name, meta = {}) =>
  asUser(actorName, async (tx) => {
    const claims = actorName ? await claimsOf(actors[actorName]) : {};
    const metadata = { size: 120000, mimetype: "image/jpeg", ...meta };
    return tx`
      insert into storage.objects (bucket_id, name, owner_id, metadata)
      values (${BUCKET}, ${name}, ${claims.sub ?? null}, ${tx.json(metadata)})
      returning id`;
  });

async function uploadRefused(actorName, name, meta) {
  await assert.rejects(upload(actorName, name, meta), (error) => {
    assert.match(error.message, /row-level security|duplicate key|permission denied/);
    return true;
  });
}

const canRead = async (actorName, name) =>
  (
    await asUser(
      actorName,
      (tx) => tx`select id from storage.objects where bucket_id = ${BUCKET} and name = ${name}`,
    )
  ).length === 1;

const objectCount = async (name) =>
  (
    await sql`select count(*)::int as n from storage.objects where bucket_id = ${BUCKET} and name = ${name}`
  )[0].n;

/**
 * Reserve, upload, verify and confirm: a ready attachment. A file asked for as
 * "customer" is scanned clean and then shared, since nothing starts shared.
 */
async function attached(actor, repairId, overrides = {}) {
  const { visibility, ...rest } = overrides;
  const row = await prepare(actor, repairId, rest);
  const declared = photo(rest);
  await upload(actor, row.storage_path, {
    size: declared.size_bytes,
    mimetype: declared.mime_type,
  });
  await verify(row.id, declared.size_bytes);
  const confirmed = await confirm(actor, row.id);
  if (visibility !== "customer") return confirmed;
  const clean = await markClean(confirmed.id);
  return rpc(actors[actor].client, "care_set_attachment_visibility", {
    p_attachment_id: clean.id,
    p_visibility: "customer",
    p_expected_version: clean.version,
  });
}

before(async () => {
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  });
  const staff = ["admin", "manager", "lead", "reception", "techA", "techB", "finance", "reports"];
  for (const name of [...staff, "customerA", "customerB"]) {
    actors[name] = await signedInUser(`3b-${name}`);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  for (const name of staff) await elevateToAal2(actors[name].client);
  for (const [name, capabilities] of [
    ["manager", ["care.manage"]],
    ["lead", ["care.manage", "care.technician"]],
    ["reception", ["care.reception"]],
    ["techA", ["care.technician"]],
    ["techB", ["care.technician"]],
    ["finance", ["care.finance"]],
    ["reports", ["care.reports"]],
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

describe("bucket and storage policies", () => {
  test("repair-private is private, 50 MB, with the MIME allowlist", async () => {
    const [bucket] = await sql`
      select public, file_size_limit, allowed_mime_types from storage.buckets where id = ${BUCKET}`;
    assert.ok(bucket, "the bucket exists");
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 50 * MB);
    assert.deepEqual([...bucket.allowed_mime_types].sort(), [
      "application/pdf",
      "image/heic",
      "image/heif",
      "image/jpeg",
      "image/png",
      "image/webp",
      "video/mp4",
      "video/quicktime",
      "video/webm",
    ]);
  });

  test("only SELECT and INSERT policies reach repair-private, for authenticated only", async () => {
    const policies = await sql`
      select policyname, cmd, roles::text[] as roles from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and (coalesce(qual, '') || coalesce(with_check, '')) like ${"%" + BUCKET + "%"}
      order by cmd`;
    assert.deepEqual(
      policies.map((p) => [p.cmd, p.roles]),
      [
        ["INSERT", ["authenticated"]],
        ["SELECT", ["authenticated"]],
      ],
    );
    // No policy for every bucket at once can open repair-private either.
    const open = await sql`
      select policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and coalesce(qual, '') not like '%bucket_id%' and coalesce(with_check, '') not like '%bucket_id%'`;
    assert.deepEqual(
      open.map((p) => p.policyname),
      [],
    );
  });
});

describe("reserving an upload", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("the internal-notes group may reserve; the server picks the object name", async () => {
    for (const actor of ["reception", "manager", "admin", "techA"]) {
      const row = await prepare(actor, repair.id);
      assert.equal(row.storage_path, `repairs/${repair.id}/${row.id}.jpg`);
      assert.equal(row.uploaded_by, actors[actor].user.id);
      assert.equal(row.confirmed_at, null);
      assert.equal(row.visibility, "internal");
      assert.equal(row.file_name, "IMG_0001.JPG");
      assert.equal(row.declared_size_bytes, 120000);
    }
    const extensions = {
      "image/png": "png",
      "image/webp": "webp",
      "image/heic": "heic",
      "image/heif": "heif",
      "video/mp4": "mp4",
      "video/webm": "webm",
      "video/quicktime": "mov",
      "application/pdf": "pdf",
    };
    for (const [mime, extension] of Object.entries(extensions)) {
      const row = await prepare("manager", repair.id, {
        mime_type: mime,
        file_name: "../../x.exe",
      });
      assert.equal(row.storage_path, `repairs/${repair.id}/${row.id}.${extension}`);
    }
  });

  test("finance, reports, other technicians, customers and anon cannot reserve", async () => {
    const args = { p_repair_id: repair.id, p_payload: photo() };
    await failsWith(
      actors.finance.client,
      "care_prepare_attachment",
      args,
      "care_permission_denied",
    );
    await failsWith(
      actors.reports.client,
      "care_prepare_attachment",
      args,
      "care_permission_denied",
    );
    await failsWith(actors.techB.client, "care_prepare_attachment", args, "care_repair_not_found");
    await failsWith(
      actors.customerA.client,
      "care_prepare_attachment",
      args,
      "care_permission_denied",
    );
    await rejects(anon, "care_prepare_attachment", args, /permission denied/);
    await failsWith(
      actors.manager.client,
      "care_prepare_attachment",
      { p_repair_id: randomUUID(), p_payload: photo() },
      "care_repair_not_found",
    );
  });

  test("every field is validated, with the field name as detail", async () => {
    const cases = [
      [[], "payload"],
      [photo({ kind: "approval" }), "kind"],
      [photo({ kind: 3 }), "kind"],
      [photo({ kind: null }), "kind"],
      [photo({ visibility: "public" }), "visibility"],
      [photo({ mime_type: "image/svg+xml" }), "mime_type"],
      [photo({ mime_type: "text/html" }), "mime_type"],
      [photo({ mime_type: "IMAGE/JPEG" }), "mime_type"],
      [photo({ mime_type: null }), "mime_type"],
      [photo({ size_bytes: 0 }), "size_bytes"],
      [photo({ size_bytes: -1 }), "size_bytes"],
      [photo({ size_bytes: "100" }), "size_bytes"],
      [photo({ size_bytes: 1.5 }), "size_bytes"],
      [photo({ size_bytes: 15 * MB + 1 }), "size_bytes"],
      [photo({ mime_type: "application/pdf", size_bytes: 15 * MB + 1 }), "size_bytes"],
      [photo({ mime_type: "video/mp4", size_bytes: 50 * MB + 1 }), "size_bytes"],
      [photo({ file_name: "" }), "file_name"],
      [photo({ file_name: "x".repeat(201) }), "file_name"],
      [photo({ file_name: 7 }), "file_name"],
      [photo({ caption: "x".repeat(501) }), "caption"],
      [photo({ caption: 5 }), "caption"],
    ];
    for (const [payload, detail] of cases) {
      await failsWith(
        actors.reception.client,
        "care_prepare_attachment",
        { p_repair_id: repair.id, p_payload: payload },
        "care_attachment_invalid",
        detail,
      );
    }
    const video = await prepare("reception", repair.id, {
      mime_type: "video/mp4",
      size_bytes: 50 * MB,
    });
    assert.equal(video.declared_size_bytes, 50 * MB);
    const noCaption = await prepare("reception", repair.id, {
      caption: null,
      visibility: undefined,
    });
    assert.equal(noCaption.caption, null);
    assert.equal(noCaption.visibility, "internal");
  });

  test("not while the device is only requested, or once cancelled", async () => {
    const requested = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerB.user.id,
      p_payload: {
        device: { device_type_id: ids.tablet },
        contact: { name: "B", phone: "70111333" },
        problem: { description: "No sound" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    const [{ id }] =
      await sql`select id from public.repair_requests where reference = ${requested.reference}`;
    const args = { p_repair_id: id, p_payload: photo() };
    await failsWith(
      actors.manager.client,
      "care_prepare_attachment",
      args,
      "care_attachment_status_invalid",
    );

    const cancelled = await staffRepair();
    await transition("reception", cancelled.id, "cancelled", {
      p_reason: "Customer changed their mind",
    });
    await failsWith(
      actors.manager.client,
      "care_prepare_attachment",
      { p_repair_id: cancelled.id, p_payload: photo() },
      "care_attachment_status_invalid",
    );
  });

  test("at most 30 open reservations per uploader per hour", async () => {
    const own = await staffRepair();
    for (let i = 0; i < 30; i += 1) await prepare("lead", own.id);
    await failsWith(
      actors.lead.client,
      "care_prepare_attachment",
      { p_repair_id: own.id, p_payload: photo() },
      "care_attachment_limit",
    );
    // Another person is not affected.
    await prepare("reception", own.id);
  });

  test("at most 200 attachments per repair", async () => {
    const full = await staffRepair();
    await sql`
      insert into private.repair_attachments
        (repair_request_id, kind, visibility, storage_path, mime_type, declared_size_bytes,
         size_bytes, file_name, uploaded_by, confirmed_at,
         verified_at, verified_size_bytes, verified_sha256)
      select ${full.id}, 'progress', 'internal',
        'repairs/' || ${full.id} || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', 10, 10,
        'seed.jpg', ${actors.reception.user.id}, now(), now(), 10, ${SHA256}
      from generate_series(1, 200)`;
    await failsWith(
      actors.manager.client,
      "care_prepare_attachment",
      { p_repair_id: full.id, p_payload: photo() },
      "care_attachment_limit",
    );
  });
});

describe("uploading: only into your own reservation", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("the uploader writes the reserved name once; nobody overwrites or deletes it", async () => {
    const row = await prepare("reception", repair.id);
    const [object] = await upload("reception", row.storage_path);
    assert.ok(object.id);
    await uploadRefused("reception", row.storage_path);

    const updated = await asUser(
      "reception",
      (tx) => tx`
        update storage.objects set metadata = ${tx.json({ size: 1, mimetype: "image/png" })}
        where bucket_id = ${BUCKET} and name = ${row.storage_path} returning id`,
    );
    assert.equal(updated.length, 0, "no UPDATE policy: upsert is impossible");
    await asUser(
      "reception",
      (tx) =>
        tx`delete from storage.objects where bucket_id = ${BUCKET} and name = ${row.storage_path}`,
    ).catch(() => {});
    await asUser(
      "manager",
      (tx) =>
        tx`delete from storage.objects where bucket_id = ${BUCKET} and name = ${row.storage_path}`,
    ).catch(() => {});
    const [kept] = await sql`
      select metadata from storage.objects where bucket_id = ${BUCKET} and name = ${row.storage_path}`;
    assert.equal(kept.metadata.mimetype, "image/jpeg", "the object is unchanged");
  });

  test("nobody else writes into a reservation, and no other name is accepted", async () => {
    const row = await prepare("reception", repair.id);
    for (const actor of [
      "manager",
      "admin",
      "techA",
      "techB",
      "finance",
      "reports",
      "customerA",
      null,
    ]) {
      await uploadRefused(actor, row.storage_path);
    }
    await uploadRefused("reception", `repairs/${repair.id}/${randomUUID()}.jpg`);
    await uploadRefused("reception", `repairs/${repair.id}/${row.id}.png`);
    await uploadRefused("reception", `intake/${actors.reception.user.id}/${randomUUID()}.jpg`);
    assert.equal(await objectCount(row.storage_path), 0);
    await upload("reception", row.storage_path);
    assert.equal(await objectCount(row.storage_path), 1);
  });

  test("a reservation expires after an hour, and an archived one is closed", async () => {
    const stale = await prepare("reception", repair.id);
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update private.repair_attachments set created_at = now() - interval '61 minutes' where id = ${stale.id}`;
    });
    await uploadRefused("reception", stale.storage_path);

    const withdrawn = await prepare("reception", repair.id);
    await rpc(actors.manager.client, "care_archive_attachment", {
      p_attachment_id: withdrawn.id,
      p_reason: "Wrong repair",
      p_expected_version: withdrawn.version,
    });
    await uploadRefused("reception", withdrawn.storage_path);
  });

  test("a technician who loses the assignment loses the reservation", async () => {
    const own = await staffRepair();
    await assign(own.id, "techA");
    const row = await prepare("techA", own.id);
    await assign(own.id, "techB");
    await uploadRefused("techA", row.storage_path);
  });
});

describe("confirming an upload", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
  });

  test("refused before the upload, for anyone but the uploader, or with another type or size", async () => {
    const row = await prepare("reception", repair.id);
    const args = { p_attachment_id: row.id };
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      args,
      "care_attachment_not_uploaded",
    );
    await upload("reception", row.storage_path);
    await failsWith(
      actors.manager.client,
      "care_confirm_attachment",
      args,
      "care_attachment_not_found",
    );
    await failsWith(
      actors.finance.client,
      "care_confirm_attachment",
      args,
      "care_attachment_not_found",
    );
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: randomUUID() },
      "care_attachment_not_found",
    );

    const wrongType = await prepare("reception", repair.id);
    await upload("reception", wrongType.storage_path, { mimetype: "image/png" });
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: wrongType.id },
      "care_attachment_invalid",
      "mime_type",
    );

    const tooBig = await prepare("reception", repair.id);
    await upload("reception", tooBig.storage_path, { size: 15 * MB + 1 });
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: tooBig.id },
      "care_attachment_invalid",
      "size_bytes",
    );

    const empty = await prepare("reception", repair.id);
    await upload("reception", empty.storage_path, { size: 0 });
    await failsWith(
      actors.reception.client,
      "care_confirm_attachment",
      { p_attachment_id: empty.id },
      "care_attachment_invalid",
      "size_bytes",
    );
  });

  test("confirm records the real size and is idempotent", async () => {
    const row = await prepare("reception", repair.id, { size_bytes: 1000 });
    await upload("reception", row.storage_path, { size: 2048 });
    await verify(row.id, 2048);
    const first = await confirm("reception", row.id);
    assert.ok(first.confirmed_at);
    assert.equal(first.size_bytes, 2048);
    const again = await confirm("reception", row.id);
    assert.equal(again.confirmed_at, first.confirmed_at);
    assert.equal(again.version, first.version);
  });
});

describe("reading files", () => {
  let repair;
  let file;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
    file = await attached("reception", repair.id);
  });

  test("the internal-notes group reads; finance, reports, other technicians, customers and anon do not", async () => {
    for (const actor of ["reception", "manager", "admin", "techA"]) {
      assert.equal(await canRead(actor, file.storage_path), true, actor);
    }
    for (const actor of ["finance", "reports", "techB", "customerA", null]) {
      assert.equal(await canRead(actor, file.storage_path), false, String(actor));
    }
    // An unconfirmed upload has not had its bytes checked: only its uploader
    // reads it (insert ... returning needs that), nobody else.
    const pending = await prepare("techA", repair.id);
    await upload("techA", pending.storage_path);
    assert.equal(await canRead("techA", pending.storage_path), true);
    for (const actor of ["reception", "manager", "admin", "finance"]) {
      assert.equal(await canRead(actor, pending.storage_path), false, actor);
    }
  });

  test("reassignment moves read access, and an archived file is readable by nobody", async () => {
    await assign(repair.id, "techB");
    assert.equal(await canRead("techA", file.storage_path), false);
    assert.equal(await canRead("techB", file.storage_path), true);

    await rpc(actors.manager.client, "care_archive_attachment", {
      p_attachment_id: file.id,
      p_reason: "Blurry",
      p_expected_version: file.version,
    });
    for (const actor of ["reception", "manager", "admin", "techB"]) {
      assert.equal(await canRead(actor, file.storage_path), false, actor);
    }
    assert.equal(await objectCount(file.storage_path), 1, "archive keeps the object");
  });
});

describe("sharing and archiving", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("the uploader or a manager changes visibility; others cannot; versions are checked", async () => {
    const file = await markClean((await attached("techA", repair.id)).id);
    const shared = await rpc(actors.techA.client, "care_set_attachment_visibility", {
      p_attachment_id: file.id,
      p_visibility: "customer",
      p_expected_version: file.version,
    });
    assert.equal(shared.visibility, "customer");
    const hidden = await rpc(actors.manager.client, "care_set_attachment_visibility", {
      p_attachment_id: file.id,
      p_visibility: "internal",
      p_expected_version: shared.version,
    });
    assert.equal(hidden.visibility, "internal");

    const args = (extra) => ({
      p_attachment_id: file.id,
      p_visibility: "customer",
      p_expected_version: hidden.version,
      ...extra,
    });
    await failsWith(
      actors.reception.client,
      "care_set_attachment_visibility",
      args(),
      "care_permission_denied",
    );
    await failsWith(
      actors.finance.client,
      "care_set_attachment_visibility",
      args(),
      "care_attachment_not_found",
    );
    await failsWith(
      actors.techB.client,
      "care_set_attachment_visibility",
      args(),
      "care_attachment_not_found",
    );
    await failsWith(
      actors.manager.client,
      "care_set_attachment_visibility",
      args({ p_expected_version: shared.version }),
      "care_version_conflict",
    );
    await failsWith(
      actors.manager.client,
      "care_set_attachment_visibility",
      args({ p_expected_version: null }),
      "care_version_conflict",
    );
    await failsWith(
      actors.manager.client,
      "care_set_attachment_visibility",
      args({ p_visibility: "public" }),
      "care_attachment_invalid",
      "visibility",
    );

    const pending = await prepare("techA", repair.id);
    await failsWith(
      actors.techA.client,
      "care_set_attachment_visibility",
      {
        p_attachment_id: pending.id,
        p_visibility: "customer",
        p_expected_version: pending.version,
      },
      "care_attachment_not_uploaded",
    );
  });

  test("archive: managers only, with a reason; then nothing more changes", async () => {
    const file = await attached("reception", repair.id, { visibility: "customer" });
    const args = {
      p_attachment_id: file.id,
      p_reason: "Shows another customer's device",
      p_expected_version: file.version,
    };
    for (const actor of ["reception", "techA"]) {
      await failsWith(
        actors[actor].client,
        "care_archive_attachment",
        args,
        "care_permission_denied",
      );
    }
    await failsWith(
      actors.finance.client,
      "care_archive_attachment",
      args,
      "care_attachment_not_found",
    );
    await failsWith(
      actors.manager.client,
      "care_archive_attachment",
      { ...args, p_reason: "  " },
      "care_attachment_invalid",
      "reason",
    );
    await failsWith(
      actors.manager.client,
      "care_archive_attachment",
      { ...args, p_expected_version: null },
      "care_version_conflict",
    );
    const archived = await rpc(actors.manager.client, "care_archive_attachment", args);
    assert.ok(archived.archived_at);
    assert.equal(archived.archived_by, actors.manager.user.id);
    assert.equal(archived.archive_reason, "Shows another customer's device");

    await failsWith(
      actors.manager.client,
      "care_archive_attachment",
      { ...args, p_expected_version: archived.version },
      "care_attachment_not_found",
    );
    await failsWith(
      actors.manager.client,
      "care_set_attachment_visibility",
      { p_attachment_id: file.id, p_visibility: "internal", p_expected_version: archived.version },
      "care_attachment_not_found",
    );
  });

  test("the attachment record keeps its identity and is never deleted", async () => {
    const file = await attached("reception", repair.id);
    await assert.rejects(
      sql`delete from private.repair_attachments where id = ${file.id}`,
      /care_append_only/,
    );
    for (const change of [
      sql`update private.repair_attachments set storage_path = 'repairs/x/y.jpg' where id = ${file.id}`,
      sql`update private.repair_attachments set repair_request_id = ${randomUUID()} where id = ${file.id}`,
      sql`update private.repair_attachments set mime_type = 'application/pdf' where id = ${file.id}`,
      sql`update private.repair_attachments set uploaded_by = ${actors.manager.user.id} where id = ${file.id}`,
      sql`update private.repair_attachments set confirmed_at = null where id = ${file.id}`,
    ]) {
      await assert.rejects(change, /care_attachment_immutable/);
    }
    await assert.rejects(sql`truncate private.repair_attachments`, /care_append_only/);
  });

  test("no client role can touch the table directly", async () => {
    for (const actor of ["admin", "reception", null]) {
      await assert.rejects(
        asUser(actor, (tx) => tx`select * from private.repair_attachments limit 1`),
        /permission denied/,
      );
    }
  });
});

describe("views", () => {
  let repair;
  let customerRepair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("the staff view lists confirmed files for the internal-notes group only", async () => {
    const kept = await attached("reception", repair.id, { caption: "Intake front" });
    const pending = await prepare("reception", repair.id, { caption: "Not uploaded yet" });
    const archived = await attached("reception", repair.id, { caption: "Mistake" });
    await rpc(actors.manager.client, "care_archive_attachment", {
      p_attachment_id: archived.id,
      p_reason: "Mistake",
      p_expected_version: archived.version,
    });

    for (const actor of ["reception", "manager", "techA"]) {
      const view = await rpc(actors[actor].client, "care_get_repair", { p_repair_id: repair.id });
      assert.deepEqual(
        view.attachments.map((a) => a.id),
        [kept.id],
        `${actor} sees confirmed, non-archived files only`,
      );
      assert.equal(view.attachments[0].storage_path, kept.storage_path);
      assert.equal(view.attachments[0].caption, "Intake front");
      assert.ok(!JSON.stringify(view).includes(pending.id));
    }
    for (const actor of ["finance", "reports"]) {
      const view = await rpc(actors[actor].client, "care_get_repair", { p_repair_id: repair.id });
      assert.deepEqual(view.attachments, [], `${actor} sees no files`);
    }
  });

  test("the owner sees shared files only, with no path, name or uploader", async () => {
    customerRepair = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerA.user.id,
      p_payload: {
        device: { device_type_id: ids.tablet },
        contact: { name: "A", phone: "70111222" },
        problem: { description: "Cracked screen" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    const [{ id }] =
      await sql`select id from public.repair_requests where reference = ${customerRepair.reference}`;
    customerRepair.id = id;
    await transition("reception", id, "received");
    customerRepair.shared = await attached("reception", id, {
      visibility: "customer",
      caption: "Before repair",
      file_name: "secret-name.jpg",
    });
    customerRepair.internal = await attached("reception", id, { caption: "Internal only" });
    customerRepair.pending = await prepare("reception", id, { caption: "Pending" });
    const withdrawn = await attached("reception", id, {
      visibility: "customer",
      caption: "Withdrawn",
    });
    await rpc(actors.manager.client, "care_archive_attachment", {
      p_attachment_id: withdrawn.id,
      p_reason: "Wrong photo",
      p_expected_version: withdrawn.version,
    });
    customerRepair.withdrawn = withdrawn;

    const own = await rpc(service, "care_customer_repair_internal", {
      p_user_id: actors.customerA.user.id,
      p_reference: customerRepair.reference,
    });
    assert.equal(own.attachments.length, 1);
    assert.deepEqual(Object.keys(own.attachments[0]).sort(), [
      "caption",
      "created_at",
      "id",
      "kind",
      "mime_type",
    ]);
    assert.equal(own.attachments[0].id, customerRepair.shared.id);
    const text = JSON.stringify(own);
    for (const secret of [
      customerRepair.shared.storage_path,
      "secret-name.jpg",
      "Internal only",
      "Pending",
      "Withdrawn",
      actors.reception.user.id,
    ]) {
      assert.ok(!text.includes(secret), `owner view leaked ${secret}`);
    }
  });

  test("public tracking shows no attachments", async () => {
    const tracked = await rpc(service, "care_public_track_internal", {
      p_reference: customerRepair.reference,
      p_secret: customerRepair.tracking_secret,
    });
    assert.ok(tracked, "the tracking code still works");
    assert.ok(!("attachments" in tracked));
    assert.ok(!JSON.stringify(tracked).includes(customerRepair.shared.id));
  });

  test("the customer download path answers only for the owner's shared file", async () => {
    const ask = (user, attachmentId, reference = customerRepair.reference) =>
      rpc(service, "care_customer_attachment_internal", {
        p_user_id: actors[user].user.id,
        p_reference: reference,
        p_attachment_id: attachmentId,
      });
    assert.deepEqual(await ask("customerA", customerRepair.shared.id), {
      storage_path: customerRepair.shared.storage_path,
      mime_type: "image/jpeg",
    });
    assert.equal(await ask("customerB", customerRepair.shared.id), null);
    for (const other of [
      customerRepair.internal,
      customerRepair.pending,
      customerRepair.withdrawn,
    ]) {
      assert.equal(await ask("customerA", other.id), null);
    }
    assert.equal(await ask("customerA", randomUUID()), null);
    // A shared file of another repair cannot be fetched through this reference.
    const elsewhere = await attached("reception", repair.id, { visibility: "customer" });
    assert.equal(await ask("customerA", elsewhere.id), null);

    for (const client of [anon, actors.customerA.client, actors.admin.client]) {
      await rejects(
        client,
        "care_customer_attachment_internal",
        {
          p_user_id: actors.customerA.user.id,
          p_reference: customerRepair.reference,
          p_attachment_id: customerRepair.shared.id,
        },
        /permission denied/,
      );
    }

    await setSettings({ customer_portal_enabled: false });
    try {
      await failsWith(
        service,
        "care_customer_attachment_internal",
        {
          p_user_id: actors.customerA.user.id,
          p_reference: customerRepair.reference,
          p_attachment_id: customerRepair.shared.id,
        },
        "care_disabled",
      );
    } finally {
      await setSettings({ customer_portal_enabled: true });
    }
  });
});

describe("rollback", () => {
  const rollbackFile = (name) =>
    readFile(new URL(`../../supabase/rollbacks/${name}`, import.meta.url), "utf8");
  const ABORT = new Error("abort: keep the stack intact");

  async function inAbortedTransaction(work) {
    await assert.rejects(
      sql.begin(async (tx) => {
        await work(tx);
        throw ABORT;
      }),
      (error) => error === ABORT,
    );
  }

  test("3B rolls back cleanly and leaves 3A in place; then 3A and Phase 1 follow", async () => {
    const [repair] = await sql`select id from public.repair_requests limit 1`;
    await inAbortedTransaction(async (tx) => {
      await tx.unsafe(await rollbackFile("20261220210000_care_attachment_verification.down.sql"));
      await tx.unsafe(await rollbackFile("20261220200000_care_phase3b.down.sql"));
      const [left] = await tx`
        select
          to_regclass('private.repair_attachments') as attachments,
          to_regprocedure('public.care_prepare_attachment(uuid, jsonb)') as prepare,
          to_regprocedure('public.care_customer_attachment_internal(uuid, text, uuid)') as customer,
          to_regprocedure('private.care_can_read_attachment_object(text)') as policy_read,
          (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
            and (coalesce(qual, '') || coalesce(with_check, '')) like '%repair-private%') as policies,
          (select public from storage.buckets where id = 'repair-private') as bucket_public`;
      // Objects exist from the tests above, so the bucket stays (private, no policies).
      assert.deepEqual(left, {
        attachments: null,
        prepare: null,
        customer: null,
        policy_read: null,
        policies: 0,
        bucket_public: false,
      });
      const [{ view }] = await tx`select private.care_staff_repair_json(${repair.id}) as view`;
      assert.ok("diagnostics" in view, "3A stays");
      assert.ok(!("attachments" in view));
      // Running it twice is safe.
      await tx.unsafe(await rollbackFile("20261220200000_care_phase3b.down.sql"));
      await tx.unsafe(await rollbackFile("20261220190000_care_phase3a.down.sql"));
      await tx.unsafe(await rollbackFile("20261219200000_care_phase1.down.sql"));
    });
    const [still] = await sql`select to_regclass('private.repair_attachments') as t`;
    assert.ok(still.t, "the stack keeps 3B after the aborted rollback");
  });

  test("on an empty bucket the rollback removes the bucket too", async () => {
    await inAbortedTransaction(async (tx) => {
      await tx`select set_config('storage.allow_delete_query', 'true', true)`;
      await tx`delete from storage.objects where bucket_id = 'repair-private'`;
      await tx.unsafe(await rollbackFile("20261220210000_care_attachment_verification.down.sql"));
      await tx.unsafe(await rollbackFile("20261220200000_care_phase3b.down.sql"));
      const [left] =
        await tx`select count(*)::int as n from storage.buckets where id = 'repair-private'`;
      assert.equal(left.n, 0);
    });
  });
});
