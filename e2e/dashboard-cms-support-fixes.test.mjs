import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const md5 = (text) => createHash("md5").update(text, "utf8").digest("hex");
const MARKER = "-- ===== production statement below =====\n";

// CSC-01 (option A): production lists and accepts only `new` unpaid orders.
test("support add-item panel describes the orders production actually accepts", async () => {
  const ui = await read("src/components/support/SupportOrderAddition.tsx");
  assert.match(ui, /"Choose a new unpaid order\. Your total changes only after staff approval\."/);
  assert.match(ui, /"اختر طلبية جديدة غير مدفوعة\. لن يتغير الحساب إلا بعد موافقة الدعم\."/);
  assert.doesNotMatch(ui, /Choose a new or confirmed unpaid order/);
  assert.doesNotMatch(ui, /اختر طلبية جديدة أو مؤكدة/);
  // Exact server error messages stay translated for both function versions.
  assert.match(ui, /"Only new unpaid orders can be amended":\[/);
  assert.match(ui, /"Only new or confirmed unpaid orders can be amended":\[/);
  assert.match(ui, /const known = \/\^\(Only new unpaid orders can be amended\|Only new or confirmed unpaid orders can be amended\|/);
});

// CSC-02: the repo records the three support migrations production already ran.
const productionRecords = [
  ["20261129213455", "support_chat_key_rotation_v2"],
  ["20261129213845", "deny_service_role_direct_support_message_access"],
  ["20261130182631", "support_media_schema_disabled"],
];
// md5 of each production statements body, by migration version.
const productionBodyMd5 = {
  "20261129213455": "878d121421865dc8d7cdaecc0eb9b914",
  "20261129213845": "6700230393820fcaf9a3d217c47d5754",
  "20261130182631": "98c1b66cd7dee2301e4ccd5d254e2fb8",
};
test("production-only support migrations are recorded byte-for-byte under production versions", async () => {
  const names = await readdir(new URL("../supabase/migrations/", import.meta.url));
  for (const [version, name] of productionRecords) {
    const hash = productionBodyMd5[version];
    const file = `${version}_${name}.sql`;
    assert.ok(names.includes(file), `${file} exists`);
    assert.equal(names.filter((entry) => entry.startsWith(version + "_")).length, 1, `${version} is unique`);
    const text = await read(`supabase/migrations/${file}`);
    assert.match(text, /^-- PRODUCTION RECORD ONLY/);
    assert.match(text, /DO NOT re-apply it to production/);
    const at = text.indexOf(MARKER);
    assert.ok(at > 0, "marker present");
    assert.equal(md5(text.slice(at + MARKER.length)), hash, `${file} body equals production statements`);
  }
  // Same order as production: rotation and the service-role lock before the inbox workspace,
  // media after the v2 thread helpers it requires.
  const sorted = [...names].sort();
  const idx = (prefix) => sorted.findIndex((entry) => entry.startsWith(prefix));
  assert.ok(idx("20261129213455") < idx("20261129220000"));
  assert.ok(idx("20261129213845") < idx("20261129220000"));
  assert.ok(idx("20261130090701") < idx("20261130182631"));
});

test("CI commerce stack keeps installing the support rollouts from docs itself", async () => {
  const helper = await read("e2e/helpers/prepare-commerce-stack.mjs");
  for (const [version, name] of productionRecords) {
    assert.match(helper, new RegExp(`"${version}_${name}\\.sql"`));
  }
  assert.match(helper, /!productionRecordOnly\.has\(name\)/);
});

// CSC-03: live dashboard home/order-stats definitions recorded in the repo.
test("live dashboard home snapshot and order stats are recorded exactly as production runs them", async () => {
  const file = "supabase/migrations/20261225130300_record_live_dashboard_home_and_order_stats.sql";
  const sql = await read(file);
  const block = (name) => {
    const start = sql.indexOf(`-- live:${name}\n`);
    const end = sql.indexOf(`;\n-- end:${name}`);
    assert.ok(start >= 0 && end > start, `${name} block present`);
    return sql.slice(start + `-- live:${name}\n`.length, end);
  };
  assert.equal(md5(block("get_dashboard_home_snapshot")), "9550f0f8d75e6cb0172d7ea21b6621f2");
  assert.equal(md5(block("get_dashboard_order_stats")), "387e6b4a1125b474f3d1710b68ae7c76");
  assert.match(sql, /p_end - p_start > interval '90 days'/);
  assert.match(sql, /revoke all on function public\.get_dashboard_home_snapshot\(timestamptz, timestamptz\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.get_dashboard_order_stats\(\) to authenticated, service_role;/);
  assert.doesNotMatch(sql, /to anon|security definer/i);
  const names = (await readdir(new URL("../supabase/migrations/", import.meta.url))).sort();
  assert.ok(names.indexOf("20261225130300_record_live_dashboard_home_and_order_stats.sql") > names.indexOf("20260928113000_dashboard_scale_hardening.sql"));
});

test("support media resume waits for media availability", async () => {
  const composer = await read("src/components/support/SupportMediaComposer.tsx");
  const readyAt = composer.indexOf("const ready = useQuery(");
  const resumeAt = composer.indexOf("const resume=useQuery");
  assert.ok(readyAt > 0 && resumeAt > readyAt, "availability query is declared before the resume query");
  assert.match(composer, /queryKey:resumeKey,enabled:Boolean\(viewerId&&customerId\)&&ready\.data===true,/);
  assert.match(composer, /looseSupabase\.rpc\("support_media_available"\)/);
  assert.match(composer, /looseSupabase\.rpc\("resume_support_media"/);
});
