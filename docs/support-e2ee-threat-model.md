# Support chat E2EE — staged implementation and threat model

Production currently uses server-side AES-256 OpenPGP with versioned Vault keys. This is not E2EE. No production UI, message transport, database schema or encryption badge is changed by this prototype.

## Server-compromise hardening
- The direct message table grants to service_role, anon, authenticated and PUBLIC are revoked in production. Existing authenticated RPCs remain the only application access path.
- Supabase-managed Vault grants to service_role are a separate residual risk: the grantor is supabase_admin, and the postgres role cannot effectively revoke those original grants. An attempted transactional revoke was rolled back by its explicit ACL verification. Do not claim this risk has been closed. Request provider-supported privilege restriction or isolate key custody from the database.
- A compromised postgres account, provider, application origin or staff session can still expose legacy messages. Do not disclose plaintext or key material in logs.

## E2EE target
Use the established Matrix JS SDK Rust crypto backend instead of a new custom cryptographic protocol. Reference: https://github.com/matrix-org/matrix-js-sdk and https://matrix-org.github.io/matrix-js-sdk/interfaces/crypto-api.CryptoApi.html.
- Separate encrypted rooms per conversation, with independently verified customer and individually enrolled support devices. Never share one staff account or private key.
- Provision the SDK and homeserver in an isolated environment, pin dependencies and lockfiles, and initialize Rust crypto with client-side persistent storage. Use verified device isolation at encryption time, not only a UI preflight.
- The preflight prototype rejects unknown rooms, encryption downgrade, unexpected membership/invitations, changed identities and unsigned devices. Its mock tests check policy, not actual encryption or resistance to malicious server state. Never treat its return value as sufficient authorization to send.
- Protect independent identity verification (QR/SAS, cross-signing and out-of-band staff identity trust). Test key replacement, replay, device revocation, membership races, sync failures and recovery.
- No plaintext fallback. An E2EE send failure must preserve the unsent draft only locally and never call legacy Supabase send RPCs. Test wire traffic to ensure only encrypted room events and encrypted attachments are transmitted.
- Keep old server-encrypted history separate and honestly labeled. Server-generated order updates must be separate authenticated system events or client-rendered encrypted messages; never silently send sensitive details as plaintext. Product authorization, order mutations and inventory stay on existing verified server RPCs.
- Existing media scanner cannot inspect E2EE attachments; implement sender-side checks and safe recipient handling before enabling them. Never send private keys to the scanner.
- No server-readable previews, search indexes, notifications or support exports for E2EE content. Recovery must use device-held recovery material, not a server-held plaintext recovery key.
- Web E2EE cannot protect a user from malicious JavaScript delivered by a compromised site origin. Separate trusted clients and independently verified, signed distribution are required for a stronger malicious-origin threat model.

## Release gates
Require actual two-device customer/staff test on an isolated homeserver, ciphertext-only network capture, verified identity/key replacement rejection, recovery and device revocation, membership isolation, migration coexistence, dependency audit and independent security review. Do not enable E2EE, or claim that it is active, until these gates pass.
