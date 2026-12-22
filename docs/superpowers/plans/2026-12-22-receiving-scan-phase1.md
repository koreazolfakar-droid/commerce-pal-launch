# Receiving Scan (Phase 1) Implementation Plan

> **مُستبدلة جزئياً (22 ديسمبر 2026):** المرجع الحالي للتصميم والقرارات والمراحل هو `docs/procurement/enterprise-procurement-audit.md`. صارت الكاميرا وباركود المورّد والعبوات وقائمة العناصر المرفوضة ضمن النطاق.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** استلام بقارئ USB يقبل فقط عناصر طلب الشراء، يعرض صورتها، ويسجل كل scan.

**Architecture:** جدول جديد `store_receiving_scans` هو مصدر العدّ، وأربع دوال RPC تقرر كل شيء بالسيرفر. عند الانتهاء تُنشأ مسودة بالدالة الحالية `create_store_receiving`، ثم تكمل شاشة التفاصيل والاعتماد كما هي.

**Tech Stack:** Postgres (Supabase)، React + TypeScript، `node:test` مع PGlite.

**Spec:** `docs/superpowers/specs/2026-12-22-receiving-supplier-design.md`

## Global Constraints

- الإضافات فقط: لا تعديل على جدول أو دالة قائمة.
- كل كتابة عبر RPC `security definer` مع `set search_path = ''` وفحص `private.is_dashboard_staff()`. الجدول عليه RLS، و`authenticated` له `select` فقط.
- لا تُطبق migration على الإنتاج ولا يُدمج على `main` بدون موافقة صريحة لكل خطوة.
- لا force push ولا rebase لتاريخ منشور (`AGENTS.md`).
- كل نص بالواجهة بالعربي والإنكليزي.
- لا كاميرا، ولا تغيير على `Permissions-Policy`.

## Review Focus

1. لوحة المفاتيح على العربي والقارئ يكتب أرقاماً عربية أو حروفاً مشوهة: الأرقام تُحوّل، والحروف تعطي تنبيه "حوّل اللغة" (Task 3).
2. انقطاع الشبكة ثم إعادة المحاولة: لا يتكرر العدّ (Task 1).
3. موظفان يمسحان آخر قطعة: واحد يُقبل والثاني `exceeds_remaining` (Task 1).
4. UPC-A (12 رقماً) يقرأه القارئ EAN-13 بصفر أول، أو العكس: يتطابقان (Task 1).
5. الـ PO أُلغي أثناء الجلسة، أو له مسودة استلام مفتوحة: الـ scan يتوقف برسالة واضحة (Task 2).

---

### Task 1: دالتا `receiving_scan` و`receiving_scan_state`

**Files:**
- Create: `supabase/migrations/20261222100000_receiving_scan.sql`
- Create: `supabase/rollbacks/20261222100000_receiving_scan.down.sql`
- Test: `e2e/receiving-scan-database.test.mjs`

**Interfaces — Produces:**
- جدول `store_receiving_scans(id, purchase_order_id, po_item_id null, receiving_id null, request_id uuid unique, code text null, method 'scan'|'manual', quantity int, result text, created_by, created_at, undone_at, undone_by)`
- `receiving_scan(p_po_id uuid, p_request_id uuid, p_code text default null, p_po_item_id uuid default null, p_quantity integer default 1) returns jsonb` → `{scanId, result, poItemId, counted, remaining, product: {title, imageUrl} | null, candidates: uuid[]}`
- `result`: `accepted | not_on_po | unknown_code | exceeds_remaining | ambiguous`
- `receiving_scan_state(p_po_id uuid) returns jsonb` → `{poNumber, currency, supplierName, status, blockedReason, lines: [{poItemId, title, sku, imageUrl, remaining, counted, currentStock, unitCost}], recent: [{scanId, result, code, quantity, method, createdAt}]}` (آخر 20)

**القواعد:**
- ترتيب المطابقة (أول مستوى فيه نتيجة يكسب، بدون حساسية أحرف): باركود الـ variant، باركود المنتج، SKU الـ variant، SKU المنتج، `supplier_sku` النشط لمورد الـ PO نفسه.
- أكثر من سطر بنفس المستوى = `ambiguous`، ويُعاد الإرسال بـ `p_po_item_id` و`request_id` جديد.
- `p_code` فارغ مع `p_po_item_id` = `manual`.
- `remaining` = المطلوب − المستلم المعتمد. `counted` = مجموع scans المقبولة غير الملغاة التي `receiving_id` لها null.
- الصورة: `variant.image_url` وإلا الصورة الأساسية من `store_product_images.url` (`is_primary desc, sort_order`).
- قفل صف الـ PO بـ `for update` قبل العدّ.
- `request_id` مكرر يعيد النتيجة المخزنة بلا عدّ. نفس المعرف مع PO آخر خطأ.
- كل نتيجة، حتى المرفوضة، تُسجل.
- أخطاء: `dashboard_staff_required` (42501)، `po_not_open` (الحالة ليست `ordered` أو `partially_received`)، `invalid_quantity` (خارج 1..10000).

