# Support chat: turning on the separate key

Design: `docs/superpowers/specs/2026-12-26-support-chat-separate-key-design.md`. Never put the key in chat, in a
file of this repository, or in a screenshot.

## Release (each step needs the owner's approval)

1. Database, in this order: `20261226120000_support_block_deletes_chat.sql`, `20261226150000_support_chat_sealed.sql`,
   `20261226190000_support_chat_gateway_proof.sql`. Done: all three were applied in production on 2026-12-26, each after
   a dry run of the exact file. Sealing is still off, and the site before this change keeps working with them.
2. Merge to `main`. The new site sends every message through a database function that the third file adds, and has no
   way around it. Wait until the site is updated, then send one message each way. Reload open dashboard tabs.
3. Owner: turn on two-step sign-in for Cloudflare, GitHub, Lovable and Supabase.
4. Owner: Dashboard → Messages → **Chat security** → create the key → save it in a password manager → add it to the
   Worker `space-call-staging` as the Secret `SUPPORT_CHAT_MASTER_KEY` → check → paste the backup → turn on.
   Tabs and apps opened before step 2 still send the old way. Until sealing is on that works; afterwards the database
   refuses it and they must be reloaded. So leave a day between steps 2 and 4.
5. Keep Messages open until the count is complete. Send one test message each way.

## Changing the key

Only when someone may have seen it. Dashboard → Messages → **Chat security** → **Advanced options** → **Change the key**:

1. Create the new key and save it.
2. Add it at Cloudflare as a new Secret, with the name that the window shows (`A_CHAT_KEY` or `B_CHAT_KEY`). Leave the
   old one. Nothing changes yet: the database decides which key is in use.
3. Paste the copy of the new key. Chats move to it at once; what is left moves while Messages is open.
4. The window names the old Secret when no chat needs it any more. Delete exactly that one. Cloudflare cuts names short
   on a phone: press the pencil to read the whole name.

Keep the copy of the old key as long as database backups from before the change exist: chats restored from such a backup
need it. Changing the key does not help against someone who has both the old key and an old copy of the database.

Chat keys are separate from this key and need nothing: a chat gets a new one with its first message after 30 days, and
earlier keys stay for reading older messages.

## Alerts and the security record

A number on the **Chat security** button means that something needs a look: protection was turned off, the master key was
changed (also when that was done directly in the database), or one account made three or more attempts within a day to
open someone else's chat or to do something it may not. Those attempts were refused. **I have seen this** ends the alert
for that admin; the record keeps the line.

Not in the record: dashboard accounts that ask without the right (their pages do that before the second sign-in step),
requests without a valid sign-in, and direct calls to the database that carry no proof from the site. The database
refuses those, and they appear only in the Supabase and Cloudflare logs.

## Changing the Supabase service key

Nothing to do for chats beyond replacing `SUPABASE_SERVICE_ROLE_KEY` at the Worker. The Worker proves itself with a key
derived from it, registers the new one at the first message, and the old proofs stop working. Only one Worker with
one service key can be the site's server: two with different keys would keep replacing each other's registration.

## Release of 20261227120000_support_chat_key_care.sql

Apply it first, with the owner's approval; sealing may stay on. The site before this change keeps working with it. Then
merge. The new site also works without it, but shows no record and no alerts, so the order is not critical. The rollback
file is safe while sealing is on and deletes the record. Do not go back to an older site while the key in use is stored
as `A_CHAT_KEY` or `B_CHAT_KEY`: it reads only `SUPPORT_CHAT_MASTER_KEY`. Store the key under that name first.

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
