# Support chat: the master key leaves the database

**Status:** approach approved in conversation on 2026-12-26 (owner chose the free option on the existing Cloudflare
account over AWS KMS, and asked to start building locally). Production steps need separate approval.

## Intent

Messages are AES-256 encrypted, but the keys sit in the same database. Someone who obtains the database, a dump or a
backup made after this change must not be able to read what people wrote. Staff keep reading and answering as today.

## Approaches

1. **Master key as a secret of the Cloudflare Worker that already serves the site (chosen).** Free, no new account,
   key and data live with different providers. Not an HSM, so no claim of bank certification.
2. AWS KMS: HSM-backed, but needs a paid account; losing the account loses the chats.
3. Per-chat keys inside the database only: free, but the keys stay next to the data.
4. End-to-end encryption: staff devices would hold the keys; breaks inbox search, order notices and recovery.

## How it works

- **Envelope:** one random AES-256 key per chat, stored in `private.support_chat_keys` wrapped by the master key.
  Bodies, product context and internal notes are AES-256-GCM: `0x01 | 12-byte IV | ciphertext+tag`. OpenPGP data
  always starts with `0xc3`, so the first byte tells the formats apart. Additional data binds each value to the
  customer, sender, message reference (`client_request_id`, else `id`), field and key, so rows cannot be swapped.
- **Gateway** `POST /api/support-chat` in the Worker. It calls the database with the caller's own token; the database
  keeps deciding who may read, write, or is blocked. The gateway never uses the service role for chat data.
- **Reading:** the page polls the database as today; sealed bodies arrive as `null`. Only ids that the page has not
  opened yet go to the gateway, so polling costs no Worker requests. Opened text is kept in memory only.
- **Sending:** page → gateway → sealed row. Once sealing is on, the database refuses plaintext from pages.
- **Automatic notices** (order status, product additions) are still written by the database, whose own tables already
  hold that data; upkeep seals them too.
- **Search:** the staff page opens the newest 1000 messages in batches of 100, matches in memory, and passes the
  matching customers to the inbox query.
- **Rotation:** a chat gets a new key for new messages after 90 days. A new master key re-wraps all chat keys; the
  previous one stays configured as `SUPPORT_CHAT_MASTER_KEY_PREVIOUS` until none use it.
- **Upkeep:** while an admin has Messages open, remaining old messages are sealed in batches of 20. Each is opened
  again and compared before the old copy is replaced.
- **Access log:** each staff read of sealed content records who, which customer, when and why (open, preview,
  search). Admins see it in the customer profile. Text already opened in the same tab is not logged twice.
- **Admin panel "أمان المحادثات":** creates a master key in the browser, shows it once, and turns sealing on only
  after the owner pastes the backup copy and its fingerprint matches the key that the Worker has.

## Constraints

- Requires `20261226120000_support_block_deletes_chat.sql`. Deleting a chat deletes its keys.
- Losing the master key and its backup makes sealed messages unreadable forever.
- Whoever can change the site code (Cloudflare, GitHub, Lovable) can reach messages: two-step sign-in is needed there.
- Backups made before sealing still hold the old ciphertext and keys until they expire.
- An internal note written before sealing is sealed the next time it is saved (none exist in production today).
- The gateway needs no rate-limit bucket: it does nothing without a signed-in caller's token, and the database limits
  what one caller can read and send. This also keeps the service-role key out of the chat path.
- Tabs opened before the release cannot show sealed messages until they are reloaded.
- Attachments and quick replies stay on the database keys (none exist in production; attachments are switched off).
- Turning sealing off stops new sealing; sealed messages stay readable through the gateway.
- Worker Free plan: 100,000 requests per day for site and chat together, 10 ms CPU per request, hence small batches.

## Release order (each needs approval)

Blocking migration → this migration (sealing off, nothing changes) → merge → owner adds the secret → admin panel on.
