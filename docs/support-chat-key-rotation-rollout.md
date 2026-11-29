# Support chat key rotation — staging gate

This change is a review candidate, not an automatically applied migration. It retains the existing OpenPGP AES-256 encryption and all public RPC signatures. It does not implement AES-GCM, Signal, or E2EE. Database operators with Vault access still can decrypt messages.

## Design
- Preserve the original v1 secret. Provision v2 at activation and record the active version in a private singleton table.
- Writers persist the exact version used for message body and catalog context; history and inbox readers select each row's version.
- A privileged database operator can rotate again using the private rotation routine; it returns a version number only. Browser users and service_role have no execution grant.
- A bounded rekey routine processes up to 500 messages per transaction, including context, preserving IDs and timestamps. Do not destroy historical keys: backups, interrupted batches and old transactions can still depend on them.
- Order-status and order-addition notifications use the existing text writer; no storefront API change.
- If the separate attachment schema already exists the candidate aborts. Integrate and verify media-specific versioned keys before either feature is rolled out together. No bypass of the scanner.

## Mandatory pre-deployment tests on disposable Supabase
1. Verify the deployed definitions and owner/ACLs of all support routines, table triggers, writers, Vault access, and the absence of a media schema. Verify v1 recovery from a test backup.
2. Create customer A/B and MFA staff fixtures; send v1 text/product/order messages. Record IDs and expected contents using synthetic data only.
3. Execute the candidate transaction. Send v2 text/product/order messages; confirm old and new messages and product snapshots are readable by their authorized participants, with pagination, inbox sorting, blocking and rate limits intact.
4. Verify cross-customer access, anonymous reads/writes, staff impersonation, non-MFA access, key helper execution and direct message table access remain denied. Check actual database ACLs, not just source.
5. Rotate to v3; send concurrent messages; rekey in small batches; verify all message bodies and product contexts round-trip, IDs and dates unchanged. Test concurrent reads/writes and invalid batch sizes. Confirm a malformed ciphertext or unavailable key fails closed and the batch rolls back.
6. Check timings under realistic load, SQL/API logging (never record bodies or keys), backups and restore, and Supabase security advisors. No production customer data in testing.
7. Only then promote the reviewed SQL into a new migration through the normal release workflow; do not auto-merge or apply this draft. Plan a maintenance window for the initial table lock. Once v2 messages exist, do not roll back to v1-only functions; use a forward fix or validated recovery plan.

Future phases: separate keys for attachments, external KMS/envelope encryption and threat-model review for genuine multi-device E2EE. Full E2EE would require redesigning server-generated order messages, attachment scanning, staff device enrollment, key recovery and access revocation; no E2EE badge should be shown before that work is validated.
