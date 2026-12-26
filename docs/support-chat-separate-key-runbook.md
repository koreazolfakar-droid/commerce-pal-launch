# Support chat: turning on the separate key

Design: `docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md`. Never put the key in chat, in a
file of this repository, or in a screenshot.

## Release (each step needs the owner's approval)

1. Database, in this order: `20261226120000_support_block_deletes_chat.sql`, `20261226150000_support_chat_sealed.sql`,
   `20261226190000_support_chat_gateway_proof.sql`. The first two are applied in production; the third is not yet.
   Dry-run each exact file first and raise at the end. Sealing stays off, so chats work as before.
2. Merge to `main`, **only after the third file**: the new site sends every message through a database function that
   this file adds, and has no way around it. Wait until the site is updated, then send one message each way. Reload
   open dashboard tabs.
3. Owner: turn on two-step sign-in for Cloudflare, GitHub, Lovable and Supabase.
4. Owner: Dashboard → Messages → **Chat security** → create the key → save it in a password manager → add it to the
   Worker `space-call-staging` as the Secret `SUPPORT_CHAT_MASTER_KEY` → check → paste the backup → turn on.
   Tabs and apps opened before step 2 still send the old way. Until sealing is on that works; afterwards the database
   refuses it and they must be reloaded. So leave a day between steps 2 and 4.
5. Keep Messages open until the count is complete. Send one test message each way.

## Changing the key

Add the current key as the Secret `SUPPORT_CHAT_MASTER_KEY_PREVIOUS`, then replace `SUPPORT_CHAT_MASTER_KEY` with the
new one. Chats keep working. Confirm the new backup in **Chat security** and keep Messages open. Remove the previous secret only
when `select count(*) from private.support_chat_keys k, private.support_sealed_settings s where k.master_id <>
s.master_id` returns 0.

## Changing the Supabase service key

Nothing to do for chats beyond replacing `SUPABASE_SERVICE_ROLE_KEY` at the Worker. The Worker proves itself with a key
derived from it, registers the new one at the first message, and the old proofs stop working. Only one Worker with
one service key can be the site's server: two with different keys would keep replacing each other's registration.

## Later database changes

Do not apply an older file that re-creates the chat reading functions (for example the candidates in `docs/`): they
cannot read sealed messages, and the inbox stops loading. Turning protection on checks for this and refuses.

## When something is wrong

- **Messages show a lock:** the Worker is unreachable or its key is missing or different. **Chat security** says which.
  Put the backup copy back as `SUPPORT_CHAT_MASTER_KEY`; nothing is lost while the backup exists.
- **The key is missing and chats must go on now:** "Turn off protection" works without the key. New messages use the
  database's own key; protected ones open again when the key is back.
- **The key and its backup are lost for good:** create a new key, add it, and turn on again. The window warns that
  older protected messages will not open and asks for a confirmation. Chats go on with the new key. If the old key is
  found later, add it as `SUPPORT_CHAT_MASTER_KEY_PREVIOUS` and everything opens again.
- **"Protection could not be checked":** the Worker's `SUPABASE_SERVICE_ROLE_KEY` is missing or wrong, or the database
  is down. Messages wait in the sender's page and are not sent in the open. If the Worker cannot be repaired soon, the
  owner can turn sealing off in the Supabase SQL editor:
  `update private.support_sealed_settings set enabled = false;` Sending needs a working Worker even then.
- **"Too many requests":** a customer or employee passed a limit (60 messages or 120 reads a minute per account; 120 and
  300 per address). The page waits and sends again by itself.
- **Stepping back:** use "Turn off protection". Keep the migrations and the site version, because sealed messages open
  only through them. The rollback of the third file must run while sealing is off, and only together with an older site
  version; the rollback of the second refuses to run once anything is sealed.
