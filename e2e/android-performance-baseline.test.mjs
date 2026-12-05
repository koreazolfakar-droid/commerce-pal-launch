import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const owner = "store.spacecallapp.app.debug";
const profileHeader = "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted\n";
const script = "android/parity/summarize-storefront-perf.py";
const launch = (ms, state = "COLD") =>
  `Status: ok\nLaunchState: ${state}\nActivity: ${owner}/store.spacecallapp.app.ComposeStoreHomeActivity\nTotalTime: ${ms}\n`;

test("baseline separates native initial draw from valid checkout frame timing", () => {
  const folder = mkdtempSync(join(tmpdir(), "sc-perf-"));
  try {
    [1200, 800, 950].forEach((ms, i) => writeFileSync(join(folder, `cold-home-${i + 1}.txt`), launch(ms)));
    const frames = Array.from({ length: 20 }, (_, i) => {
      const vsync = (i + 1) * 100_000_000;
      return `0,${vsync},${vsync + (i + 1) * 1_000_000}`;
    });
    const file = join(folder, "checkout-framestats.txt");
    const run = () => spawnSync("python3", [script, owner, folder], { encoding: "utf8" });
    writeFileSync(file, profileHeader + [...frames, frames[0], "1,8,99999", "0,42,1", "0,42,9223372036854775807"].join("\n"));
    const ok = run();
    assert.equal(ok.status, 0, ok.stderr);
    const measured = JSON.parse(ok.stdout);
    assert.deepEqual(measured.native_home_initial_display_ms.samples, [1200, 800, 950]);
    assert.equal(measured.native_home_initial_display_ms.median, 950);
    assert.equal(measured.filled_guest_checkout_frames.samples, 20);
    assert.equal(measured.filled_guest_checkout_frames.p95_ms, 19);
    writeFileSync(file, profileHeader + frames[0]);
    const short = JSON.parse(run().stdout).filled_guest_checkout_frames;
    assert.equal(short.state, "insufficient_frames");
    assert.equal(short.p95_ms, null);
    writeFileSync(join(folder, "cold-home-1.txt"), launch(900, "WARM"));
    assert.equal(run().status, 1);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("CI collects frame data only around the existing checkout gesture", () => {
  const workflow = readFileSync(".github/workflows/android-storefront-ci.yml", "utf8");
  const runner = readFileSync("android/parity/smoke.sh", "utf8");
  assert.match(workflow, /SPACE_CALL_QA_PERF_BASELINE: "1"/);
  assert.match(runner, /gfxinfo "\$package" reset[\s\S]*?capture_visible \/checkout checkout-filled-delivery[\s\S]*?gfxinfo "\$package" framestats/);
  assert.match(runner, /for sample in 1 2 3; do\n    adb shell am force-stop/);
});
