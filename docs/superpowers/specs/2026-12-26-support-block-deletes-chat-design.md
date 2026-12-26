# Blocking a support chat deletes it

**Status:** approved in conversation on 2026-12-26 (the owner replaced a separate "delete chat" button with this).

## Intent

When the owner blocks a customer's support chat, the conversation is gone for good on both sides, and the
customer sees only a blank page that says support messaging is blocked.

## Behaviour

- **Block** (dashboard admins only, with an explicit "this permanently deletes…" confirmation) deletes the
  customer's messages, attachments (published and pending), read receipts, closures with ratings, and staff
  organization data (pin, archive, category, internal note).
- **Kept:** the account, orders, products added to orders through chat, and who blocked the chat and when.
- **Customer:** an open chat changes within seconds to a blank page with the notice. No history, search, menu or
  composer. The store and orders keep working.
- **Dashboard:** the chat leaves every list except the "Blocked" filter, which names the customer and lets staff
  unblock. Unblocking restores nothing; the customer's next message starts a new chat.

## Approaches

1. **Delete inside the block operation (chosen).** One database transaction under the lock that every message
   insert already takes, so a message sent at the same moment cannot survive.
2. Block, then a second "delete" request from the browser: a lost connection leaves a blocked chat with its messages.
3. Hide the messages while blocked: they still exist, which is not what was asked for.

## Constraints

- Blocking used to be reversible without loss. Nobody was blocked in production on 2026-12-26, so the migration
  itself deletes nothing.
- The inbox is built from messages, so blocked customers without messages need their own query.
- Release order: migration first, then the frontend straight after it. Until the frontend is live, the old
  confirmation text does not mention deletion.
- Database backups keep deleted rows until they expire. A rollback restores the functions, never the messages.
- Applying the migration to production and merging both need the owner's explicit approval.