- [ ] **Step 1: اكتب الاختبارات الفاشلة**

التجهيز على نمط `e2e/supplier-mapping-database.test.mjs`: PGlite، stubs لـ `auth` و`private` وجداول المنتجات و`store_inventory_movements`، ثم migrations الحقيقية `20260919120000` و`20260919123000` والجديدة. البيانات: PO بسطر `A` (10 قطع، باركود `0123456789012`) وسطر `B` (1 قطعة)، ومنتج `C` خارج الـ PO.

```js
test("accepts only PO items", async () => {
  assert.equal((await scan("0123456789012")).result, "accepted");
  assert.equal((await scan(barcodeC)).result, "not_on_po");
  assert.equal((await scan("999")).result, "unknown_code");
  assert.equal((await state()).lines.find((l) => l.poItemId === A).counted, 1);
});
test("same request id counts once", async () => {
  await scan(barcodeA, { requestId: R });
  await scan(barcodeA, { requestId: R });
  assert.equal((await state()).lines.find((l) => l.poItemId === A).counted, 1);
});
test("never exceeds remaining", async () => {
  assert.equal((await scan(barcodeB)).result, "accepted");
  assert.equal((await scan(barcodeB)).result, "exceeds_remaining");
  assert.equal((await scan(barcodeA, { quantity: 11 })).result, "exceeds_remaining");
});
test("UPC-A and EAN-13 match", async () => {
  assert.equal((await scan("123456789012")).result, "accepted");
});
test("shared product barcode is ambiguous until a line is chosen", async () => {
  const first = await scan(sharedBarcode);
  assert.equal(first.result, "ambiguous");
  assert.equal(first.candidates.length, 2);
  assert.equal((await scan(sharedBarcode, { poItemId: first.candidates[0] })).result, "accepted");
});
test("image falls back to the primary product image", async () => {
  assert.equal((await scan(barcodeA)).product.imageUrl, primaryImageUrl);
});
test("non-staff is refused and direct insert is denied", async () => {
  await assert.rejects(scan(barcodeA, { staff: false }), /dashboard_staff_required/);
  await assert.rejects(directInsert(), /permission denied/);
});
```

- [ ] **Step 2:** `node --test e2e/receiving-scan-database.test.mjs` — المتوقع FAIL (ملف الـ migration غير موجود).
- [ ] **Step 3:** اكتب الـ migration وملف الـ rollback (يحذف الدوال والجدول).
- [ ] **Step 4:** أعد الأمر — المتوقع PASS، وتطبيق الـ migration مرتين لا يفشل.
- [ ] **Step 5:** Commit: `feat(receiving): server-side PO scan validation`

### Task 2: التراجع وإنشاء المسودة

**Files:**
- Modify: `supabase/migrations/20261222100000_receiving_scan.sql` (غير مطبقة بعد)، وملف الـ rollback
- Test: `e2e/receiving-scan-database.test.mjs`

**Interfaces:**
- Consumes: جدول ودوال Task 1.
- Produces: `receiving_scan_undo(p_scan_id uuid) returns jsonb` (نفس شكل `receiving_scan_state`)؛ `receiving_scan_create_draft(p_po_id uuid, p_invoice_number text, p_employee_label text default null, p_notes text default null) returns uuid`

**القواعد:** التراجع للمقبول غير المرتبط بمسودة فقط (`scan_locked`). المسودة تجمع العدّ لكل سطر، تمرره إلى `public.create_store_receiving` بدون `unit_cost` (فيأخذ تكلفة الـ PO)، وتربط الـ scans بالمسودة في نفس المعاملة. لا شيء ممسوح = `nothing_scanned`. وجود مسودة للـ PO = `draft_exists` في `receiving_scan` و`receiving_scan_create_draft`، ويظهر في `blockedReason`.

- [ ] **Step 1: اختبارات فاشلة**

```js
test("undo removes the count", async () => {
  const s = await scan(barcodeA, { quantity: 3 });
  await undo(s.scanId);
  assert.equal((await state()).lines.find((l) => l.poItemId === A).counted, 0);
});
test("draft takes counted lines at PO cost and locks scans", async () => {
  const s = await scan(barcodeA, { quantity: 7 });
  const id = await createDraft("INV-1");
  assert.deepEqual(await draftLines(id), [{ po_item: A, received: 7, unit_cost: "12.00" }]);
  await assert.rejects(undo(s.scanId), /scan_locked/);
  await assert.rejects(scan(barcodeA), /draft_exists/);
});
test("cancelled PO and empty session are refused", async () => {
  await assert.rejects(createDraft("INV-2"), /nothing_scanned/);
  await cancelPo();
  await assert.rejects(scan(barcodeA), /po_not_open/);
});
```

