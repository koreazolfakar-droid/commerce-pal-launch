# Blocking a Support Chat Deletes It: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Blocking a customer's support chat permanently deletes it and leaves the customer a blank "blocked" page.

**Architecture:** The deletion lives in `private.support_conversation_lifecycle_impl`, inside the existing per-customer
advisory lock. A small staff-only function lists blocked customers for the inbox's "Blocked" filter. The shared
`SupportThread` component returns a blank page for a blocked customer.

**Tech Stack:** PostgreSQL (Supabase), React, TanStack Query, node:test, PGlite, Playwright.

**Spec:** docs/superpowers/specs/2026-12-26-support-block-deletes-chat-design.md

## Global Constraints

- Local stack only. No production migration, deploy or merge without the owner's approval.
- Works with and without `private.store_support_media` (absent from the local stack, present in production).
- Arabic and English copy for every new text.

## Review Focus

- A message sent at the moment of blocking must not survive.
- An unsent message in an open tab must not go out after unblocking.
- Staff reading an older history page when the chat is blocked must not get stuck on an error.
- A second block, or a block of a customer who never wrote, must not fail oddly or create rows.
- Another customer's chat must stay untouched.

### Task 1: Database

**Files:** Create `supabase/migrations/20261226120000_support_block_deletes_chat.sql`,
`supabase/rollbacks/20261226120000_support_block_deletes_chat.down.sql`, `e2e/support-block-deletes-chat.test.mjs`.

**Produces:** `support_conversation_lifecycle(customer,'block')` deletes the chat (admin only);
`support_inbox_v2(offset,'blocked',search)` lists blocked customers with `body = ''` and `created_at` = time of block;
`support_customer_profiles(ids)` also answers for blocked customers.

- [x] Write PGlite tests on the real migrations: deletion on both sides, attachments, other customer untouched,
  editor and customer refused, blocked list and search, unblock starts empty, repeat block, no-message block refused, rollback.
- [x] See them fail, write the migration and rollback, see them pass. Commit.

### Task 2: Interface

**Files:** Modify `src/components/support/SupportThread.tsx`, `src/lib/supportOutbox.ts`,
`src/dashboard/pages/SupportMessagesPage.tsx`, `src/dashboard/components/layout/DashboardChatAlerts.tsx`,
`e2e/dashboard-commerce-acceptance.mjs`, `e2e/support-chat.test.mjs`.

**Produces:** `SupportThread` props `canBlock?: boolean`, `onUnblocked?: () => void`;
`supportOutbox.clear(viewer, key): void`; test id `support-blocked-page` on the customer's blank page.

- [x] Extend the acceptance check: customer sees only `support-blocked-page`; history is empty; the row is only under
  "Blocked"; unblock from there; the customer writes again and sees only the new message.
- [x] Add an outbox `clear` test. See both fail, implement, see them pass. Commit.

### Task 3: Verification

- [x] Before/after screenshots of customer and dashboard from the local stack.
- [x] `typecheck`, `lint`, `test:unit`, `build`, acceptance check. Review the diff. Push.

## Amendment (2026-12-26): two choices

The owner asked for block with and without deletion. `block` keeps the messages and hides them from the customer in
the database; `block_delete` is the deletion that this plan describes under `block`. The spec is up to date.
