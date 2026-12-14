import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { accountInitials } from "../src/lib/accountIdentity.ts";
import { profileFormProblem } from "../src/lib/customerProfileValidation.ts";
import {
  ORDER_STAGE_COUNT,
  ORDER_STAGE_LABELS,
  customerStatusLabel,
  isDeliveredOrder,
  isPastOrder,
  orderStageIndex,
} from "../src/lib/customerOrderStatus.ts";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("order stages map every customer-visible status in order", () => {
  assert.equal(ORDER_STAGE_COUNT, 5);
  assert.equal(ORDER_STAGE_LABELS.en.length, ORDER_STAGE_COUNT);
  assert.equal(ORDER_STAGE_LABELS.ar.length, ORDER_STAGE_COUNT);
  assert.deepEqual(
    ["new", "confirmed", "processing", "ready", "out_for_delivery", "delivered", "done"].map(
      orderStageIndex,
    ),
    [0, 0, 1, 2, 3, 4, 4],
  );
  assert.equal(orderStageIndex("something_new"), 0);
});

test("past and delivered orders are classified consistently", () => {
  for (const status of ["delivered", "done"]) {
    assert.ok(isDeliveredOrder(status));
    assert.ok(isPastOrder(status));
  }
  assert.ok(isPastOrder("cancelled"));
  assert.ok(!isDeliveredOrder("cancelled"));
  for (const status of ["new", "confirmed", "processing", "ready", "out_for_delivery"]) {
    assert.ok(!isPastOrder(status), status);
  }
});

test("status labels are bilingual and degrade to readable text", () => {
  assert.equal(customerStatusLabel("out_for_delivery", false), "On the way");
  assert.equal(customerStatusLabel("out_for_delivery", true), "في الطريق");
  assert.equal(customerStatusLabel("on_hold", false), "on hold");
});

test("avatar initials handle Arabic, Latin, single names and emails", () => {
  assert.equal(accountInitials("Lina Khoury"), "LK");
  assert.equal(accountInitials("rana"), "R");
  assert.equal(accountInitials("حسين السيد"), "حا");
  assert.equal(accountInitials("john.paul.doe@example.com"), "JD");
  assert.equal(accountInitials("   "), "");
});

test("account home is a separate component wired into the hub without duplicate entry points", async () => {
  const [hub, home, button, myOrders] = await Promise.all([
    read("src/components/customer-account/CustomerAddressHub.tsx"),
    read("src/components/customer-account/AccountHome.tsx"),
    read("src/components/customer-auth/CustomerAccountButton.tsx"),
    read("src/routes/my-orders.tsx"),
  ]);

  assert.match(hub, /<AccountHome/);
  assert.doesNotMatch(hub, /data-testid="customer-account-home"/);
  assert.match(home, /data-testid="customer-account-home"/);
  assert.doesNotMatch(home, /Edit profile/);
  assert.doesNotMatch(home, /uppercase/);

  // Only real data: orders come from the JWT-scoped edge function shared with /my-orders.
  assert.match(home, /queryKey: \["my-orders"\]/);
  assert.match(home, /loadMyOrders\(ORDER_PAGE_SIZE\)/);
  assert.match(home, /useWishlistStore/);
  assert.match(home, /productsByHandlesQueryOptions/);

  // Accessible name and radio-group keyboard pattern.
  assert.match(home, /const Title = page \? "h1" : DialogTitle;/);
  assert.match(home, /role="radiogroup"/);
  assert.match(home, /tabIndex=\{index === tabStop \? 0 : -1\}/);

  // A signed-in shopper reaches the account in one tap.
  assert.match(button, /onClick=\{\(\) => openAccountHub\(\)\}/);
  assert.doesNotMatch(button, /onClick=\{openAuth\}/);

  // Status wording has one source of truth.
  assert.match(myOrders, /from "@\/lib\/customerOrderStatus"/);
  assert.doesNotMatch(myOrders, /function customerStatusLabel/);
});

test("profile form validation accepts real contact details and rejects malformed ones", () => {
  assert.equal(profileFormProblem({ email: "", phone: "" }), "");
  assert.equal(profileFormProblem({ email: "lina@example.com", phone: "+961 70 123 456" }), "");
  assert.equal(profileFormProblem({ email: "  lina@example.co  ", phone: "(01) 234-567" }), "");
  assert.equal(profileFormProblem({ email: "lina@", phone: "" }), "email");
  assert.equal(profileFormProblem({ email: "lina@example", phone: "" }), "email");
  assert.equal(profileFormProblem({ email: "", phone: "12345" }), "phone");
  assert.equal(profileFormProblem({ email: "", phone: "70abc123456" }), "phone");
  assert.equal(profileFormProblem({ email: "", phone: "+1234567890123456" }), "phone");
});

test("account page, private order cache and synced theme are wired", async () => {
  const [route, provider, theme, hub, home] = await Promise.all([
    read("src/routes/account.tsx"),
    read("src/components/customer-account/CustomerAccountProvider.tsx"),
    read("src/hooks/useTheme.ts"),
    read("src/components/customer-account/CustomerAddressHub.tsx"),
    read("src/components/customer-account/AccountHome.tsx"),
  ]);

  assert.match(route, /createFileRoute\("\/account"\)/);
  assert.match(route, /variant="page"/);
  assert.match(route, /noindex/);
  assert.match(route, /openAccountHub\("profile"\)/);

  // Cached order history never outlives the account that loaded it.
  assert.match(provider, /removeQueries\(\{ queryKey: \["my-orders"\] \}\)/);

  // Every theme control follows a change made elsewhere on the page.
  assert.match(theme, /dispatchEvent\(new Event\(THEME_CHANGE_EVENT\)\)/);
  assert.match(theme, /addEventListener\(THEME_CHANGE_EVENT/);

  // Profile fields are labelled, typed for autofill and validated before saving.
  // The shared Field primitive lives in address-ui.tsx.
  const addressUi = await read("src/components/customer-account/address-ui.tsx");
  assert.match(addressUi, /htmlFor=\{id\}/);
  assert.match(hub, /autoComplete="tel"/);
  assert.match(hub, /autoComplete="email"/);
  assert.match(hub, /profileFormProblem\(profileForm\)/);
  assert.match(addressUi, /aria-invalid/);

  assert.match(home, /whatsappUrl\(/);
  assert.match(home, /rel="noopener noreferrer"/);
});
