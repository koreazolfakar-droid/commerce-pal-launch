// Space Call Care customer portal: framework-free rules shared by the store,
// the staff dashboard and the tests. Runs in test:unit.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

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
