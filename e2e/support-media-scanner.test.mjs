import assert from "node:assert/strict";
import test from "node:test";
import { processBatch } from "../scripts/support-media-scanner.mjs";
const id = "00000000-0000-4000-8000-000000000001";
function setup({payload = {mime:"image/png",base64:Buffer.from("example photo").toString("base64")}, scanError = false, verdict = true} = {}) {
  const calls = [];
  let scans = 0;
  const rpc = async (name,args) => {
    calls.push([name,args]);
    if (name === "list_pending_support_media") return [{id}];
    if (name === "scan_support_media_item") return payload;
    return null;
  };
  const scan = async () => {
    if (++scans === 1) return true;
    if (scanError) throw new Error("Scanner unavailable");
    return verdict;
  };
  return {calls,rpc,scan};
}
test("scanner approves only after receiving clean verdict", async()=>{
  const {calls,rpc,scan}=setup();
  await processBatch(rpc,scan);
  assert.deepEqual(calls.find(([name])=>name==="finish_support_media_scan"),["finish_support_media_scan",{p_id:id,p_clean:true}]);
  assert.ok(calls.some(([name])=>name==="prune_pending_support_media"));
});
test("scanner rejects infected attachments", async()=>{
  const {calls,rpc,scan}=setup({verdict:false});
  await processBatch(rpc,scan);
  assert.deepEqual(calls.find(([name])=>name==="finish_support_media_scan"),["finish_support_media_scan",{p_id:id,p_clean:false}]);
});
test("scanner errors leave files quarantined and do not refresh health", async()=>{
  const {calls,rpc,scan}=setup({scanError:true});
  await assert.rejects(processBatch(rpc,scan));
  assert.ok(!calls.some(([name])=>name==="finish_support_media_scan"||name==="support_media_scanner_heartbeat"));
});
test("unexpected MIME and malformed base64 are never approved", async()=>{
  for(const payload of [{mime:"text/html",base64:"YWJj"},{mime:"image/png",base64:"not-valid!"}]){
    const {calls,rpc,scan}=setup({payload});
    await assert.rejects(processBatch(rpc,scan));
    assert.ok(!calls.some(([name])=>name==="finish_support_media_scan"));
  }
});
