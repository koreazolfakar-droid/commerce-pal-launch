# Space Call Android

This directory contains the native Space Call customer app and the hardened Trusted Web Activity (TWA) used for existing storefront flows.

## Identity

- Production application ID: `store.spacecallapp.app`
- Test application ID: `store.spacecallapp.app.debug`
- Minimum SDK: API 24
- Target / compile SDK: API 36
- Android Browser Helper: 2.7.3

## Architecture

Android opens a Kotlin and Compose storefront. The native app reads the production storefront's public catalogue and CMS and uses the same authenticated Supabase endpoints for creating orders and reading order history. Shop and search currently use Android Views. Product variants, the bag, checkout, order history, saved-address selection, wishlist, and the category, brand and collection directories have native routes.

The launcher's canonical App Links open native screens for migrated routes. Remaining links can open the legacy TWA or a browser. The application has no embedded WebView. See the [parity audit](parity/audit.md) for the migration boundary and verification status.

Checkout uses the web storefront's server-owned stock, pricing and delivery validation. The app keeps delivery details in memory. A device-keystore HMAC protects the fingerprint used to resolve retries after ambiguous network failures. Only the verified account's access token is sent to the order API.

## Security baseline

- cleartext HTTP disabled
- backups and device-transfer extraction disabled
- broad media/storage permissions forbidden
- native camera/media permissions are intentionally absent; browser/system pickers own those flows
- checkout asks for foreground location only after the customer chooses to use it
- FileProvider is private and app-scoped
- release builds are non-debuggable and R8/resource shrinking is enabled
- release APK/AAB generation is blocked without the persistent release signing key
- test and release signing identities are kept separate
- Digital Asset Links are required on the canonical `www` origin with no redirect

## Digital Asset Links

The production site must return HTTP 200 with `Content-Type: application/json` at:

`https://www.spacecallapp.store/.well-known/assetlinks.json`

No 301/302 redirect is allowed for that path.

The checked-in production file intentionally contains no debug certificate.
Debug builds use `store.spacecallapp.app.debug` and do not request production App
Link verification. This prevents a disposable test signing key from ever becoming
trusted by the production domain.

Before Play Store release, add the persistent Play App Signing certificate
fingerprint for `store.spacecallapp.app`. The release build requests App Link
verification and the security gate rejects a signed production build unless the
active release certificate is present in `assetlinks.json`.

## Signing

Release builds require:

- `ANDROID_KEYSTORE_PATH`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

The native Google credential configuration uses the public OAuth Web client ID in `config/google-web-client-id.txt`. Set `VITE_WHISH_MONEY_ACCOUNT` and `VITE_WHISH_MONEY_ACCOUNT_NAME` to the same public transfer details used by the storefront if Whish Money is configured. Authenticated purchase testing requires an isolated Supabase environment.

Debug APKs use the build environment's debug signing identity and the separate
`store.spacecallapp.app.debug` package. They are for install/runtime testing only
and are intentionally not trusted by the production Digital Asset Links file.

Never commit a production keystore or signing password. The Play/release identity
must be persistent and must never reuse a disposable debug signing key.

## Validation

A green Android pipeline must include all of the following:

1. source security gate
2. native catalogue model regression checks and Android lint with real errors blocking; warnings remain visible for review
3. debug APK build
4. APK signature/package inspection
5. emulator install and cold-launch smoke test
6. crash-buffer and fatal-log scan
7. Digital Asset Links validation
8. signed release APK/AAB only when persistent release signing is configured


## Camera, photos and location

The app does not request camera, broad media-library, storage, or background-location permissions. The checkout location action can request coarse or fine foreground location. The customer can enter delivery details manually and remove an attached location before submitting.


## Native Google sign-in verification

Every customer APK reads the public Google **Web** OAuth audience from
`android/config/google-web-client-id.txt`. It must match the existing web
provider configured for the Space Call Supabase project. It is not a secret.
Do not substitute the Android client ID or commit OAuth secrets or private
signing material. Missing or malformed public configuration fails the build;
the GitHub variable is no longer a prerequisite.

Google also checks the installed package and its signing certificate. Use the
SHA-1 printed by `apksigner verify --print-certs <apk>` (also captured as
`android-signing.txt` by CI) to register that package/certificate pair as an
Android OAuth client in the same Google Auth Platform project as the Web
audience. Use `store.spacecallapp.app.debug` only for the test APK, and the
Play **app signing** certificate for the published `store.spacecallapp.app`
app. A generic CI debug fingerprint may vary by run. Never send signing keys,
passwords, verification codes or account tokens for verification.

The guest emulator check confirms the CTA is actionable from Home and Support,
but it does not select a Google account. The release gate is a successful
sign-in on a Play-services-capable device using a registered, signed build and
approved test account: select Google account, verify the Supabase session, see
the native account page and return to the signed-in support conversation.
If it fails, record only the visible SC-G support code.
