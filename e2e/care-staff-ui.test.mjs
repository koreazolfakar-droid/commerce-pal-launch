// Space Call Care staff interface: pure rules, guards and regressions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CARE_STATUSES,
  CARE_TABS,
  availableTransitions,
  canSeeCareHref,
  canUseCareArea,
  CARE_STAFF_PRESETS,
  parseCareAccess,
  presetForCapabilities,
  statusesForTab,
} from "../src/dashboard/care/domain.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const repairsSql = read("supabase/migrations/20261219200100_care_phase1_repairs.sql");

function seededRules() {
  const block = repairsSql.match(
    /insert into public\.repair_status_transitions[^;]+values([\s\S]+?);/,
  );
  assert.ok(block, "transition seed not found");
  return [...block[1].matchAll(/\('(\w+)',\s*'(\w+)',\s*'([\w.]+)',\s*(true|false)\)/g)].map(
    ([, from, to, capability, reason]) => ({
      from_status: from,
      to_status: to,
      required_capability: capability,
      requires_reason: reason === "true",
      customer_visible: true,
      is_active: true,
    }),
  );
}

const targets = (list) => list.map((item) => item.to).sort();
const repair = (status, extra = {}) => ({
  status,
  hold_from_status: null,
  received_at: "2026-12-20T10:00:00Z",
  ...extra,
});

test("every status belongs to exactly one queue tab", () => {
  const grouped = CARE_TABS.filter((tab) => tab !== "all").flatMap((tab) => statusesForTab(tab));
  assert.equal(new Set(grouped).size, grouped.length, "a status is in two tabs");
  assert.deepEqual([...grouped].sort(), [...CARE_STATUSES].sort());
  assert.deepEqual(statusesForTab("new"), ["requested"]);
  assert.deepEqual(statusesForTab("closed"), ["delivered", "cancelled"]);
  assert.equal(statusesForTab("all"), null);
});

test("statuses match the database list", () => {
  const list = repairsSql.match(
    /create function private\.care_statuses\(\)[\s\S]+?array\[([\s\S]+?)\]/,
  );
  assert.ok(list);
  const database = [...list[1].matchAll(/'(\w+)'/g)].map((match) => match[1]);
  assert.deepEqual([...CARE_STATUSES], database);
});

test("area visibility follows capabilities", () => {
  const areas = ["queue", "detail", "intake", "setup", "settings"];
  const visible = (caps) => areas.filter((area) => canUseCareArea(caps, area));
  assert.deepEqual(visible([]), []);
  assert.deepEqual(visible(["care.technician"]), ["queue", "detail"]);
  assert.deepEqual(visible(["care.reception"]), ["queue", "detail", "intake"]);
  assert.deepEqual(visible(["care.manage"]), ["queue", "detail", "intake", "setup"]);
  assert.deepEqual(visible(["care.admin"]), areas);
  assert.deepEqual(visible(["care.finance", "care.reports"]), ["queue", "detail"]);
  assert.equal(canSeeCareHref("/dashboard/orders", []), true);
  assert.equal(canSeeCareHref("/dashboard/care", []), false);
  assert.equal(canSeeCareHref("/dashboard/care/new", ["care.technician"]), false);
  assert.equal(canSeeCareHref("/dashboard/care/settings", ["care.manage"]), false);
  assert.equal(canSeeCareHref("/dashboard/care/settings", ["care.admin"]), true);
});

test("transitions follow the seeded rules", () => {
  const rules = seededRules();
  assert.equal(rules.length, 29);

  const reception = availableTransitions(
    rules,
    repair("requested", { received_at: null }),
    ["care.reception"],
    false,
  );
  assert.deepEqual(targets(reception), ["cancelled", "received"]);
  assert.equal(reception.find((item) => item.to === "cancelled").requiresReason, true);
  assert.equal(reception.find((item) => item.to === "received").requiresReason, false);

  assert.deepEqual(availableTransitions(rules, repair("received"), ["care.technician"], false), []);
  assert.deepEqual(
    targets(availableTransitions(rules, repair("received"), ["care.technician"], true)),
    ["inspection", "on_hold"],
  );
  assert.deepEqual(
    targets(availableTransitions(rules, repair("quality_control"), ["care.manage"], false)),
    ["in_repair", "ready_for_pickup"],
  );
  assert.deepEqual(
    targets(
      availableTransitions(
        rules,
        repair("on_hold", { hold_from_status: "in_repair" }),
        ["care.manage"],
        false,
      ),
    ),
    ["cancelled", "in_repair"],
  );
  assert.deepEqual(
    availableTransitions(rules, repair("cancelled", { received_at: null }), ["care.admin"], false),
    [],
  );
  const inactive = rules.map((rule) =>
    rule.from_status === "requested" && rule.to_status === "received"
      ? { ...rule, is_active: false }
      : rule,
  );
  assert.deepEqual(
    targets(
      availableTransitions(
        inactive,
        repair("requested", { received_at: null }),
        ["care.admin"],
        false,
      ),
    ),
    ["cancelled"],
  );
});

test("presets map to the blueprint bundles", () => {
  const preset = (id) => CARE_STAFF_PRESETS.find((item) => item.id === id).capabilities;
  assert.deepEqual(preset("admin"), ["care.admin"]);
  assert.deepEqual(preset("manager"), ["care.manage", "care.reception", "care.reports"]);
  assert.deepEqual(preset("reception"), ["care.reception"]);
  assert.deepEqual(preset("technician"), ["care.technician"]);
  assert.deepEqual(preset("accountant"), ["care.finance", "care.reports"]);
  assert.equal(presetForCapabilities(["care.reports", "care.manage", "care.reception"]), "manager");
  assert.equal(presetForCapabilities(["care.technician", "care.finance"]), "custom");
});

test("access parsing fails closed", () => {
  const closed = { status: "unavailable", capabilities: [] };
  for (const raw of [null, undefined, "x", 1, {}, [], { capabilities: "care.admin" }]) {
    assert.deepEqual(parseCareAccess(raw), closed, JSON.stringify(raw));
  }
  assert.deepEqual(parseCareAccess({ capabilities: ["care.admin", "root", 3] }), {
    status: "ready",
    capabilities: ["care.admin"],
  });
  assert.deepEqual(parseCareAccess({ capabilities: [] }), { status: "ready", capabilities: [] });
});
