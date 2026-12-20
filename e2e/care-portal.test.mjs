// Space Call Care customer portal: framework-free rules shared by the store,
// the staff dashboard and the tests. Runs in test:unit.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { CARE_STATUSES } from "../src/dashboard/care/domain.ts";
import { CARE_COPY, careCopy } from "../src/lib/care/copy.ts";
import { CUSTOMER_STATUS_KEYS, customerStatusView } from "../src/lib/care/customerStatus.ts";

import { CARE_FEATURES_OFF, careEntryRules, parseCareFeatures } from "../src/lib/care/features.ts";
import {
  CARE_TRACK_FRAGMENT_SCRIPT,
  CARE_TRACK_PATH,
  CARE_TRACK_STORAGE_KEY,
  buildCareTrackingLink,
  clearStoredCareTrack,
  normalizeCareCode,
  normalizeCareReference,
  parseCareTrackingFragment,
  readStoredCareTrack,
  storeCareTrack,
} from "../src/lib/care/trackingLink.ts";
import { careWhatsAppChatUrl, careWhatsAppRecipient } from "../src/lib/care/whatsapp.ts";

const CODE = "K7Q2XM-P4HT9A-ZZZZZZ-000000";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    map,
  };
}

test("Care feature flags fail closed", () => {
  for (const raw of [null, undefined, "yes", 1, [], { tracking: "true" }, { portal: 1 }]) {
    assert.deepEqual(parseCareFeatures(raw), CARE_FEATURES_OFF);
  }
  assert.deepEqual(parseCareFeatures({ tracking: true, guest_requests: true, portal: false }), {
    tracking: true,
    guestRequests: true,
    portal: false,
  });
});

test("entry rules follow the build switch and each flag", () => {
  const all = { tracking: true, guestRequests: true, portal: true };
  const off = careEntryRules({ build: false, features: all, hasGuestSiteKey: true });
  assert.deepEqual(Object.values(off), [false, false, false, false, false]);

  const tracking = careEntryRules({
    build: true,
    features: { tracking: true, guestRequests: false, portal: false },
    hasGuestSiteKey: true,
  });
  assert.equal(tracking.anyCare, true);
  assert.equal(tracking.trackingOn, true);
  assert.equal(tracking.requestsOn, false);

  const guestNoKey = careEntryRules({
    build: true,
    features: { tracking: false, guestRequests: true, portal: false },
    hasGuestSiteKey: false,
  });
  assert.equal(guestNoKey.requestsOn, true);
  assert.equal(guestNoKey.guestOn, false);

  const portal = careEntryRules({
    build: true,
    features: { tracking: false, guestRequests: false, portal: true },
    hasGuestSiteKey: false,
  });
  assert.equal(portal.requestsOn, true);
  assert.equal(portal.portalOn, true);
  assert.equal(portal.trackingOn, false);

  const none = careEntryRules({ build: true, features: CARE_FEATURES_OFF, hasGuestSiteKey: true });
  assert.equal(none.anyCare, false);
});

test("references and codes are forgiving but strict", () => {
  for (const input of [" rc-7a3k-9qx2 ", "RC7A3K9QX2", "RC-٧A3K-9QX2", "rc 7a3k 9qx2"]) {
    assert.equal(normalizeCareReference(input), "RC-7A3K-9QX2", input);
  }
  assert.equal(normalizeCareReference("SLO-0O1I-L000"), "SLO-0011-1000");
  for (const input of [
    "RC-7A3K-9QXU",
    "RC-7A3K",
    "",
    "R-7A3K-9QX2",
    "RCABC-7A3K-9QX2",
    "RC-7A3K-9QX2!",
  ]) {
    assert.equal(normalizeCareReference(input), null, input);
  }
  assert.equal(normalizeCareCode("o0o0o0 iiiiii llllll 123456"), "000000-111111-111111-123456");
  assert.equal(normalizeCareCode(CODE.toLowerCase()), CODE);
  assert.equal(normalizeCareCode("۱۲۳۴۵۶-P4HT9A-ZZZZZZ-000000"), "123456-P4HT9A-ZZZZZZ-000000");
  assert.equal(normalizeCareCode(CODE.slice(0, -1)), null, "23 characters");
  assert.equal(normalizeCareCode(`${CODE}0`), null, "25 characters");
  assert.equal(normalizeCareCode("K7Q2XM-P4HT9A-ZZZZZZ-00000U"), null, "U is not in the alphabet");
});

