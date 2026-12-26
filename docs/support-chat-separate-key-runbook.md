# Support chat: turning on the separate key

Design: `docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md`. Never put the key in chat, in a
file of this repository, or in a screenshot.

## Release (each step needs the owner's approval)

1. Database, in this order: `20261226120000_support_block_deletes_chat.sql`, `20261226150000_support_chat_sealed.sql`.
   Dry-run each exact file first and raise at the end. Sealing stays off, so chats work as before.
2. Merge to `main`. Wait until the site is updated, and reload open dashboard tabs.
3. Owner: turn on two-step sign-in for Cloudflare, GitHub, Lovable and Supabase.
4. Owner: Dashboard → Messages → **Chat security** → create the key → save it in a password manager → add it to the
   Worker `space-call-staging` as the Secret `SUPPORT_CHAT_MASTER_KEY` → check → paste the backup → turn on.
5. Keep Messages open until the count is complete. Send one test message each way.

## Changing the key

Add the current key as the Secret `SUPPORT_CHAT_MASTER_KEY_PREVIOUS`, then replace `SUPPORT_CHAT_MASTER_KEY` with the
new one. Chats keep working. Confirm the new backup in **Chat security** and keep Messages open. Remove the previous
secret only when `select count(*) from private.support_chat_keys k, private.support_sealed_settings s where
k.master_id <> s.master_id` returns 0.

## Later database changes

Do not apply an older file that re-creates the chat reading functions (for example the candidates in `docs/`): they
cannot read sealed messages, and the inbox stops loading. Turning protection on checks for this and refuses.

## When something is wrong

- **Messages show a lock:** the Worker is unreachable or its key is missing or different. **Chat security** says which.
  Put the backup copy back as `SUPPORT_CHAT_MASTER_KEY`; nothing is lost while the backup exists.
- **Stepping back:** use "Turn off protection". Keep the migration and the site version, because sealed messages open
  only through them. The database rollback file refuses to run once anything is sealed.
