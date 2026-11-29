# Customer support chat — release notes

- Native first-party chat with an authenticated customer account; guests are invited to sign in.
- Dashboard → Messages shows conversations and allows replies. A latest customer message is marked Needs reply (not a read receipt).
- Refreshes every 5 seconds in the open conversation and every 10 seconds in the inbox; no online-presence claims or push notifications.
- Before enabling the production UI, apply the matching Supabase migration and verify customer isolation, staff MFA access, sender impersonation rejection, and rate limits in an isolated database. The migration creates a new table and does not change existing customer data.
- Text only, 2,000 characters per message, 8 customer messages per minute, 100 per 24 hours. No file attachments, AI agent, anonymous guest access, or automated replies.
- Staff currently identify a conversation by abbreviated customer account ID; customer profile linking can be added later.
