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
  assert.match(listing, /name.setMinLines\(2\)[\s\S]+name.setMaxLines\(2\)/);
});

test("listing stays borderless while preserving square images, stock, wishlist and native navigation", () => {
  assert.match(listing, /boolean listing = SHOP.equals\(screen\) \|\| SEARCH.equals\(screen\);\s*if \(!listing\)/);
  assert.match(listing, /SEARCH.equals\(screen\) \? -1 : 130/);
  assert.match(listing, /dp\(6\), dp\(6\)[\s\S]+availability.addView\(cardLine\(stockText/);
  assert.match(listing, /save.setOnClickListener[\s\S]+tile.setOnClickListener[\s\S]+AndroidProductActivity.class/);
});
