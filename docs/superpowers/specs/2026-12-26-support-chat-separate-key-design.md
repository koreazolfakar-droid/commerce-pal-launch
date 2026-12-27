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
  keeps deciding who may read, write, or is blocked. The service key is used only for the proof below and the address
  limits, never to read or write chat data.
- **Proof of the server** (added after the security review): the sealed operations were public database functions, so a
  signed-in account could call them without the Worker, add an unusable chat key, or change the master key's name.
  They are now reachable only through `support_gateway`, which requires an HMAC-SHA256 over the action, the caller's
  account, the time, a one-time number and the exact content. It is valid once, for two minutes, for that account only.
  The HMAC key is derived one way from the service key, which the Worker already has; the Worker registers it itself
  and the database keeps it in Vault. It says nothing about the service key or the master key. A proof shows that the
  Worker asks; what the account may do is still checked by every operation.
- **Reading:** the page polls the database as today; sealed bodies arrive as `null`. Only ids that the page has not
  opened yet go to the gateway, so polling costs no Worker requests. Opened text is kept in memory only.
- **Sending:** every message, note, order status notice and item request goes page → gateway, whether sealing is on or
  off. The gateway asks the database for the mode and seals or passes the text on; if the mode changes in between, it
  asks again. Once sealing is on, the database refuses plaintext from pages.
- **Item requests** change an order and write a message in one transaction, so the database writes that message first and
  the gateway seals it in the same request. If that fails, the order change stands and upkeep seals the message.
- **Limits:** the gateway counts per address (300 reads, 120 writes, 240 admin requests a minute) before any other
  database call; the database counts per account (120 reads, 60 writes, 60 status checks a minute).
- **A chat key that does not open** is replaced for new messages, but only by a Worker that holds the confirmed master
  key. A missing or wrong master key replaces nothing and stores nothing.
- **Search:** the staff page opens the newest 1000 messages in batches of 100, matches in memory, and passes the
  matching customers to the inbox query.
- **Rotation:** a chat gets a new key for new messages after 30 days. A new master key re-wraps all chat keys; the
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
- The Worker holds the database's service key, as it did before this change (address limits, public pages). So whoever
  controls the Worker controls the data as well; the separate key protects a stolen database or backup, not this.
- Tabs opened before the release cannot show sealed messages, and once sealing is on cannot send, until reloaded.
- A plain message whose saving overlaps the moment of turning on can still be stored in the database's own
  encryption; upkeep seals it. Labels of attachments are written the same way (attachments are switched off).
- The words of an inbox search go to the database, which matches customer names and unsealed text with them.
- Attachments and quick replies stay on the database keys (none exist in production; attachments are switched off).
- Turning sealing off stops new sealing; sealed messages stay readable through the gateway.
- Worker Free plan: 100,000 requests per day for site and chat together, 10 ms CPU per request, hence small batches.

## Release order (each needs approval)

Blocking migration → sealing migration → proof migration (sealing off, nothing changes) → merge → tabs reloaded → owner
adds the secret → admin panel on.

## Addition of 2026-12-27: key care and alerts

- A chat key lives 30 days instead of 90. Per-message keys were not chosen: every chat key is wrapped by the same master
  key, so they would add work without protecting against its loss.
- The database, not the name of the secret, decides which master key is in use. A new key therefore waits next to the old
  one until its copy is confirmed, and the owner never pastes the old key anywhere.
- The master key is not renewed automatically: something would need permission to change this Worker's secrets, which is a
  larger risk than an unchanged key.
- Attempts and changes are recorded in `private.support_security_events` without content. A refused call undoes its own
  traces, so the Worker reports the refusal with a second call.
