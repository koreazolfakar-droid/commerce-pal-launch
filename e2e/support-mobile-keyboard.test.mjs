import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("mobile support shell measures the visual viewport and cleans up focus listeners", async () => {
  const app = await read("src/dashboard/App.tsx");
  assert.match(app, /window\.visualViewport/);
  assert.match(app, /Math\.floor\(height\)/);
  assert.match(app, /viewport\?\.offsetTop/);
  for (const event of ["focusin", "focusout"]) {
    assert.ok(app.includes('workspace.addEventListener("' + event + '", sync)'));
    assert.ok(app.includes('workspace.removeEventListener("' + event + '", sync)'));
  }
  assert.match(app, /data-mobile-menu-open=\{mobileOpen/);
});

test("mobile chat prevents ancestor scrolling while the transcript and tools remain scrollable", async () => {
  const [css, thread] = await Promise.all([
    read("src/dashboard/workspace.css"),
    read("src/components/support/SupportThread.tsx"),
  ]);
  assert.match(css, /max-height: var\(--support-viewport-height, 100dvh\);[\s\S]*?overflow: clip;/);
  assert.match(css, /\[data-support-chat-open\] > \.grid > section\s*\{\s*overflow: clip;/);
  assert.match(css, /\[data-support-staff-thread="true"\] > form\s*\{[\s\S]*?max-height: max\(55%, 10rem\);/);
  assert.match(css, /\.support-transcript\s*\{\s*min-height: 0;\s*overflow-y: auto;/);
  assert.match(thread, /overflow-y-auto overscroll-contain" data-testid="support-composer-tools"/);
  assert.match(thread, /new ResizeObserver/);
  assert.match(thread, /stickToEnd\.current/);
  assert.match(css, /:not\(\[data-mobile-menu-open="true"\]\) \.dashboard-sidebar\.sidebar-polished\s*\{\s*visibility: hidden;\s*pointer-events: none;\s*box-shadow: none;/);
});
