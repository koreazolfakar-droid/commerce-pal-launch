import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

// Fixes from the Dec 25 2026 mystery-shopper test of the live store.
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
});
test.after(() => server.close());

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const variantImage = () => server.ssrLoadModule("/src/lib/variantImage.ts");

const images = [
  {
    url: "https://cdn.test/iphone-silver.png",
    altText: "Apple iPhone 18 Pro Max Silver on white background",
  },
  { url: "https://cdn.test/iphone-b.png", altText: "Apple iPhone 18 Pro Max Black" },
];
const black = [
  { name: "Color", value: "Black" },
  { name: "Storage", value: "256GB" },
];

test("a variant without its own picture shows the picture that names its colour", async () => {
  const { imageForSelectedColour } = await variantImage();
  assert.equal(imageForSelectedColour(images, black)?.url, "https://cdn.test/iphone-b.png");
  assert.equal(
    imageForSelectedColour(images, [{ name: "اللون", value: "اسود" }])?.url,
    "https://cdn.test/iphone-b.png",
  );
  // "on white background" describes the studio, not a white product.
  assert.equal(imageForSelectedColour(images, [{ name: "Color", value: "White" }]), undefined);
});

test("the cart line uses the variant's picture, then the colour's picture", async () => {
  const { cartLineImage } = await variantImage();
  const product = {
    node: {
      images: { edges: images.map((node) => ({ node })) },
      variants: {
        edges: [
          { node: { id: "plain", image: null } },
          { node: { id: "own", image: { url: "https://cdn.test/own.png" } } },
        ],
      },
    },
  };
  assert.equal(cartLineImage(product, "plain", black)?.url, "https://cdn.test/iphone-b.png");
  assert.equal(cartLineImage(product, "own", black)?.url, "https://cdn.test/own.png");
  assert.equal(cartLineImage(product, "plain", [])?.url, "https://cdn.test/iphone-silver.png");
});

test("the product page says so when the only photo shows another colour", async () => {
  const { imageShowsOtherColour } = await variantImage();
  const cable = {
    url: "https://cdn.test/cable.png",
    altText: "Anker 322 braided cable, white, 6ft",
  };
  assert.equal(imageShowsOtherColour(cable, [{ name: "Color", value: "Black" }]), true);
  assert.equal(imageShowsOtherColour(cable, [{ name: "Color", value: "White" }]), false);
  const route = await read("src/routes/product.$handle.tsx");
  assert.match(
    route,
    /imageForSelectedColour\(galleryImages, selectedVariant\?\.selectedOptions\)/,
  );
  assert.match(route, /data-testid="product-image-colour-note"/);
});

test("checkout says up front that placing an order needs an account", async () => {
  const form = await read("src/components/CheckoutDetailsForm.tsx");
  assert.match(form, /data-testid="checkout-sign-in-notice"/);
  assert.match(form, /!authLoading && !user \?/);
  // Signing in from the notice keeps what the shopper already typed.
  assert.match(form, /persistDetails\(\);\s*openAuth\(\);/);
});

test("Whish Money is offered only once the store account is configured", async () => {
  const form = await read("src/components/CheckoutDetailsForm.tsx");
  assert.match(
    form,
    /\{whishConfigured \? \(\s*<label className=\{paymentCardClass\(details\.paymentMethod === "whish_money"\)\}/,
  );
  assert.match(form, /parsed\.paymentMethod === "whish_money" && WHISH_MONEY_ACCOUNT\.length > 0/);
});

test("sharing the current location is opt-in", async () => {
  const form = await read("src/components/CheckoutDetailsForm.tsx");
  assert.match(form, /const \[shareLocation, setShareLocation\] = useState\(false\)/);
});

test("checkout lists the items, subtotal, delivery fee and delivery time", async () => {
  const route = await read("src/routes/checkout.tsx");
  const summary = await read("src/components/CheckoutOrderSummary.tsx");
  assert.match(route, /<CheckoutOrderSummary\s+variant="collapsible"/);
  assert.match(route, /<CheckoutOrderSummary\s+variant="panel"/);
  assert.match(route, /productCountLabel\(totalItems/);
  assert.match(summary, /cartLineImage\(item\.product, item\.variantId, item\.selectedOptions\)/);
  assert.match(summary, /copy\.subtotal/);
  assert.match(summary, /copy\.delivery/);
  assert.match(summary, /deliveryNote/);
});

test("delivery time shows on the product page and in the cart", async () => {
  const route = await read("src/routes/product.$handle.tsx");
  const cart = await read("src/routes/cart.tsx");
  const copy = await read("src/lib/storeCopy.ts");
  assert.match(route, /data-testid="product-delivery-line"/);
  assert.match(route, /deliveryFacts=\{deliveryFacts\}/);
  assert.match(cart, /deliveryEstimate\(cms\?\.settings, "ar"\)/);
  assert.match(copy, /2–5 أيام عمل/);
  assert.match(copy, /delivery_estimate_ar/);
});

test("English text inside Arabic pages keeps its own direction", async () => {
  const prose = await read("src/components/product/ProseSection.tsx");
  assert.match(prose, /<p key=\{index\} dir="auto"/);
  const cart = await read("src/routes/cart.tsx");
  assert.match(cart, /<bdi dir="auto">/);
});

test("category names, colours and search cards read in the shopper's language", async () => {
  const i18n = await read("src/lib/i18n.tsx");
  assert.match(
    i18n,
    /if \(language === "ar" && category\.labelAr\?\.trim\(\)\) return category\.labelAr\.trim\(\)/,
  );
  assert.match(i18n, /"smart-watch": "smartwatches"/);
  const picker = await read("src/components/product/VariantPicker.tsx");
  assert.match(picker, /productColorName\(value, language === "ar" \? "ar" : "en"\)/);
  const card = await read("src/components/CompactProductCard.tsx");
  assert.match(card, /A "-10%" badge always shows the price it is cut from/);
  const route = await read("src/routes/product.$handle.tsx");
  assert.match(route, /\{categoryLabel\(category, language\)\}/);
});
