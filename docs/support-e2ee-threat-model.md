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

## Experimental transport and verification
`src/lib/supportE2eeTransport.mjs` now initializes the SDK's Rust crypto with an encrypted IndexedDB store (a locally supplied 32-byte storage key), exclusive per-device Web Lock, and OnlySignedDevicesIsolationMode. It accepts only independently enrolled room/participant identifiers and an authenticated Matrix device session. It refuses plaintext room sends, foreign origins, redirects, URL access tokens, unexpected event fields, unsupported media/state mutations and wrong rooms. Its receiver filters out unencrypted, undecryptable, untrusted, duplicate and unrelated timeline events; only text nodes are returned. There is no legacy Supabase message fallback.
 
The transport is not yet connected to any UI or deployed homeserver. It depends on a future independently trusted enrollment flow, authenticated device provisioning, persistent local storage-key management and SDK installation with audited pinned lockfile. The network guard is defense in depth, not proof of ciphertext correctness, protection against a malicious SDK, or complete DLP: other Matrix crypto/sync endpoints must remain available. Mock tests do not prove genuine cryptographic interoperability, membership-race resistance or recovery.

For integration, use two separate browser profiles, distinct enrolled Matrix users/devices, verified cross-signing in an encrypted room, and no production customer data. Start each session with the SDK exports createClient, OnlySignedDevicesIsolationMode and EventShieldColour. Wait for SYNCING and verified device discovery; send unique synthetic text from each device, confirm it appears only in the other device's verified decrypted timeline, and inspect outgoing room requests for m.room.encrypted and absence of plaintext. Then test key substitution, unknown devices, room changes, unverified receivers, offline retry and cross-tab locking. Do not call the live support RPCs in this test.

## Disposable real crypto CI
A dedicated workflow installs Matrix JS SDK 45.2.0 and its Rust WASM 18.9.2 in a separate test package and starts a temporary loopback-only Synapse v1.166.0 instance. It creates three synthetic accounts; two devices exchange Megolm messages while a nonmember is denied history. The test captures outgoing room requests and retrieves server-stored events, asserting ciphertext and no message plaintext. It also asserts that the actual SDK preflight denies unverified users. This test intentionally uses SDK defaults for the separate interoperability exercise; it does not prove cross-signing or production transport readiness. Its test-only memory stores and loopback HTTP are never used in production.

The package versions are exact, but the transitive npm lockfile has not yet been generated/committed because the development environment cannot reach npm. The CI install is diagnostic; obtain and review the generated lockfile and pin the container image by digest before a production release. The temporary CI instance does not establish a live Matrix service, and no customer traffic is routed there.