- [ ] **Step 2:** `node --test e2e/receiving-scan-database.test.mjs` — FAIL.
- [ ] **Step 3:** اكتب الدالتين وأضف فحص `draft_exists`.
- [ ] **Step 4:** أعد الأمر — PASS.
- [ ] **Step 5:** Commit: `feat(receiving): undo scans and build draft from scan session`

### Task 3: طبقة البيانات ومعالجة إدخال القارئ

**Files:**
- Create: `src/dashboard/lib/scanInput.ts`، `src/dashboard/data/receivingScan.ts`
- Modify: `src/integrations/supabase/types.ts` (أنواع الجدول والدوال)
- Test: `e2e/receiving-scan-input.test.mjs`

**Interfaces — Produces:**
- `normalizeScanCode(raw: string): { code: string; wrongLayout: boolean }`
- `loadScanState(poId: string): Promise<ScanState>`
- `sendScan(input: { poId: string; requestId: string; code?: string; poItemId?: string; quantity: number }): Promise<ScanResult>`
- `undoScan(scanId: string): Promise<ScanState>`
- `createDraftFromScans(input: { poId: string; invoiceNumber: string; employeeLabel?: string; notes?: string }): Promise<string>`
- `ScanState` و`ScanResult` بنفس حقول Task 1.

- [ ] **Step 1: اختبار فاشل**

```js
test("normalizes scanner input", () => {
  assert.deepEqual(normalizeScanCode("  ٠١٢٣٤۵\r\n"), { code: "012345", wrongLayout: false });
  assert.equal(normalizeScanCode("شلا-12").wrongLayout, true);
});
```

- [ ] **Step 2:** `node --test e2e/receiving-scan-input.test.mjs` — FAIL.
- [ ] **Step 3:** اكتب الملفين؛ استيراد ملف `.ts` بالاختبار على نمط `e2e/dashboard-receiving-rules.test.mjs`.
- [ ] **Step 4:** أعد الاختبار ثم `bun run typecheck` — PASS.
- [ ] **Step 5:** Commit: `feat(receiving): scan data layer`

### Task 4: شاشة Scan & Receive

**Files:**
- Create: `src/dashboard/pages/ReceivingScanPage.tsx`، `src/dashboard/components/receiving/ScanLineList.tsx`، `src/dashboard/components/receiving/LastScanCard.tsx`
- Modify: `src/dashboard/config/routes.tsx` (`/dashboard/receiving/:poId/scan`)، `src/dashboard/pages/PurchaseOrderDetailPage.tsx` وشاشة `ReceivingPage.tsx` (زر "Scan & Receive" للـ PO المفتوح)

**Interfaces — Consumes:** كل ما في Task 3.

**السلوك (من رسم قبل/بعد):**
- حقل scan يبقى مركزاً، وEnter أو Tab يرسل. حقل كمية للـ scan التالي يرجع إلى 1.
- الإرسال بالترتيب واحداً واحداً. الفاشل بسبب الشبكة يبقى ظاهراً مع "إعادة المحاولة" بنفس `requestId`.
- مقبول: صورة كبيرة، "تم الـ scan"، `counted / remaining` (باتجاه LTR)، المخزون الحالي وبعد الاعتماد، نغمة قصيرة.
- مرفوض: بطاقة حمراء باسم المنتج وصورته إن وجد، نغمة مختلفة.
- `ambiguous`: اختيار من المرشحين. "يدوي" لكل سطر بلا باركود. زر تراجع على سجل آخر 20.
- رقم الفاتورة وزر "إنشاء المسودة" ثم الانتقال إلى `/dashboard/receivings/:id`. الزر معطل ما دام هناك scan معلّق.

- [ ] **Step 1:** ابنِ الشاشة والمسار والأزرار.
- [ ] **Step 2:** `bun run typecheck && bun run build:cloudflare && bun run test:unit` — PASS (سجل أي فشل موجود قبل التغيير).
- [ ] **Step 3:** Commit: `feat(receiving): scan and receive screen`

### Task 5: التحقق بالمتصفح والتسليم

**Files:**
- Create: `e2e/receiving-scan-browser.mjs`، `docs/receiving-scan-release.md`

- [ ] **Step 1:** `bun run test:commerce:setup` (يحتاج Docker)، وصوّر شاشة الاستلام الحالية ("قبل").
- [ ] **Step 2:** سيناريو المتصفح: مقبول، مرفوض، زيادة، تراجع، انقطاع ثم إعادة، إنشاء مسودة ثم اعتماد. الكتابة بالحقل ثم Enter تحاكي القارئ. المتوقع: المخزون يزيد بالعدد المقبول فقط.
- [ ] **Step 3:** صوّر "بعد" بالعربي، ديسكتوب وموبايل.
- [ ] **Step 4:** اكتب دليل الإطلاق: الـ migration يدوياً أولاً، ثم دمج الواجهة، ثم تجربة قارئ حقيقي، وكيف الـ rollback.
- [ ] **Step 5:** Commit: `test(receiving): scan browser flow and release notes`
