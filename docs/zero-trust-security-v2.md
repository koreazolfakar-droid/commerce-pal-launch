# Space Call Zero Trust Security V2 — phased rollout

Phase 1: harden existing staff password gateway. Validate the complete HIBP range response and limit the response body to 1 MiB; reject malformed/empty/duplicate records, unsafe counts and padding-only responses. Check current staff authorization and live session before external screening and again before password mutation. This narrows but does not eliminate the cross-service revocation race. Keep the existing AAL2, role, JWT, password length and audit policy unchanged.

Rollout: run full CI, isolated Edge tests and an authenticated synthetic-account smoke test before deploying dashboard-update-password with _shared/requestBody.ts and _shared/pwnedPasswordRange.ts (verify_jwt=true). Do not use real customer passwords or mutate real accounts for tests.

Next phases (not implemented here):
- Inventory all direct Auth entry points and native CAPTCHA/rate-limit configuration. Do not claim the application HIBP gateway covers direct Auth requests.
- Design a server-side dashboard session/BFF using secure HttpOnly cookies, explicit CSRF protection, refresh rotation, revocation and no privileged browser bypass. Maintain RLS; migrate every privileged client operation before enforcing BFF-only access.
- Stage mandatory staff passkeys with enrollment, recovery and a tested break-glass policy. Preserve existing MFA access until migration is verified.
- Test policy enforcement at API/database boundaries, including revoked sessions, wrong roles, cross-account access and recovery.
- Native leaked-password protection remains a separate Supabase plan/configuration limitation. No paid service or account configuration is changed by this phase.
