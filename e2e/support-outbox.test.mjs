import assert from "node:assert/strict";
import test from "node:test";
import { supportRetryDelay, createSupportOutboxStore } from "../src/lib/supportOutbox.ts";

const newEntry = (requestId) => ({
  requestId, body: "Local draft", createdAt: "2026-11-30T09:00:00Z",
  replyId: null, productId: null, variantId: null, allowTextFallback: false,
  status: "queued", attempts: 0, retryAt: 0,
});

test("unconfirmed messages remain scoped to the signed-in account and conversation", () => {
  const box = createSupportOutboxStore();
  box.setAccount("first");
  assert.equal(box.enqueue("first", "support:customer-a", newEntry("id-1")), true);
  assert.equal(box.enqueue("first", "support:customer-a", newEntry("id-2")), true);
  assert.deepEqual(box.readAll("first","support:customer-a").map(entry=>entry.requestId),["id-1","id-2"]);
  assert.equal(box.read("first", "support:customer-a").requestId, "id-1");
  assert.equal(box.read("first", "support:customer-b"), null);
  assert.equal(box.read("second", "support:customer-a"), null);
  box.setAccount("second");
  assert.equal(box.update("first", "support:customer-a", "id-1", () => null), false);
  box.setAccount("first");
  assert.equal(box.read("first", "support:customer-a"), null);
});

test("only one worker can start the queued message and replacements ignore stale completions", () => {
  const box = createSupportOutboxStore();
  box.setAccount("staff");
  box.enqueue("staff", "support:customer", newEntry("id-1"));
  const begin = (entry) => entry.status === "queued"
    ? { ...entry, status: "sending", attempts: entry.attempts + 1 }
    : entry;
  assert.equal(box.update("staff", "support:customer", "id-1", begin), true);
  assert.equal(box.update("staff", "support:customer", "id-1", begin), false);
  box.update("staff", "support:customer", "id-1", (entry) => ({ ...entry, status: "sent" }));
  assert.equal(box.enqueue("staff", "support:customer", newEntry("id-2")), true);
  assert.equal(box.update("staff", "support:customer", "id-1", () => null), true);
  assert.equal(box.update("staff", "support:customer", "id-1", () => null), false);
  assert.equal(box.read("staff", "support:customer").requestId, "id-2");
});

test("send backoff increases and stops after four attempts", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(supportRetryDelay), [1000, 2000, 4000, null, null]);
});

test("outbox preserves FIFO order, rejects duplicate IDs and bounds unsent content",()=>{
 const box=createSupportOutboxStore();box.setAccount("staff");
 for(let i=0;i<20;i++)assert.equal(box.enqueue("staff","support:customer",newEntry("id-"+i)),true);
 assert.equal(box.enqueue("staff","support:customer",newEntry("extra")),false);
 assert.equal(box.hasUnsent(),true);
 assert.equal(box.update("staff","support:customer","id-5",()=>null),true);
 assert.equal(box.enqueue("staff","support:customer",newEntry("id-0")),false);
 assert.equal(box.readAll("staff","support:customer").at(-1).requestId,"id-19");
 box.setAccount(null);assert.equal(box.hasUnsent(),false);
});

test("global work selection is account-scoped, preserves each conversation head, skips failed and sending heads",()=>{
 const box=createSupportOutboxStore();box.setAccount("staff");
 box.enqueue("staff","support:a",newEntry("a1"));box.enqueue("staff","support:a",newEntry("a2"));box.enqueue("staff","support:b",newEntry("b1"));
 assert.deepEqual(box.work("staff").map(item=>item.entry.requestId),["a1","b1"]);assert.deepEqual(box.work("other"),[]);
 box.update("staff","support:a","a1",entry=>({...entry,status:"sending"}));assert.deepEqual(box.work("staff").map(item=>item.entry.requestId),["b1"]);
 box.update("staff","support:a","a1",entry=>({...entry,status:"failed"}));assert.deepEqual(box.work("staff").map(item=>item.entry.requestId),["b1"]);
 box.update("staff","support:a","a1",()=>null);assert.deepEqual(box.work("staff").map(item=>item.entry.requestId),["a2","b1"]);
 box.setAccount(null);assert.deepEqual(box.work("staff"),[]);
});

test("clearing a conversation drops its unsent messages and nobody else's",()=>{
 const box=createSupportOutboxStore();box.setAccount("staff");
 const entry=(requestId)=>({requestId,body:"text",createdAt:"2026-01-01T00:00:00Z",replyId:null,productId:null,variantId:null,allowTextFallback:false,status:"queued",attempts:0,retryAt:0});
 box.enqueue("staff","support:a",entry("1"));box.enqueue("staff","support:b",entry("2"));
 let changes=0;box.subscribe(()=>changes++);
 box.clear("intruder","support:a");
 assert.equal(box.readAll("staff","support:a").length,1);
 box.clear("staff","support:a");box.clear("staff","support:a");
 assert.equal(box.readAll("staff","support:a").length,0);
 assert.equal(box.readAll("staff","support:b").length,1);
 assert.equal(changes,1);
});
