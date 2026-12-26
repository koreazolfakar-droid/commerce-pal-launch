# Blocking a support chat, with or without deleting it

**Status:** approved in conversation on 2026-12-26. The owner first replaced a separate "delete chat" button with
"blocking deletes the chat", then asked for both choices: block with deletion and block without deletion.

## Intent

The owner blocks a customer's support chat and chooses whether the conversation is gone for good on both sides or
stays with the store. Either way the customer sees only a blank page that says support messaging is blocked.

## Behaviour

- **Block, keep chat** (`block`, any staff): messages stay in the dashboard, in the inbox with a "Blocked" tag. The
  database stops returning messages, attachments and the unread count to the blocked customer, so hiding does not
  depend on the page. Unblocking shows the customer the chat again.
- **Block and delete chat** (`block_delete`, dashboard admins only, with an explicit "this permanently deletes…"
  confirmation) deletes the customer's messages, attachments (published and pending), read receipts, closures with
  ratings, and staff organization data (pin, archive, category, internal note). It is also offered for a chat that
  is already blocked and still has its messages.
- **Kept:** the account, orders, products added to orders through chat, and who blocked the chat and when.
- **Customer:** an open chat changes within seconds to a blank page with the notice. No history, search, menu or
  composer. The store and orders keep working.
- **Dashboard after deletion:** the chat leaves every list except the "Blocked" filter, which names the customer and
  lets staff unblock. Unblocking restores nothing; the customer's next message starts a new chat.

## Approaches

1. **Delete inside the block operation (chosen).** One database transaction under the lock that every message
   insert already takes, so a message sent at the same moment cannot survive.
2. Block, then a second "delete" request from the browser: a lost connection leaves a blocked chat with its messages.
3. Hide the messages while blocked: used for "Block, keep chat", enforced in the database.

## Constraints

- Blocking used to be reversible without loss. Nobody was blocked in production on 2026-12-26, so the migration
  itself deletes nothing.
- The inbox is built from messages, so blocked customers without messages need their own query.
- Release order: migration first, then the frontend. In between, the old "Block" button sends `block`, which
  deletes nothing, so the gap is harmless.
- Database backups keep deleted rows until they expire. A rollback restores the functions, never the messages.
- Applying the migration to production and merging both need the owner's explicit approval.
