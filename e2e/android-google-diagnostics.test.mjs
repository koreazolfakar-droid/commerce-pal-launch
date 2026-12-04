import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = name => readFileSync(`android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, 'utf8');

test('trace distinguishes provider return, token exchange and existing server user verification', () => {
  const screen = read('AndroidAccountActivity');
  const auth = read('AndroidCustomerAuth');
  assert.match(screen, /GOOGLE_REQUEST\)[\s\S]*credentials\.getCredential[\s\S]*GOOGLE_RETURNED\)/);
  assert.match(auth, /STORE_EXCHANGE\)[\s\S]*request\("\/token\?grant_type=id_token"[\s\S]*STORE_GRANT_RECEIVED\)/);
  assert.match(auth, /STORE_USER_VERIFY\)[\s\S]*request\("\/user"[\s\S]*confirmedCustomer[\s\S]*STORE_VERIFIED\)/);
  assert.match(screen, /GetCredentialCancellationException\)[\s\S]*PROVIDER_NOT_AUTHORIZED/);
});

test('diagnostics leave the app only via a user copy action without raw login inputs or errors', () => {
  const view = read('GuestSignInSheet');
  const trace = read('GoogleSignInTrace');
  assert.match(view, /TextButton\(onClick = onCopyDiagnostics\)/);
  assert.match(view, /Copy sign-in diagnostics/);
  assert.match(read('AndroidAccountActivity'), /onCopyDiagnostics = \(?\{[\s\S]*setPrimaryClip\(/);
  assert.doesNotMatch(trace, /Log\.|println\(|SharedPreferences|FileOutputStream|Throwable|Exception|\btoken:|\bnonce:|\bemail:/i);
});

test('the auth requests contribute only numeric HTTP statuses to their phase', () => {
  assert.match(read('CustomerStoreApi'), /val status = connection.responseCode\s*onHttpStatus\?\.invoke\(status\)/);
  assert.match(read('AndroidCustomerAuth'), /onHttpStatus = trace\?::recordHttpStatus|onHttpStatus = trace\?\.let \{ it::recordHttpStatus \}/);
  assert.match(read('GoogleSignInTrace'), /if \(outcome != null \|\| status !in 100\.\.599\) return/);
});

test('browser sign-in stays user initiated and its PKCE exchange shares server verification', () => {
  const account = read('AndroidAccountActivity');
  const browser = read('GoogleBrowserAuth');
  const auth = read('AndroidCustomerAuth');
  const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.match(read('GuestSignInSheet'), /TextButton\(onClick = onBrowserGoogle/);
  assert.match(account, /onBrowserGoogle = \{[\s\S]*GoogleBrowserAuth\.relayAvailable\(\)[\s\S]*GoogleBrowserAuth\.open\(/);
  assert.match(browser, /appendQueryParameter\("code_challenge_method", "s256"\)/);
  assert.match(browser, /pending\.getString\("state", null\) != result\.state/);
  assert.match(browser, /BROWSER_RETURNED[\s\S]*exchangeBrowserCode\(code, pending\.verifier, pending\.trace\)/);
  assert.match(browser, /if \(pending\.returnToSupport\) AndroidSupportChatActivity::class\.java[\s\S]*openDestination\(destination\)/);
  assert.match(browser, /Intent\.FLAG_ACTIVITY_NEW_TASK or Intent\.FLAG_ACTIVITY_CLEAR_TOP or Intent\.FLAG_ACTIVITY_SINGLE_TOP/);
  assert.match(auth, /put\("auth_code", code\)\.put\("code_verifier", verifier\)[\s\S]*request\("\/token\?grant_type=pkce"[\s\S]*verifySession\(grant, started, trace\)/);
  assert.match(manifest, /name="\.AndroidGoogleCallbackActivity"[\s\S]*<data android:scheme="\$\{applicationId\}" android:host="auth" android:path="\/callback"\s*\/>/);
});
