// Space Call Care customer portal on the LOCAL stack: the store's shared
// rules must agree with the database.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-portal.stack.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { checkCareFieldValue, effectiveCareFields } from "../../src/lib/care/fields.ts";
import { prefix, rpc, service, setSettings, sql } from "./stack.mjs";

const slug = (name) => `${prefix}-${name}`.toLowerCase();
const created = { categories: [], types: [], fields: [] };

async function insert(table, row) {
  const [inserted] = await sql`insert into ${sql(table)} ${sql(row)} returning id`;
  return inserted.id;
}

before(async () => {
  await setSettings({ care_enabled: true, guest_submissions_enabled: true });
  const root = await insert("repair_device_categories", {
    slug: slug("root"),
    name_en: "Root",
    name_ar: "جذر",
  });
  const child = await insert("repair_device_categories", {
    slug: slug("child"),
    name_en: "Child",
    name_ar: "فرع",
    parent_id: root,
  });
  const grand = await insert("repair_device_categories", {
    slug: slug("grand"),
    name_en: "Grand",
    name_ar: "حفيد",
    parent_id: child,
  });
  const type = await insert("repair_device_types", {
    category_id: grand,
    slug: slug("espresso"),
    name_en: "Espresso",
    name_ar: "إسبريسو",
  });
  created.categories.push(root, child, grand);
  created.types.push(type);
  const def = (row) =>
    insert("repair_field_definitions", { label_en: row.key, label_ar: row.key, ...row }).then(
      (id) => created.fields.push(id),
    );
  await def({
    category_id: root,
    key: "capacity",
    data_type: "number",
    min_value: 1,
    max_value: 10,
  });
  await def({
    category_id: grand,
    key: "capacity",
    data_type: "integer",
    min_value: 1,
    max_value: 5,
  });
  await def({ category_id: root, key: "voltage", data_type: "select", options: ["110", "220"] });
  await def({ category_id: child, key: "notes", data_type: "text", max_length: 4 });
  await def({ device_type_id: type, key: "grinder", data_type: "boolean" });
  await def({ device_type_id: type, key: "capacity", data_type: "number", max_value: 3 });
  await def({ category_id: child, key: "made", data_type: "date" });
  await def({ category_id: child, key: "modes", data_type: "multiselect", options: ["a", "b"] });
  Object.assign(created, { root, child, grand, type });
});

after(async () => {
  await sql`delete from public.repair_field_definitions where id = any(${created.fields})`;
  await sql`delete from public.repair_device_types where id = any(${created.types})`;
  for (const id of [...created.categories].reverse())
    await sql`delete from public.repair_device_categories where id = ${id}`;
  await sql.end({ timeout: 5 });
});

test("the shared field rules match the database", async () => {
  const catalog = await rpc(service, "care_public_catalog_internal");
  const scopes = [
    [created.root, null],
    [created.child, null],
    [created.grand, null],
    [null, created.type],
    [created.root, created.type],
  ];
  for (const [categoryId, deviceTypeId] of scopes) {
    const mine = effectiveCareFields({ ...catalog, categoryId, deviceTypeId })
      .map((f) => `${f.key}:${f.id}`)
      .sort();
    const rows = await sql`
      select key, id from private.care_effective_field_definitions(${categoryId}, ${deviceTypeId})`;
    const theirs = rows.map((r) => `${r.key}:${r.id}`).sort();
    assert.deepEqual(mine, theirs, `${categoryId} ${deviceTypeId}`);
  }

  const values = {
    capacity: [2, 3.5, 4, 0],
    voltage: ["220", "240"],
    notes: ["abcd", "abcde", "  ab "],
    grinder: [true, "yes"],
    made: ["2024-02-29", "2026-13-01"],
    modes: [["a"], "a", ["a", "a"], ["c"]],
  };
  for (const [categoryId, deviceTypeId] of [
    [created.grand, null],
    [null, created.type],
  ]) {
    const fields = effectiveCareFields({ ...catalog, categoryId, deviceTypeId });
    for (const definition of fields) {
      for (const value of values[definition.key] ?? []) {
        const expected = checkCareFieldValue(definition, value);
        let actual = null;
        try {
          await sql`select private.care_validate_attributes(
            ${categoryId}, ${deviceTypeId}, ${sql.json({ [definition.key]: value })})`;
        } catch (error) {
          actual = error.message === "care_attribute_required" ? null : error.message;
        }
        assert.equal(actual, expected, `${definition.key} ${JSON.stringify(value)}`);
      }
    }
  }
});
