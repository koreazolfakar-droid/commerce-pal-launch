# Guest support and account linking

## Implemented

- Google OAuth and existing authenticated support are unchanged.
- Guest intake collects name, phone and email; the server issues a random public Support ID and a separate 256-bit session secret. The Support ID never authenticates.
- Guest contact and message bodies are encrypted; guest tables are private with RLS and direct access revoked.
- Staff approval, rejection and blocking use the canonical dashboard MFA/step-up authorization gate.
- Guest message reads and writes require an unexpired session proof and an approved case.
- An approved guest can claim only the isolated support case after signing in to an existing authenticated account, proving possession of the guest session secret, and matching the encrypted submitted email to the account's server-confirmed `auth.users.email_confirmed_at` email. The claim is atomic, row-locked and idempotent for the same account; it rejects another account's claim.
- The guest route exposes this claim action only when Supabase reports a currently signed-in account with a confirmed email. The database repeats all security checks; the UI is not trusted.

## Explicitly not implemented

- Orders are not claimed: the current store order schema does not provide a cryptographic per-record guest ownership proof. A self-reported email, phone, shipping name or address is not sufficient evidence.
- Saved delivery addresses are not claimed for the same reason; no independent address-ownership proof exists in the guest case.
- Profile fields are not overwritten or populated from unverified guest contact data.
- Guest messages remain in the isolated guest tables and are associated through the claimed case; they are not copied into registered-customer chat.
- Real-time push notifications are not yet wired; the current inbox uses polling.

## Release acceptance still required

- Run the new claim migration and all prior migrations on an isolated Supabase/Postgres instance.
- Exercise two guest cases and two verified Google accounts: wrong verified email, unverified email, guessed Support ID, wrong/stolen/expired session secret, replay, concurrent claims, already-claimed-by-other-account, and revoked/blocked cases.
- Verify a successful claim preserves all guest message IDs and does not create or mutate any order, payment, fulfillment, address or profile row.
- Verify existing Google OAuth, checkout, registered-customer chat and Chat V2 regressions on a branch synchronized with current main.
- Run full CI on the synchronized head. No production migration, merge or deployment before these checks pass.
