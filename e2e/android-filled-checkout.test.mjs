import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = "android/parity/check-filled-checkout.py";
const owner = "store.spacecallapp.app.debug";
const node = (text, props = "") => `<node package="${owner}" text="${text}" ${props}/>`;
const xml = ({ delivery = false, total = "$97.00", enabled = "true", guest = "Sign in to confirm order", outside = false, empty = false }) =>
  `<hierarchy>${delivery ? node("Delivery fee") : ""}${empty ? node("There is nothing to check out") : ""}
  ${node("Total to pay", 'bounds="[32,1770][700,1820]"')}
  ${outside ? "" : node(total, 'bounds="[780,1770][1048,1820]"')}
  <node package="${owner}" clickable="true" enabled="${enabled}" bounds="[32,1865][1048,2010]">
  ${node(guest)}${outside ? node(total, 'bounds="[780,1880][1048,1930]"') : ""}</node></hierarchy>`;

test("filled checkout requires an enabled guest button with the same total after scrolling", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-checkout-"));
  try {
    const a = join(dir, "top.xml"), b = join(dir, "delivery.xml");
    const run = (...files) => spawnSync("python3", [script, owner, ...files], { encoding: "utf8" }).status;
    writeFileSync(a, xml({}));
    writeFileSync(b, xml({ delivery: true }));
    assert.equal(run(a), 0);
    assert.equal(run(a, b), 0);
    for (const options of [{}, { delivery: true, enabled: "false" }, { delivery: true, outside: true },
      { delivery: true, total: "$95.00" }, { delivery: true, guest: "Confirm order" }, { delivery: true, empty: true }]) {
      writeFileSync(b, xml(options));
      assert.equal(run(a, b), 1, JSON.stringify(options));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("production-facing CI only taps local cart and form actions, never submit or sign-in in the filled-cart phase", () => {
  const workflow = readFileSync(".github/workflows/android-storefront-ci.yml", "utf8");
  const smoke = readFileSync("android/parity/smoke.sh", "utf8");
  assert.match(workflow, /SPACE_CALL_QA_FILLED_CHECKOUT: "1"/);
  const phase = smoke.split('if [[ ${SPACE_CALL_QA_FILLED_CHECKOUT:-0} == 1 ]]; then')[1].split("\nfi")[0];
  const taps = phase.split("\n").filter(line => line.includes("tap_owned_node"));
  assert.equal(taps.length, 3);
  assert.match(taps[0], /'Add to cart'/);
  assert.match(taps[1], /'Continue to checkout'/);
  assert.match(taps[2], /'Full name \*'/);
  assert.match(phase, /checkout-filled-top/);
  assert.match(phase, /checkout-filled-delivery/);
});

test("checkout swipe starts and ends inside the native form, above the sticky action", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-checkout-scroll-"));
  try {
    const captured = join(dir, "checkout.xml");
    const form = node("", 'scrollable="true" bounds="[0,626][1080,1864]"');
    const rail = node("Sign in to confirm order", 'clickable="true" bounds="[32,1865][1048,2010]"');
    const foreign = '<node package="android" scrollable="true" bounds="[0,0][1080,2340]"/>';
    const run = () => spawnSync("python3", [script, "--scroll", owner, captured], { encoding: "utf8" });
    writeFileSync(captured, `<hierarchy>${form}${rail}${foreign}</hierarchy>`);
    const pass = run();
    assert.equal(pass.status, 0);
    assert.deepEqual(pass.stdout.trim().split(" ").map(Number), [540, 1616, 540, 873]);
    for (const invalid of [rail + foreign, form + form]) {
      writeFileSync(captured, `<hierarchy>${invalid}</hierarchy>`);
      assert.equal(run().status, 1);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("checkout keyboard check requires a focused visible field and unchanged amount", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-checkout-ime-"));
  try {
    const a = join(dir, "top.xml"), b = join(dir, "ime.xml"), i = join(dir, "insets.txt");
    const run = () => spawnSync("python3", [script, "--ime", owner, b, i, a], { encoding: "utf8" }).status;
    writeFileSync(a, xml({}));
    const snapshot = (focused, total = "$97.00") => xml({ total })
      .replace(node("Sign in to confirm order"), node("Sign in to confirm order", 'bounds="[200,1870][700,1900]"'))
      .replace("</hierarchy>", node("", `content-desc="Full name *" focused="${focused}" bounds="[50,400][900,520]"`) + "</hierarchy>");
    writeFileSync(i, "type=ime frame=[0,1930][1080,2340] visible=true");
    writeFileSync(b, snapshot(true));
    assert.equal(run(), 0);
    writeFileSync(b, snapshot(false));
    assert.equal(run(), 1);
    writeFileSync(b, snapshot(true, "$95.00"));
    assert.equal(run(), 1);
    writeFileSync(b, snapshot(true));
    writeFileSync(i, "type=ime frame=[0,1880][1080,2340] visible=true");
    assert.equal(run(), 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
