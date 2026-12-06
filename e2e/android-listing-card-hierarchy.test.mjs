import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const js = readFileSync("src/components/CompactProductCard.tsx", "utf8");
const pkg = "android/app/src/main/java/store/spacecallapp/app";
const java = readFileSync(`${pkg}/NativeStoreActivity.java`, "utf8");
const listing = java.split("private void card(")[1].split("private TextView cardLine")[0];

test("Shop and Search match the website listing information order without discarding previous prices", () => {
  const webListing = js.split("if (borderless)")[1].split("if (market)")[0];
  assert.match(webListing, /\{brand.label\}[\s\S]+\{currentPrice\}[\s\S]+\{displayTitle\}[\s\S]+\{summary \|\|/);
  assert.match(listing, /tile.addView\(brand\)[\s\S]+tile.addView\(prices,[\s\S]+tile.addView\(name,[\s\S]+tile.addView\(summary,[\s\S]+tile.addView\(availability,/);
  assert.match(listing, /product.price == null \? muted : text/);
  assert.match(listing, /product.discountPercent\(\) != null[\s\S]+Paint.STRIKE_THRU_TEXT_FLAG/);
  assert.match(listing, /product.variantSummary.isBlank\(\)\) summary.setVisibility\(View.INVISIBLE\)/);
  assert.match(listing, /name.setMinLines\(2\)[\s\S]+name.setMaxLines\(dense \? 2 : 3\)/);
});

test("listing stays borderless while preserving square images, stock, wishlist and native navigation", () => {
  assert.match(listing, /boolean listing = SHOP.equals\(screen\) \|\| SEARCH.equals\(screen\);\s*if \(!listing\)/);
  assert.match(listing, /SEARCH.equals\(screen\) \? -1 : 130/);
  assert.match(listing, /dp\(6\), dp\(6\)[\s\S]+TextView stock = label\(stockText[\s\S]+availability\.addView\(stock, new LinearLayout\.LayoutParams\(0, -2, 1f\)\)/);
  assert.match(listing, /save.setOnClickListener[\s\S]+tile.setOnClickListener[\s\S]+AndroidProductActivity.class/);
});

test("emulator hierarchy check rejects the old layout, missing options and disabled wishlist", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "listing-card-"));
  const path = join(dir, "frame.xml");
  const pkg = "store.spacecallapp.app.debug";
  const check = (order, enabled = true) => {
    writeFileSync(path, `<hierarchy><node package="${pkg}" content-desc="Example, Real item, $20.00, In stock, Blue • 64 GB, catalog-product:real-item">
      ${order.map(text => `<node text="${text}"/>`).join("")}
      <node class="android.widget.ImageButton" clickable="true" enabled="${enabled}" content-desc="Save to wishlist: Real item"/>
    </node></hierarchy>`);
    return spawnSync("python3", ["android/parity/check-listing-card.py", path, pkg]).status;
  };
  try {
    assert.equal(check(["Example", "$20.00", "Real item", "Blue • 64 GB", "In stock"]), 0);
    assert.equal(check(["Example", "Real item", "$20.00", "Blue • 64 GB", "In stock"]), 1);
    assert.equal(check(["Example", "$20.00", "Real item", "In stock"]), 1);
    assert.equal(check(["Example", "$20.00", "Real item", "Blue • 64 GB", "In stock"], false), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
