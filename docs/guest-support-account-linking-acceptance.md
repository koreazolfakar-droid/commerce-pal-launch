# Guest support and account linking

Release acceptance criteria (implementation pending).

- Google OAuth and existing authenticated support remain unchanged.
- Guest submits name, phone and email; server issues opaque public support ID and separate high-entropy session credential. Public ID never authorizes reads or writes.
- Staff with existing support authorization and MFA can approve, reject or revoke. Pending/rejected/revoked guests cannot send messages. Rate limits and CAPTCHA protect requests.
- Claim requires authenticated verified email plus proof of guest session ownership or independent verified recovery. Never claim by matching self-reported email or phone alone.
- Link transaction must be atomic and idempotent, reject cross-account claims, preserve message IDs, order IDs, payment and fulfillment state, and revoke obsolete guest access. Only independently proven guest orders may be linked. Preserve existing verified profile fields; ask before replacing conflicting contact/address data.
- Test two guests and two Google accounts, guessed IDs, stolen/expired credentials, concurrent claims, wrong email, unverified email, revoked access, direct database access, staff authorization, and existing Google checkout and chat regression. Test mobile request/approval/restore flow. No production deployment until isolated database and CI checks pass.
