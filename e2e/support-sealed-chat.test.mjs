// The page's side of sealed chats: few Worker requests, no lost chat when the Worker is down,
// and nothing carried from one account to the next.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSealedChat } from "../src/lib/supportSealedChat.ts";

function setup() {
  const state = { user: "u1", time: 0, down: false, sealed: true, requests: [], rpcs: [] };
  const chat = createSealedChat({
    now: () => state.time,
    session: async () => (state.user ? { userId: state.user, token: `t-${state.user}` } : null),
    rpc: async (name) => {
      state.rpcs.push(name);
      if (name === "support_sealed_mode") return { data: state.sealed, error: null };
      return {
        data: Array.from({ length: 250 }, (_, i) => ({ id: `m${i}`, customer_id: `c${i % 5}` })),
        error: null,
      };
    },
    send: async (_url, init) => {
      const input = JSON.parse(init.body);
      state.requests.push({ ...input, authorization: init.headers.authorization });
      if (state.down) throw new TypeError("Failed to fetch");
      if (input.action !== "open") return Response.json({ code: "SEAL_OFF" }, { status: 409 });
      return Response.json({
        messages: [
          ...(input.messages ?? []).map((id) => ({
            id,
            customer: "c1",
            created_at: `at-${id}`,
            body: `text ${id}`,
            context: id === "m7" ? { title: "Rare Phone" } : null,
          })),
          ...(input.latest ?? []).map((customer) => ({
            id: `l-${customer}`,
            customer,
            created_at: "now",
            body: `last ${customer}`,
          })),
        ].filter((row) => row.id !== "broken"),
      });
    },
  });
  return { state, chat };
}

test("polling asks the Worker once per message, also when two parts of the page ask together", async () => {
  const { state, chat } = setup();
  const [first] = await Promise.all([chat.open(["a", "b"]), chat.open(["b", "a"])]);
  assert.equal(first.get("a").body, "text a");
  await chat.open(["a", "b"]);
  assert.equal(state.requests.length, 1);
  await chat.open(["a", "b", "c"]);
  assert.deepEqual(state.requests[1].messages, ["c"]);
});

test("an unreachable Worker or a damaged message does not throw and is retried later", async () => {
  const { state, chat } = setup();
  state.down = true;
  assert.equal((await chat.open(["a"])).get("a"), undefined);
  await chat.open(["a"]);
  assert.equal(state.requests.length, 1, "no request storm while it is down");
  state.down = false;
  state.time += 10_000;
  assert.equal((await chat.open(["a", "broken"])).get("a").body, "text a");
  await chat.open(["broken"]);
  assert.equal(state.requests.length, 2);
});

test("another account on the same page starts with nothing", async () => {
  const { state, chat } = setup();
  await chat.open(["a"]);
  state.user = "u2";
  state.down = true;
  assert.equal((await chat.open(["a"])).get("a"), undefined);
  assert.equal(state.requests[1].authorization, "Bearer t-u2");
  state.user = null;
  await assert.rejects(chat.open(["a"]), /Sign-in/);
});

test("text that arrives after the account changed is dropped", async () => {
  const { state, chat } = setup();
  const late = chat.open(["a"]);
  await Promise.resolve();
  state.user = "u2";
  await chat.sealed();
  await late.catch(() => undefined);
  state.down = true;
  assert.equal((await chat.open(["a"])).get("a"), undefined);
});

test("inbox previews are matched by customer and time", async () => {
  const { state, chat } = setup();
  const rows = [
    { customer_id: "c1", created_at: "now" },
    { customer_id: "c2", created_at: "earlier" },
  ];
  const [a, b] = await chat.openLatest(rows);
  assert.equal(a.body, "last c1");
  assert.equal(b, undefined, "a newer message must not appear under an older time");
  assert.deepEqual(state.requests[0].latest, ["c1", "c2"]);
});

test("search opens each message once, in batches, and finds text and product names", async () => {
  const { state, chat } = setup();
  assert.deepEqual(await chat.matches("TEXT m12"), ["c2", "c0", "c1", "c3", "c4"]);
  assert.deepEqual(
    state.requests.map((r) => [r.purpose, r.messages.length]),
    [
      ["search", 100],
      ["search", 100],
      ["search", 50],
    ],
  );
  assert.deepEqual(await chat.matches("rare"), ["c2"]);
  assert.equal(state.requests.length, 3);
});

test("the sealing mode is remembered and corrected by the servers", async () => {
  const { state, chat } = setup();
  state.sealed = false;
  assert.equal(await chat.sealed(), false);
  await chat.sealed();
  assert.equal(state.rpcs.length, 1);
  chat.noteSealed();
  assert.equal(await chat.sealed(), true);
  await assert.rejects(chat.call({ action: "send" }), (error) => error.code === "SEAL_OFF");
  assert.equal(await chat.sealed(), false);
});
