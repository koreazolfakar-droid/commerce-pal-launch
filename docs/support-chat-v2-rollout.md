# Space Call Support Chat V2

The storefront and dashboard use the same encrypted thread. The V2 reader supports cursor navigation and resolves a quoted message by its ID inside the authorized conversation. Legacy quotes still render from their existing encrypted text. The old RPCs remain available for existing clients and rollback.

## Deployment

The additive thread migration starts with `private.support_thread_settings.enabled` set to `false`. Check the branch suite against the isolated Supabase stack, including the browser reconnect and older-message navigation tests. On the target database, verify the migration version, current key helpers, message table ACLs, RLS on signal and receipt tables, and the `supabase_realtime` publication. Only the signal table belongs in that publication.

Once the migration and matching frontend are deployed and verified, set `enabled` to `true` on the private singleton. To roll back, set it to `false`. Keep the additive columns, tables and Vault secrets so versioned messages remain readable. Existing clients can read the replier's text through their original RPCs.

## Delivery and privacy

- Sent means the database accepted the request. Delivered means the recipient application fetched the individual message and acknowledged its ID. Read means the recipient application acknowledged the message while visible in a focused thread.
- The bounded FIFO retry queue keeps payloads in tab memory, scoped to the current account and conversation, and supports multiple queued messages. A browser unload warning is requested when unsent content exists; browsers may ignore it. Pending content is still lost when the tab closes or the account changes. An account-scoped app-root worker retries pending messages even when the conversation is closed or another route is active. Server authorization and lifecycle guards still apply; failed queue heads require retry or discard. The server uses the same request ID on every retry.
- The production thread uses versioned encryption at rest. The Matrix E2EE work has a separate deployment gate in [the threat model](./support-e2ee-threat-model.md).
- Image, voice and other attachment publishing depend on a compatible encrypted media schema and scanner. The thread can quote existing authorized messages without adding attachment bytes or a new URL.

Use synthetic customer and staff accounts for end-to-end testing. Test production reachability through read-only smoke checks.
