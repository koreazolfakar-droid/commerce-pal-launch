# Support chat interaction suite — secure rollout
## Phase 1 (this branch)
- Search decrypted messages already authorized by the existing RPC, per page; no new search index or plaintext persistence.
- Quote selected messages into an editable draft, not a verified reply foreign key.
- Optional generic notification while an open conversation is mounted; no message text on the lock screen. In-app new message counter.
- Five-star feedback is explicitly added to the encrypted message draft, not yet structured CSAT analytics.
- Attachment and voice preflight helpers, not wired to an upload or recording control.
## Phase 2 — private transport and message metadata (release blocked until tested)
- Add reply_to_message_id with server validation against the same conversation, nullable for legacy rows. Derive quoted excerpts from authorized message reads; do not trust client supplied author or ownership.
- Add a private read cursor per conversation and participant role. Update only to a server-verified existing opposite-party message, monotonically, after the message is actually visible in a focused thread. Never show read receipts from network success. Test wrong-account and staff MFA rejection.
- Use authenticated private Realtime channels for invalidation only (no decrypted messages, no ciphertext, no personal details); enforce authorization by conversation owner or existing MFA staff predicate. Trigger server-side invalidation on all message inserts, preserve polling fallback and reconnect catch-up; never expose the messages table to Realtime.
- Typing events expire after 5 seconds; throttle and authorize server-side, never send draft text. Test forged sender, cross-conversation subscription, token refresh, and revoked staff. Do not infer online status from typing.
- Push notifications require explicit subscription, encrypted subscription storage, session/account binding, unsubscribe on logout, rate limits, generic payload, delivery through service worker and compatible mobile platforms. Never send content to notification provider.
- Structured CSAT: one feedback per closed support session, account ownership enforced, score 1–5, optional encrypted comment; staff aggregate only under authorized role. Add session lifecycle first.
## Phase 3 — attachments and voice
- Use a private storage bucket or server-mediated encrypted object store. No public URL, no broad client list permission, no user-supplied object key. Server validates owner, staff MFA, upload intent, size, magic bytes and MIME. Preserve AES-256 at-rest confidentiality with server-managed keys and encrypted media bytes before permanent persistence.
- Start with JPEG/PNG/WebP, PDF, and approved audio formats. Reject SVG/HTML/executables, malformed files and oversized data; quarantine pending scan and re-encode images when feasible. Do not expose until clean. Enforce per-user/conversation quotas and delete abandoned uploads.
- Server binds authorized clean attachments to message transaction and rate limits. Reads must re-check account/staff authorization and use a short-lived authorized download response; no durable public links. Avoid logging filenames or object contents.
- Voice: explicit microphone consent and start/stop/cancel, 60-second limit, playback preview before upload, stop every media track on cancel/unmount/error. Client MIME detection is not a security check. Review current microphone Permissions-Policy before enabling only the necessary origin.
- Roll out only after isolated storage/RPC authorization tests, encrypted-at-rest checks, cross-account and revoked staff negative tests, upload fuzz cases, browser tests on Android/iOS/desktop, accessibility, reconnect and rollback tests. No migration or production changes in phase 1.
