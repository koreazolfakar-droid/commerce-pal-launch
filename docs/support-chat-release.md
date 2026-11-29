# Customer support chat — release notes

- Native first-party chat with an authenticated customer account; guests are invited to sign in.
- Dashboard → Messages shows conversations and allows replies. A latest customer message is marked Needs reply (not a read receipt).
- Refreshes every 5 seconds in the open conversation and every 10 seconds in the inbox; no online-presence claims or push notifications.
- Before enabling the production UI, apply the matching Supabase migration and verify customer isolation, staff MFA access, sender impersonation rejection, and rate limits in an isolated database. The migration creates a new table and does not change existing customer data.
- Text only, 2,000 characters per message, 8 customer messages per minute, 100 per 24 hours. No file attachments, AI agent, anonymous guest access, or automated replies.
- Staff currently identify a conversation by abbreviated customer account ID; customer profile linking can be added later.

## Message encryption

Message bodies are encrypted before persistence with PostgreSQL pgcrypto OpenPGP symmetric AES-256, randomized encryption and integrity checking. The environment-specific 256-bit random passphrase is provisioned in Supabase Vault; no plaintext key is committed or exposed through RPCs. The table has no plaintext body column, and application roles have no direct table access. Public security-invoker RPCs call narrowly scoped private routines that enforce ownership or verified staff access before encrypting/decrypting. Metadata (account ID, sender, timestamps) is not application-encrypted. Production transport uses HTTPS. This is server-side encryption at rest, not end-to-end encryption: authorized server-side code and privileged database operators can decrypt. Back up Vault and its recovery key securely; do not delete or overwrite v1. Future key rotation must preserve the old key until re-encryption is verified. No plaintext message logging is intentionally added; verify infrastructure request/SQL logging and retention settings before release. Do not apply this migration to an already deployed plaintext chat schema; the initial migration is updated because the feature has not been deployed. Verify encryption and authorization with the isolated commerce acceptance tests before applying to production.