test("tracking links carry the code only in the fragment", () => {
  const link = buildCareTrackingLink("https://spacecallapp.store/", "rc-7a3k-9qx2", CODE);
  assert.equal(
    link,
    "https://spacecallapp.store/repairs/track#ref=RC-7A3K-9QX2&code=K7Q2XM-P4HT9A-ZZZZZZ-000000",
  );
  const url = new URL(link);
  assert.equal(url.search, "");
  assert.equal(url.pathname, CARE_TRACK_PATH);
  assert.deepEqual(parseCareTrackingFragment(url.hash), { reference: "RC-7A3K-9QX2", code: CODE });
  assert.deepEqual(parseCareTrackingFragment(`#utm=x&ref=RC-7A3K-9QX2&code=${CODE}&z=1`), {
    reference: "RC-7A3K-9QX2",
    code: CODE,
  });
  for (const hash of [
    "#ref=RC-7A3K-9QX2&code=<script>",
    "#ref=RC-7A3K-9QX2",
    `#code=${CODE}`,
    "",
    "#",
    `#ref=RC-7A3K-9QX2&code=${CODE}%00`,
  ]) {
    assert.equal(parseCareTrackingFragment(hash), null, hash);
  }
  assert.throws(() => buildCareTrackingLink("https://spacecallapp.store", "nope", CODE));
});

test("the stored pair is checked when it is read", () => {
  const storage = memoryStorage();
  assert.equal(readStoredCareTrack(storage), null);
  storeCareTrack(storage, { reference: "rc-7a3k-9qx2", code: CODE.toLowerCase() });
  assert.deepEqual(readStoredCareTrack(storage), { reference: "RC-7A3K-9QX2", code: CODE });
  storage.setItem(CARE_TRACK_STORAGE_KEY, "{not json");
  assert.equal(readStoredCareTrack(storage), null);
  storage.setItem(CARE_TRACK_STORAGE_KEY, JSON.stringify({ reference: "x", code: CODE }));
  assert.equal(readStoredCareTrack(storage), null);
  clearStoredCareTrack(storage);
  assert.equal(storage.getItem(CARE_TRACK_STORAGE_KEY), null);
  const broken = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  };
  assert.equal(readStoredCareTrack(broken), null);
  assert.doesNotThrow(() => storeCareTrack(broken, { reference: "RC-7A3K-9QX2", code: CODE }));
  assert.doesNotThrow(() => clearStoredCareTrack(broken));
});

function runHeadScript(href, storage = memoryStorage()) {
  const url = new URL(href);
  const replaced = [];
  const context = {
    location: { pathname: url.pathname, search: url.search, hash: url.hash },
    history: {
      state: { key: "k" },
      replaceState: (state, title, next) => replaced.push({ state, next }),
    },
    sessionStorage: storage,
  };
  vm.runInNewContext(CARE_TRACK_FRAGMENT_SCRIPT, context);
  return { replaced, storage };
}

test("the head script strips the fragment before the app starts", () => {
  const valid = runHeadScript(
    `https://spacecallapp.store/repairs/track?lang=ar#ref=RC-7A3K-9QX2&code=${CODE}`,
  );
  assert.deepEqual(valid.replaced, [{ state: { key: "k" }, next: "/repairs/track?lang=ar" }]);
  assert.deepEqual(readStoredCareTrack(valid.storage), { reference: "RC-7A3K-9QX2", code: CODE });

  const junk = runHeadScript('https://spacecallapp.store/repairs/track#ref=<b>&code=x"y');
  assert.equal(junk.storage.map.size, 0);
  assert.deepEqual(
    junk.replaced.map((r) => r.next),
    ["/repairs/track"],
  );

  const other = runHeadScript(`https://spacecallapp.store/shop#ref=RC-7A3K-9QX2&code=${CODE}`);
  assert.equal(other.storage.map.size, 0);
  assert.deepEqual(other.replaced, []);

  const noHash = runHeadScript("https://spacecallapp.store/repairs/track");
  assert.deepEqual(noHash.replaced, []);

  const throwing = runHeadScript(
    `https://spacecallapp.store/repairs/track#ref=RC-7A3K-9QX2&code=${CODE}`,
    {
      setItem() {
        throw new Error("quota");
      },
    },
  );
  assert.deepEqual(
    throwing.replaced.map((r) => r.next),
    ["/repairs/track"],
  );
});

