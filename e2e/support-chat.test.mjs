import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
test("support chat encrypts at rest and only exposes authorized RPCs", async () => {
  const sql = await read("supabase/migrations/20261129140000_store_support_chat.sql");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public.store_support_messages from public, anon, authenticated/);
  assert.match(sql, /body_ciphertext bytea not null/);
  assert.doesNotMatch(sql, /body text not null/);
  assert.match(sql, /vault.create_secret\(encode\(extensions.gen_random_bytes\(32\)/);
  assert.match(sql, /extensions.pgp_sym_encrypt\(/);
  assert.match(sql, /cipher-algo=aes256/);
  assert.match(sql, /extensions.pgp_sym_decrypt\(/);
  assert.match(sql, /revoke all on function private.store_support_key\(\) from public, anon, authenticated/);
  assert.match(sql, /auth.uid\(\) is distinct from p_customer_id/);
  assert.match(sql, /p_sender = 'support' and not private.is_dashboard_staff\(\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /interval '24 hours'/);
  assert.doesNotMatch(sql, /grant (insert|update|delete) on table public.store_support_messages/i);
  for (const rpc of ["send_store_support_message", "read_store_support_messages", "list_store_support_inbox"]) {
    assert.match(sql, new RegExp("create or replace function public\\." + rpc + "[\\s\\S]*?security invoker"));
  }
});
test("storefront support is private and dashboard messages resolve to a live inbox", async () => {
  const [layout, launcher, route, thread] = await Promise.all([read("src/components/StoreLayout.tsx"),read("src/components/support/SupportChatLauncher.tsx"),read("src/dashboard/config/routes.tsx"),read("src/components/support/SupportThread.tsx")]);
  assert.match(layout, /<SupportChatLauncher/);
  assert.match(launcher, /!user \?/);
  assert.match(route, /id: "messages",[\s\S]*?page: supportMessagesPage/);
  assert.match(thread, /refetchInterval: \(query\) => page === 0 \?/);
  assert.doesNotMatch(thread, /dangerouslySetInnerHTML/);
});

test("the operational support inbox is available in the sales and customers route registry", async () => {
  const [capabilities, routes] = await Promise.all([read("src/dashboard/config/capabilities.ts"), read("src/dashboard/config/routes.tsx")]);
  assert.doesNotMatch(capabilities, /"\/dashboard\/messages"/);
  assert.match(routes, /label: "Sales & customers",\s*items: \["Orders", "Customers", "Messages", "Sales"\]/);
});

test("chat and inbox refresh without a full page reload and recover after reconnect", async () => {
  const [api, thread, inbox] = await Promise.all([read("src/lib/supportChat.ts"), read("src/components/support/SupportThread.tsx"), read("src/dashboard/pages/SupportMessagesPage.tsx")]);
  assert.match(api, /SUPPORT_THREAD_REFRESH_MS = 2000/);
  assert.match(api, /SUPPORT_INBOX_REFRESH_MS = 3000/);
  for (const source of [thread, inbox]) {
    assert.match(source, /refetchIntervalInBackground: true/);
    assert.match(source, /refetchOnWindowFocus: "always"/);
    assert.match(source, /refetchOnReconnect: "always"/);
    assert.match(source, /SUPPORT_ERROR_REFRESH_MS/);
    assert.doesNotMatch(source, /location\.reload/);
  }
});

test("support profiles are staff gated and tied to existing conversations and account-owned orders", async () => {
  const sql = await read("supabase/migrations/20261129150000_support_customer_profiles.sql");
  assert.match(sql, /auth.uid\(\) is null or not private.is_dashboard_staff\(\)/);
  assert.match(sql, /where o.customer_user_id = u.id/);
  assert.match(sql, /exists \(select 1 from public.store_support_messages m where m.customer_id = u.id\)/);
  assert.match(sql, /revoke all on function public.support_customer_profiles\(uuid\[\]\) from public, anon/);
  assert.match(sql, /u.phone_confirmed_at is not null/);
});

test("messenger uses a keyboard-aware modal, compact timestamps and safe draft-only quick replies", async () => {
  const [launcher, thread, inbox] = await Promise.all([read("src/components/support/SupportChatLauncher.tsx"),read("src/components/support/SupportThread.tsx"),read("src/dashboard/pages/SupportMessagesPage.tsx")]);
  assert.match(launcher, /element.showModal\(\)/);
  assert.match(launcher, /window.visualViewport/);
  assert.match(launcher, /h-\[100dvh\]/);
  assert.match(thread, /support-date-divider/);
  assert.match(thread, /toLocaleTimeString/);
  assert.match(thread, /stickToEnd.current/);
  assert.match(thread, /support-jump-latest/);
  assert.match(thread, /support-quick-replies/);
  assert.match(thread, /setDraft\(current =>/);
  assert.match(thread, /const delivered = Boolean\(message\.delivered_at\)/);
  assert.match(thread, /if \(structured\) return Boolean\(message\.read_at\)/);
  assert.match(thread, /delivered \|\| read \? <CheckCheck/);
  assert.match(inbox, /needsReplyOnly/);
});


test("the shared conversation toolbar keeps operations together and is styled in both entry points", async () => {
  const thread = await read("src/components/support/SupportThread.tsx");
  const launcher = await read("src/components/support/SupportChatLauncher.tsx");
  const inbox = await read("src/dashboard/pages/SupportMessagesPage.tsx");
  assert.match(thread, /support-conversation-options/);
  assert.match(thread, /support-transcript/);
  assert.match(thread, /support-composer-row/);
  assert.match(launcher, /support-pane-header/);
  assert.match(inbox, /support-pane-header/);
});

test("support chat warms on intent and keeps the composer reachable", async () => {
  const [launcher, thread] = await Promise.all([read("src/components/support/SupportChatLauncher.tsx"), read("src/components/support/SupportThread.tsx")]);
  assert.match(launcher, /onPointerEnter=\{\(\) => \{ if \(user\) warmThread\(\)/);
  assert.match(launcher, /onPointerDown=\{\(\) => \{ if \(user\) warmThread\(\)/);
  assert.match(thread, /max-h-\[55%\]/);
  assert.match(thread, /overflow-y-auto overscroll-contain" data-testid="support-composer-tools"/);
  assert.match(thread, /e\.ctrlKey \|\| e\.metaKey/);
  assert.match(thread, /!e\.nativeEvent\.isComposing/);
});
test("catalog search is debounced and never offers results from a previous search term", async () => {
  const thread = await read("src/components/support/SupportThread.tsx");
  assert.match(thread, /setTimeout\(\(\) => setSubmittedTerm\(next\), 300\)/);
  assert.match(thread, /clearTimeout\(timeout\)/);
  assert.match(thread, /enabled: picker && submittedTerm\.length >= 2 && submittedTerm === term\.trim\(\)/);
  assert.equal((thread.match(/submittedTerm === term\.trim\(\) && term\.trim\(\)\.length >= 2 && !catalogLoading && catalog\?\.products/g) || []).length, 2);
  assert.equal((thread.match(/e\.preventDefault\(\); setSubmittedTerm\(term\.trim\(\)\)/g) || []).length, 2);
});


test("support search and quote keep content inside the authenticated thread", async () => {
  const thread = await read("src/components/support/SupportThread.tsx");
  assert.match(thread, /messages\.filter\(message => \[message\.body/);
  assert.match(thread, /visibleMessages\.map/);
  assert.match(thread, /support-reply-quote/);
  assert.match(thread, /support-reply-preview/);
  assert.match(thread, /support-reply-cancel/);
  assert.match(thread, /support-reply-message/);
  assert.match(thread, /SUPPORT_MAX_LENGTH - purchasePrefix\.length - replyPrefix\.length/);
  assert.match(thread, /sendSupportMessage\(customerId, sender, replyPrefix \+ draft, selectedProduct\)/);
  assert.match(thread, /setReplyTo\(null\); composer\.current\?\.focus\(\)/);
  assert.match(thread, /onTouchEnd=/);
  assert.match(thread, /dx > 52 && dy < 30 && dx > dy \* 2/);
  assert.match(thread, /matchingQuotes\.length === 1/);
  assert.doesNotMatch(thread, /setDraft\(current => quote\.length/);
  assert.doesNotMatch(thread, /dangerouslySetInnerHTML/);
});
test("notification and feedback actions are explicit and private", async () => {
  const thread = await read("src/components/support/SupportThread.tsx");
  assert.match(thread, /if \(!previous \|\| previous === lastMessage\) return/);
  assert.match(thread, /filter\(message => message\.sender !== sender\)/);
  assert.match(thread, /Notification\.requestPermission\(\)/);
  assert.match(thread, /notifications && document\.hidden/);
  assert.match(thread, /new Notification\("Space Call", \{ body: ar \?/);
  assert.doesNotMatch(thread, /new Notification\([^\n]*message\.body/);
  assert.match(thread, /support-post-chat-rating/);
  assert.match(thread, /changeLifecycle\("rate", rating\)/);
});


test("realtime metadata is isolated from encrypted message content", async () => {
  const [sql, hook, thread] = await Promise.all([read("docs/support-signals-migration-candidate.sql"),read("src/components/support/useSupportSignals.ts"),read("src/components/support/SupportThread.tsx")]);
  assert.match(sql,/alter table public\.store_support_signals enable row level security/);
  assert.match(sql,/grant select on table public\.store_support_signals to authenticated/);
  assert.match(sql,/auth\.uid\(\) is distinct from p_customer_id/);
  assert.match(sql,/m\.id = p_read_id and m\.customer_id = p_customer_id and m\.sender <> p_sender/);
  assert.match(sql,/interval '5 seconds'/);
  assert.doesNotMatch(sql,/add table public\.store_support_messages/);
  assert.match(hook,/table: "store_support_signals"/);
  assert.match(hook,/supabase\.removeChannel/);
  assert.match(thread,/document\.hidden \|\| !document\.hasFocus\(\)/);
  assert.match(thread,/b\.top < a\.top \|\| b\.bottom > a\.bottom/);
  assert.match(thread,/Date\.now\(\) - typingSentAt\.current >= 3000/);
  assert.match(thread,/searchSupportArchive\(customerId, archiveStart, archiveSearchTerm, signal, loadSupportThread\)/);
  assert.match(await read("src/components/support/supportArchiveSearch.ts"),/index < 10/);
});
test("media remains quarantined until scanner approval and account-bound publication", async () => {
  const [sql, composer, viewer, worker] = await Promise.all([read("docs/support-media-migration-candidate.sql"),read("src/components/support/SupportMediaComposer.tsx"),read("src/components/support/SupportMediaMessage.tsx"),read("public/support-notifications/sw.js")]);
  assert.match(sql,/scanner_ready boolean not null default false/);
  assert.match(sql,/extensions\.pgp_sym_encrypt_bytea\(raw/);
  assert.match(sql,/grant execute on function public\.finish_support_media_scan\(uuid,boolean\) to service_role/);
  assert.doesNotMatch(sql,/grant execute on function public\.finish_support_media_scan\(uuid,boolean\) to authenticated/);
  assert.match(sql,/m\.actor_id=auth\.uid\(\) and m\.sender=p_sender for update/);
  assert.match(sql,/m\.message_id=p_message_id and m\.state='approved'/);
  assert.match(composer,/if\(!ready\.data && !queuedId\)return actionsOpen \? <div[\s\S]*?<\/div> : null;/);
  assert.match(composer,/if\(!file \|\| busy\.current \|\| recording \|\| disabled \|\| !ready\.data \|\| validateSupportAttachment\(file\)\)return;/);
  assert.match(composer,/if\(!queuedId \|\| queued\.data!=="approved" \|\| busy\.current \|\| disabled \|\| !ready\.data\)return;/);
  assert.match(composer,/Photo sharing is currently unavailable/);
  assert.match(composer,/queued\.data!=="approved"/);
  assert.match(composer,/getTracks\(\)\.forEach\(track=>track\.stop\(\)\)/);
  assert.match(viewer,/URL\.revokeObjectURL/);
  assert.match(worker,/showNotification\("Space Call"/);
  assert.doesNotMatch(worker,/event\.data\.text\(/);
});

test("catalog search uses the same visual product row for customer, staff and recommendations", async () => {
  const [thread, card] = await Promise.all([read("src/components/support/SupportThread.tsx"),read("src/components/support/SupportProductCard.tsx")]);
  assert.equal((thread.match(/<SupportSearchResult product=\{candidate\} ar=\{ar\}\/>/g)||[]).length,3);
  assert.match(card,/export function SupportSearchResult/);
  assert.match(card,/ProductImage url=\{product\.image\} alt="" size=\{96\} sizes="48px"/);
  assert.match(card,/product\.available/);
  assert.match(card,/line-clamp-2/);
  assert.match(thread,/staleTime: 45_000, gcTime: 120_000/);
  const presentation = await read("src/components/support/supportThreadPresentation.ts");
  assert.match(thread, /import \{ dayKey, dayLabel, displayMessage \} from "\.\/supportThreadPresentation"/);
  assert.match(thread, /const display = displayMessage\(message\)/);
  assert.match(presentation, /export function displayMessage\(/);
  assert.match(presentation,/const exact = titles\.some/);
  assert.match(thread,/display\.folded && <details/);
  assert.match(thread,/expandedMessages\.has\(message\.id\) && <p/);
  assert.match(thread,/onToggle=\{event => \{ const open = event\.currentTarget\.open/);
});
test("photo picker preserves server quarantine and scanner freshness", async () => {
  const [composer, sql, scanner] = await Promise.all([read("src/components/support/SupportMediaComposer.tsx"),read("docs/support-media-migration-candidate.sql"),read("scripts/support-media-scanner.mjs")]);
  assert.match(composer,/accept="image\/jpeg,image\/png,image\/webp"/);
  assert.match(composer,/1600 \/ Math\.max\(bitmap\.width, bitmap\.height\)/);
  assert.match(composer,/bitmap\.close\(\)/);
  assert.match(composer,/validateSupportAttachment\(file\)/);
  assert.match(sql,/scanner_heartbeat_at >= now\(\) - interval '5 minutes'/);
  assert.match(sql,/grant execute on function public\.list_pending_support_media\(\) to service_role/);
  assert.doesNotMatch(sql,/grant execute on function public\.list_pending_support_media\(\) to authenticated/);
  assert.match(scanner,/--fail-if-cvd-older-than=2/);
  assert.match(scanner,/--alert-exceeds-max=yes/);
  assert.match(scanner,/shell: false/);
  assert.match(scanner,/const approved = await scan\(bytes\)/);
  assert.match(scanner,/p_clean: approved/);
});


test("chat tools are collapsed initially without unmounting the media composer", async () => {
  const [thread, media, card] = await Promise.all(["src/components/support/SupportThread.tsx", "src/components/support/SupportMediaComposer.tsx", "src/components/support/SupportProductCard.tsx"].map(read));
  assert.match(thread, /\[toolsOpen, setToolsOpen\] = useState\(false\)/);
  assert.match(thread, /data-testid="support-tools-toggle" aria-expanded=\{toolsOpen\}/);
  assert.match(thread, /<SupportMediaComposer [^>]*actionsOpen=\{toolsOpen && canSend\}/);
  assert.match(media, /!actionsOpen && !file && !queuedId && !notice && !recording/);
  assert.match(card, /At time of sending/);
});

test("moderation and ratings use server authorization and guard every message insert", async () => {
  const [sql, thread] = await Promise.all([read("supabase/migrations/20261129190200_support_conversation_lifecycle.sql"), read("src/components/support/SupportThread.tsx")]);
  assert.match(sql, /before insert on public\.store_support_messages/);
  assert.match(sql, /p_action in \('block','unblock'\) and not staff/);
  assert.match(sql, /p_action = 'rate' and not coalesce\(owner_access, false\)/);
  assert.match(sql, /state_row\.closure_id is distinct from p_closure_id/);
  assert.match(sql, /rating is null/);
  assert.match(sql, /revoke all on private\.support_conversation_state, private\.support_conversation_closures/);
  assert.match(thread, /sender === "support" && lifecycle.*support-block-toggle/);
  assert.match(thread, /closed && !blocked && lifecycle.*support-post-chat-rating/);
  assert.doesNotMatch(thread, /Add rating to message/);
});

test("enhanced inbox keeps advanced filtering on the staff-only server and cancels stale searches", async () => {
  const [inbox, client, sql] = await Promise.all([
    read("src/dashboard/pages/SupportMessagesPage.tsx"),
    read("src/lib/supportChat.ts"),
    read("supabase/migrations/20261129220000_support_inbox_workspace.sql"),
  ]);
  assert.match(inbox, /queryFn: \(\{ signal \}\) => loadSupportInbox\(page, inboxFilter, submittedSearch, signal\)/);
  assert.match(inbox, /searchPending \|\| shortSearch \? \[\]/);
  assert.match(inbox, /key=\{viewerId\} viewerId=\{viewerId\}/);
  assert.match(client, /request\.abortSignal\(signal\)/);
  assert.match(client, /p_filter: filter, p_search:/);
  assert.match(sql, /auth.uid\(\) is null or not private.is_dashboard_staff\(\)/);
  assert.match(sql, /when 'pinned' then coalesce\(p.pinned,false\)/);
  assert.match(sql, /when 'vip' then p.category='vip'/);
  assert.match(sql, /p_action = 'mark_all_read'/);
  assert.match(sql, /revoke all on private.support_inbox_preferences from public, anon, authenticated/);
});


test("smart inbox exposes all supported filters without misrepresenting page totals", async () => {
  const inbox = await read("src/dashboard/pages/SupportMessagesPage.tsx");
  assert.match(inbox, /data-testid="support-inbox-page-summary"/);
  assert.match(inbox, /Conversations on this page/);
  assert.match(inbox, /data-testid="support-inbox-more-filters"/);
  assert.match(inbox, /quickFilters\.includes\(value\)/);
  assert.match(inbox, /data-testid="support-inbox-limited"/);
  assert.match(inbox, /!data\.enhanced && inboxFilter !== "all" && inboxFilter !== "needs_reply"/);
  assert.match(inbox, /action:"category", value:e\.target\.value/);
  assert.match(inbox, /profile\?\.order_count/);
  assert.match(inbox, /data\?\.enhanced && actionMenu === row\.customer_id/);
});

test("history search has bounded cursor batches and media recovery is actor scoped",async()=>{
  const thread=await read("src/components/support/SupportThread.tsx");
  const composer=await read("src/components/support/SupportMediaComposer.tsx");
  const candidate=await read("docs/support-media-migration-candidate.sql");
  const archive = await read("src/components/support/supportArchiveSearch.ts");
  assert.match(thread, /queryFn: \(\{signal\}\) => searchSupportArchive\(customerId, archiveStart, archiveSearchTerm, signal, loadSupportThread\)/);
  assert.match(archive, /loadSupportThread\(customerId, archiveStart\.offset\+index, before, signal\)/);
  assert.match(archive,/archiveStart.offset\+index/);
  assert.match(archive, /index < 10/);
  assert.match(thread,/Search 500 older messages/);
  assert.match(composer,/resume_support_media/);
  assert.match(candidate,/m.actor_id=auth.uid\(\) and m.sender=p_sender/);
  assert.match(candidate,/m.message_id is null and m.state in \('pending','approved'\)/);
});

test("custom replies are staff scoped and the inbox uses RLS metadata signals with a polling fallback",async()=>{
 const sql=await read("supabase/migrations/20261130160200_support_quick_replies.sql");
 const inbox=await read("src/dashboard/pages/SupportMessagesPage.tsx");
 const signal=await read("src/components/support/useSupportInboxSignals.ts");
 assert.match(sql,/private.is_dashboard_staff\(\)/);
 assert.match(sql,/r.staff_id=actor/);
 assert.match(sql,/body_ciphertext bytea not null/);
 assert.match(sql,/revoke all on private.support_quick_replies from public,anon,authenticated,service_role/);
 assert.match(signal,/table:"store_support_signals"/);
 assert.match(inbox,/inboxConnected \|\| submittedSearch/);
});

test("customer camera uses native rear-camera capture, shared preview and secure upload",async()=>{
 const composer=await read("src/components/support/SupportMediaComposer.tsx");
 assert.match(composer,/sender==="customer" && <>/);
 assert.match(composer,/data-testid="support-camera-input" type="file" hidden accept="image\/jpeg,image\/png,image\/webp" capture="environment"/);
 assert.match(composer,/onClick=\{\(\)=>cameraInput.current\?\.click\(\)\}/);
 assert.match(composer,/support-photo-preview/);
 assert.match(composer,/support-camera-unavailable/);
 assert.match(composer,/queued.data!=="approved"/);
});


test("support messages expose an accessible copy action and never log copied message text", async () => {
  const thread = await read("src/components/support/SupportThread.tsx");
  assert.match(thread, /data-testid="support-copy-message"/);
  assert.match(thread, /aria-label=\{ar \? "نسخ نص الرسالة" : "Copy message text"\}/);
  assert.match(thread, /if \(!navigator\.clipboard\?\.writeText\) throw new Error\("Clipboard unavailable"\)/);
  assert.match(thread, /await navigator\.clipboard\.writeText\(message\.body\)/);
  assert.match(thread, /setCopyError\(true\)/);
  assert.doesNotMatch(thread, /console\.(log|info|debug)\([^\n]*message\.body/);
});
