import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function loadHelper(name) {
  const source = await readFile(new URL(`../src/dashboard/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}

const { filterPurchaseOrders, filterReceivings } = await loadHelper("receivingWorkspace");
const { buildSupplierStats, filterSuppliers } = await loadHelper("supplierWorkspace");
const { optionKeyForLine, previewPurchaseOrderTotal } = await loadHelper("purchaseOrderDraft");

const at = (day, hour=12) => new Date(2026, 11, day, hour).toISOString();
const now = () => new Date(2026, 11, 2, 12);
const pos = [
  {id:"old",poNumber:"PO-1",supplierId:"a",supplierName:"Alpha",status:"ordered",expectedAt:at(1),grandTotal:100,exchangeRate:2,createdAt:at(1)},
  {id:"today",poNumber:"PO-2",supplierId:"a",supplierName:"Alpha",status:"partially_received",expectedAt:at(2,16),grandTotal:50,exchangeRate:1,createdAt:at(2)},
  {id:"closed",poNumber:"PO-3",supplierId:"b",supplierName:"Beta",status:"closed",expectedAt:at(1),grandTotal:20,exchangeRate:1,createdAt:at(1)},
  {id:"future",poNumber:"PO-4",supplierId:"b",supplierName:"Beta",status:"ordered",expectedAt:at(8),grandTotal:25,exchangeRate:1,createdAt:at(2)},
  {id:"none",poNumber:"PO-5",supplierId:"b",supplierName:"Beta",status:"draft",expectedAt:null,grandTotal:10,exchangeRate:1,createdAt:at(2)},
];
test("procurement delivery filters preserve local today, overdue exclusions and next-seven-day windows",()=>{
  const ids=(delivery,search="",status="all",supplier="all")=>filterPurchaseOrders(pos,search,status,supplier,delivery,now).map(x=>x.id);
  assert.deepEqual(ids("all"),["old","today","closed","future","none"]);
  assert.deepEqual(ids("overdue"),["old"]);
  assert.deepEqual(ids("today"),["today"]);
  assert.deepEqual(ids("next7"),["today","future"]);
  assert.deepEqual(ids("unscheduled"),["none"]);
  assert.deepEqual(ids("all"," ALPHA ","ordered","a"),["old"]);
  assert.deepEqual(ids("all","po-4"),["future"]);
  assert.deepEqual(ids("unknown"),[]);
});
test("receipt search includes invoice, employee, supplier and PO numbers without changing order",()=>{
  const rows=[{receiptNumber:11,poNumber:"PO-1",supplierName:"Alpha",invoiceNumber:"INV-9",employee:"Ali"},{receiptNumber:12,poNumber:"PO-2",supplierName:"Beta",invoiceNumber:"INV-8",employee:"Maya"}];
  assert.equal(filterReceivings(rows,"  "),rows);
  for(const query of ["11","po-1","alpha"," INV-9 ","ALI"])assert.deepEqual(filterReceivings(rows,query),[rows[0]]);
  assert.deepEqual(filterReceivings(rows,"missing"),[]);
});
test("supplier totals count all POs but exclude cancelled and rejected spend",()=>{
  const rows=[...pos,{...pos[0],status:"cancelled",createdAt:at(3)},{...pos[0],status:"rejected",createdAt:at(4)}];
  const stats=buildSupplierStats(rows);
  assert.deepEqual(stats.get("a"),{poCount:4,spend:250,lastPoAt:at(4)});
  assert.deepEqual(stats.get("b"),{poCount:3,spend:55,lastPoAt:at(2)});
  assert.equal(buildSupplierStats([]).size,0);
});
test("supplier filtering handles nullable contacts and case-insensitive names",()=>{
  const rows=[{name:"Alpha",code:null,phone:"123",email:null},{name:"Beta",code:"B02",phone:null,email:"sales@example.test"}];
  assert.equal(filterSuppliers(rows," "),rows);
  assert.deepEqual(filterSuppliers(rows,"123"),[rows[0]]);
  assert.deepEqual(filterSuppliers(rows,"b02"),[rows[1]]);
  assert.deepEqual(filterSuppliers(rows," SALES@ "),[rows[1]]);
  assert.deepEqual(filterSuppliers(rows,"unknown"),[]);
});
test("purchase-order option matching preserves preferred key, exact variant fallback and missing result",()=>{
  const line={productId:"p",variantId:"v"};
  assert.equal(optionKeyForLine(line,[{key:"v",productId:"p",variantId:"v"}]),"v");
  assert.equal(optionKeyForLine(line,[{key:"legacy",productId:"p",variantId:"v"}]),"legacy");
  assert.equal(optionKeyForLine(line,[{key:"other",productId:"p",variantId:"different"}]),"");
  assert.equal(optionKeyForLine({productId:"p",variantId:null},[{key:"p",productId:"p",variantId:null}]),"p");
});
test("purchase-order preview preserves subtotal, tax, shipping, discount and invalid line handling",()=>{
  const rows=[{expectedQuantity:"2",unitCost:"10"},{expectedQuantity:"3",unitCost:"5"},{expectedQuantity:"NaN",unitCost:"10"}];
  assert.equal(previewPurchaseOrderTotal(rows,"5","2","3"),35);
  assert.equal(previewPurchaseOrderTotal(rows,"100","0","0"),0);
  assert.equal(previewPurchaseOrderTotal([],"","", ""),0);
  assert.ok(Number.isNaN(previewPurchaseOrderTotal(rows,"invalid","0","0")));
});
