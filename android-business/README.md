# Space Call Business — support-only Android preview

Standalone native Kotlin / Jetpack Compose project. Does not change the existing customer Android TWA, storefront or dashboard. All records are fictional, local to memory and reset after process death. No INTERNET permission, no real authentication or production messaging, no APK signed or published.

## Run
Open android-business/ in Android Studio with JDK 17, Android SDK 35 and compatible Gradle (8.11.1). Sync and run the debug app. Run :app:testDebugUnitTest and :app:assembleDebug. No wrapper is committed in this initial preview; use a trusted installed Gradle 8.11.1 or generate the wrapper locally. Build verification is required before release.

## Next integration milestones
- Staff authentication: inspect current dashboard identity, Turnstile, throttling, Auth0 if configured, passkey and MFA checks. Implement approved mobile PKCE flow or server-mediated equivalent, requiring staff authorization and strong assurance server-side; no client assertion or service-role key. Never allow mobile login to bypass current checks. Store session material using Android Keystore-backed encryption only if needed; clear on logout/revocation.
- Existing encrypted support RPC boundary (src/lib/supportChat.ts): list_store_support_inbox(p_offset), support_customer_profiles(p_customer_ids), read_store_support_messages_v2(p_customer_id,p_offset), send_store_support_message(p_customer_id,p_sender='support',p_body), send_store_support_product for verified catalog context. All calls require staff access as appropriate. Do not subscribe directly to the encrypted table or expose Vault secrets. Preserve 50-row paging (inbox 51 sentinel), 2000-character limit and server-side authorization. Validate current production schema before integration.
- Match existing foreground polling behavior: thread 2s and inbox 3s with bounded failure backoff; stop when backgrounded. Avoid duplicate sends on ambiguous network failures.
- FCM: register staff device tokens only after authentication; server-side authorization, token revocation, no message/customer data in notification payload, generic text and authenticated deep links. Configure Firebase project and Android app, with server credentials only in protected server secrets.
- Test nonstaff, expired sessions, AAL1 rejection, account revocation, cross-account access, background privacy, reply and sync with staging. Verify that existing dashboard and storefront are unchanged before merging.
