# Support photo sharing rollout

This change adds the scanner worker and readiness gate; it does not enable photo sharing in production. The Supabase media schema and signals schema were absent at the time of inspection. The SQL in docs is a candidate, not an applied migration.

## Pre-release
1. Generate registered migrations from the two SQL candidates with Supabase CLI on an isolated stack. Validate all RPC grants, customer isolation, staff MFA, encrypted bytes, rollback and existing chat functionality.
2. Deploy the scanner script in a dedicated non-root container with a current supported ClamAV version and updated official signatures. Restrict egress to the project's Supabase API and signature updates, use a read-only filesystem except temporary space and signature storage, and cap memory/CPU. Supply SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY as server-only secrets. Never ship the key to the browser or logs. Run `node scripts/support-media-scanner.mjs` as the supervised worker. Do not run inside the public storefront worker.
3. Test real clean images, rejected/invalid media, stale signatures, scanner outage, 5 MB limits, concurrent publication, queue cleanup, wrong-customer reads and service-role-only scan endpoints. The unit tests mock the antivirus verdict and do not certify actual files.
4. Enable scanner_ready only after successful isolated acceptance. The worker heartbeat must remain fresh, otherwise new uploads are refused. Check actual delivery of a customer image and staff reply in staging. Review microphone and PDF/audio handling separately before enabling those flows.
5. Apply reviewed migrations, deploy scanner, then release the client after staged acceptance. Keep scanner_ready false during rollback or uncertainty.

Reference: https://docs.clamav.net/manual/Usage/Scanning.html

## Versioned encryption compatibility
Install this candidate only after the versioned key helpers and V2 writer are verified. Each encrypted attachment records its key version; publication uses the existing version-aware thread writer. Retain historical Vault keys for attachments even after message rekeying. The disposable commerce test exercises real PostgreSQL/PostgREST and scanner-role authorization, with an explicitly simulated verdict; it does not certify ClamAV, production readiness or E2EE. Keep `scanner_ready=false` until the real scanner is deployed and clean/rejected files are verified. No production schema or activation changes are authorized by a passing source test alone.

The authenticated resume RPC returns only the original uploader's oldest unpublished, unexpired pending or approved attachment ID, including after reload. It does not expose bytes, bypass scanning, or automatically publish an attachment. The production scanner and readiness gates remain required.