test("WhatsApp recipients are international numbers or nothing", () => {
  const cases = [
    ["+961 70 123 456", "96170123456"],
    ["0096170123456", "96170123456"],
    ["70 123 456", "96170123456"],
    ["03 123 456", "9613123456"],
    ["961 3 123 456", "9613123456"],
    ["+44 20 7946 0958", "442079460958"],
    ["٧٠ ١٢٣ ٤٥٦", "96170123456"],
    ["12345", null],
    ["", null],
    [null, null],
    [undefined, null],
    ["+961 70 123 456 ext 2", null],
    ["+1 2", null],
  ];
  for (const [input, expected] of cases) {
    assert.equal(careWhatsAppRecipient(input), expected, String(input));
  }
  assert.equal(careWhatsAppChatUrl("96170123456"), "https://wa.me/96170123456");
  assert.throws(() => careWhatsAppChatUrl("96170123456?text=x"));
});

test("every status has customer wording and the spec's stage", () => {
  const stages = {
    requested: 0,
    received: 1,
    inspection: 2,
    awaiting_approval: 2,
    waiting_parts: 3,
    in_repair: 3,
    quality_control: 3,
    ready_for_pickup: 4,
    delivered: 5,
    on_hold: null,
    rejected: null,
    unrepairable: null,
    cancelled: null,
  };
  assert.deepEqual([...CARE_STATUSES].sort(), Object.keys(stages).sort());
  for (const status of CARE_STATUSES) {
    const view = customerStatusView(status, []);
    assert.equal(view.key, status);
    assert.equal(view.stage, stages[status], status);
  }
  assert.deepEqual(customerStatusView("weird", []), { key: "unknown", stage: null, reason: null });
  assert.deepEqual(customerStatusView("__proto__", []).key, "unknown");
});

test("an unrepaired device is never shown as fixed", () => {
  assert.deepEqual(
    customerStatusView("ready_for_pickup", [
      { status: "received" },
      { status: "unrepairable" },
      { status: "ready_for_pickup" },
    ]),
    { key: "unrepaired_ready", stage: null, reason: "unrepairable" },
  );
  assert.deepEqual(
    customerStatusView("delivered", [{ status: "cancelled" }, { status: "ready_for_pickup" }]),
    { key: "unrepaired_collected", stage: null, reason: "cancelled" },
  );
  assert.equal(customerStatusView("ready_for_pickup", [{ status: "in_repair" }]).stage, 4);
});

test("store copy is complete in both languages", () => {
  const enKeys = Object.keys(CARE_COPY.en).sort();
  assert.deepEqual(Object.keys(CARE_COPY.ar).sort(), enKeys);
  for (const lang of ["en", "ar"]) {
    for (const [key, value] of Object.entries(careCopy(lang))) {
      const text = typeof value === "function" ? value(3, 4) : value;
      assert.equal(typeof text, "string", key);
      assert.ok(text.trim().length > 0, `${lang} ${key}`);
      if (lang === "ar") assert.match(text, /[\u0600-\u06FF]/, `ar ${key}`);
    }
  }
  for (const key of CUSTOMER_STATUS_KEYS) assert.ok(`status.${key}` in CARE_COPY.en, key);
  for (const key of ["track.notFound", "request.conflict", "link.notFound", "unavailable.title"])
    assert.ok(key in CARE_COPY.en, key);
});

const fieldsModule = await import("../src/lib/care/fields.ts");
const { effectiveCareFields, checkCareFieldValue, missingRequiredCareFields } = fieldsModule;

const field = (overrides) => ({
  id: overrides.key,
  category_id: null,
  device_type_id: null,
  label_en: overrides.key,
  label_ar: overrides.key,
  data_type: "text",
  options: null,
  is_required: false,
  min_value: null,
  max_value: null,
  max_length: null,
  sort_order: 0,
  ...overrides,
});

