# Space Call Android — support CSS parity increment

Baseline: PR #628 / 1.1.43. Source: src/components/support/support-conversation.css and SupportThread.tsx.

- Native toolbar 46dp, card background, logical padding and divider.
- Native transcript uses the shared CSS-derived palette; 83% message width, 16dp radius, 4dp logical tail, 12/8dp padding, incoming card and tinted outgoing card. Compose RGB interpolation is an approximation of CSS OKLab mixing.
- Native composer uses the shared palette, 16dp radius and 4dp spacing. Existing authenticated text-send and retry rules unchanged.
- Website bilingual empty-conversation suggestions populate a draft, not send automatically.
- Search loaded recent messages and reply quotes; explicit scope. Full cursor history and server-side read receipt actions are still open.
- Product feedback backend is draft-only in supabase/drafts; do not enable mutations or claim production availability until isolated DB validation and rollout.
- Outstanding: attachments/voice, product context and add-item, full history/lifecycle/rating, address wizard, SMS OTP, complete checkout QA and paired visual screenshots.
- No production transactions or messages were sent. No claim of full visual parity; run Android CI and authenticated staging verification.
