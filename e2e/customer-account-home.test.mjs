import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { accountInitials } from "../src/lib/accountIdentity.ts";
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
  assert.match(home, /<DialogTitle/);
  assert.match(home, /role="radiogroup"/);
  assert.match(home, /tabIndex=\{index === tabStop \? 0 : -1\}/);

  // A signed-in shopper reaches the account in one tap.
  assert.match(button, /onClick=\{openAccountHub\}/);
  assert.doesNotMatch(button, /onClick=\{openAuth\}/);

  // Status wording has one source of truth.
  assert.match(myOrders, /from "@\/lib\/customerOrderStatus"/);
  assert.doesNotMatch(myOrders, /function customerStatusLabel/);
});