test("effective fields: a type override beats its category, a child category beats its parent", () => {
  const categories = [
    { id: "root", parent_id: null },
    { id: "child", parent_id: "root" },
    { id: "grand", parent_id: "child" },
    { id: "other", parent_id: null },
  ];
  const types = [{ id: "espresso", category_id: "grand" }];
  const fields = [
    field({ id: "cap-root", key: "capacity", category_id: "root", sort_order: 2 }),
    field({ id: "cap-grand", key: "capacity", category_id: "grand", sort_order: 2 }),
    field({ id: "volt-root", key: "voltage", category_id: "root", sort_order: 1 }),
    field({ id: "grinder-type", key: "grinder", device_type_id: "espresso", sort_order: 3 }),
    field({ id: "cap-type", key: "capacity", device_type_id: "espresso", sort_order: 2 }),
    field({ id: "other", key: "other", category_id: "other" }),
  ];
  const ids = (categoryId, deviceTypeId) =>
    effectiveCareFields({ fields, categories, types, categoryId, deviceTypeId }).map((f) => f.id);
  assert.deepEqual(ids("grand", null), ["volt-root", "cap-grand"]);
  assert.deepEqual(ids("child", null), ["volt-root", "cap-root"]);
  assert.deepEqual(ids(null, "espresso"), ["volt-root", "cap-type", "grinder-type"]);
  assert.deepEqual(ids("other", "espresso"), ["volt-root", "cap-type", "grinder-type"]);
  assert.deepEqual(ids("missing", null), []);
  const loop = [
    { id: "a", parent_id: "b" },
    { id: "b", parent_id: "a" },
  ];
  assert.deepEqual(
    effectiveCareFields({
      fields: [field({ key: "k", category_id: "b" })],
      categories: loop,
      types: [],
      categoryId: "a",
      deviceTypeId: null,
    }).map((f) => f.key),
    ["k"],
  );
});

test("field values are checked like the database", () => {
  const cases = [
    [field({ key: "n", data_type: "integer" }), 2.5, "care_attribute_invalid"],
    [field({ key: "n", data_type: "integer" }), 3, null],
    [field({ key: "n", data_type: "number", min_value: 1 }), 0.5, "care_attribute_out_of_range"],
    [field({ key: "n", data_type: "number", max_value: 10 }), 10, null],
    [field({ key: "n", data_type: "number" }), "5", "care_attribute_invalid"],
    [field({ key: "t", max_length: 3 }), "abcd", "care_attribute_too_long"],
    [field({ key: "t", max_length: 3 }), "  abc  ", null],
    [field({ key: "t", max_length: 2 }), "😀😀", null],
    [
      field({ key: "s", data_type: "select", options: ["a", { value: "b" }] }),
      "c",
      "care_attribute_invalid",
    ],
    [field({ key: "s", data_type: "select", options: ["a", { value: "b" }] }), "b", null],
    [
      field({ key: "m", data_type: "multiselect", options: ["a", "b"] }),
      "a",
      "care_attribute_invalid",
    ],
    [
      field({ key: "m", data_type: "multiselect", options: ["a", "b"] }),
      ["a", "a"],
      "care_attribute_invalid",
    ],
    [field({ key: "m", data_type: "multiselect", options: ["a", "b"] }), ["b", "a"], null],
    [field({ key: "b", data_type: "boolean" }), "yes", "care_attribute_invalid"],
    [field({ key: "b", data_type: "boolean" }), false, null],
    [field({ key: "d", data_type: "date" }), "2026-13-01", "care_attribute_invalid"],
    [field({ key: "d", data_type: "date" }), "2026-02-30", "care_attribute_invalid"],
    [field({ key: "d", data_type: "date" }), "2024-02-29", null],
  ];
  for (const [definition, value, expected] of cases) {
    assert.equal(
      checkCareFieldValue(definition, value),
      expected,
      `${definition.data_type} ${JSON.stringify(value)}`,
    );
  }
});

test("required custom fields are reported by key", () => {
  const fields = [
    field({ key: "storage", is_required: true }),
    field({ key: "warranty", data_type: "boolean", is_required: true }),
    field({ key: "colour" }),
  ];
  assert.deepEqual(missingRequiredCareFields(fields, { storage: "  ", colour: "red" }), [
    "storage",
    "warranty",
  ]);
  assert.deepEqual(missingRequiredCareFields(fields, { storage: "128 GB", warranty: false }), []);
});
