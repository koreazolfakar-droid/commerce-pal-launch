# Support Chat Separate Key Implementation Plan

**Goal:** seal chat content with keys whose master key is outside the database.
**Spec:** `docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md`
**Global constraints:** no production change; no plaintext or key in logs; sealing off by default; per-value AAD.

- [x] **Task 1 — crypto** `src/lib/supportSeal.ts`: `parseMasterKey`, `masterKeyId`, `newMasterKey`, `sealText`,
  `openText`, `wrapChatKey`, `unwrapChatKey`. Tests: round trip, tamper, swapped customer/sender/ref/field, wrong master.
- [x] **Task 2 — database** `supabase/migrations/20261226150000_support_chat_sealed.sql` + rollback:
  `support_message_text(bytea,text)` replaces `pgp_sym_decrypt` in the readers; tables `support_chat_keys`,
  `support_sealed_settings`, `support_access_log`; RPCs `support_sealed_mode/open/key/key_add/product/send/note/
  search_ids/status/enable/upkeep/upkeep_commit`, `support_inbox_v3`, `support_access_log`.
- [x] **Task 3 — gateway** `src/security/support-chat-gateway.server.ts`, route in `src/server.ts`, outside the
  site-wide mutation limit. Actions `open, send, note, status, enable, upkeep`. Tests run the gateway against the migrations on PGlite.
- [x] **Task 4 — client** `src/lib/supportSealedChat.ts`, used by `src/lib/supportChat.ts`.
- [x] **Task 5 — admin panel, upkeep, access log** in the Messages page.
- [x] **Task 6 — verification**: unit, typecheck, build, acceptance with sealing on and off, screenshots, runbook.

**Review focus:** customer edits a sent message by resending its request id; customer reads another chat's key;
blocked customer opens kept messages; wrong master key configured after sealing; gateway down while polling.
