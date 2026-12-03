package store.spacecallapp.app

import android.os.Bundle
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class AndroidAccountActivity : ComponentActivity() {
    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val preference = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = preference.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val localId = BuildConfig.GOOGLE_WEB_CLIENT_ID
        val enabled = AndroidAuthPolicy.configured(localId)
        val credentials = CredentialManager.create(this)
        val api = AndroidCustomerAuth()
        fun l(en: String, arabic: String) = if (ar) arabic else en
        fun signInMessage(issue: AndroidAuthPolicy.SignInIssue): String {
            val copy = when (issue) {
                AndroidAuthPolicy.SignInIssue.CONFIGURATION -> l(
                    "Google sign-in is not enabled in this build.", "دخول Google مش مفعّل بهالنسخة.")
                AndroidAuthPolicy.SignInIssue.DEVICE -> l(
                    "Google sign-in needs an available Google account and up-to-date Google Play services.",
                    "دخول Google بحاجة لحساب Google متاح وخدمات Google Play محدّثة.")
                AndroidAuthPolicy.SignInIssue.GOOGLE_PROVIDER -> l(
                    "Google did not confirm sign-in for this app. Check the app's Google registration.",
                    "Google ما أكّدت الدخول لهالتطبيق. تأكّد من تسجيل نسخة التطبيق عند Google.")
                AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION -> l(
                    "The store could not verify your Google sign-in. Try again or share this support code.",
                    "المتجر ما قدر يتحقّق من دخول Google. جرّب من جديد أو شارك رمز الدعم.")
                AndroidAuthPolicy.SignInIssue.NETWORK -> l(
                    "Could not connect to sign in. Check your connection and try again.",
                    "ما قدرنا نتّصل لتسجيل الدخول. تأكّد من الإنترنت وجرّب من جديد.")
                AndroidAuthPolicy.SignInIssue.RATE_LIMIT -> l(
                    "Too many sign-in attempts. Wait and try again.", "صار في محاولات دخول كتيرة. انطر وجرّب من جديد.")
                AndroidAuthPolicy.SignInIssue.STORE_UNAVAILABLE -> l(
                    "Google sign-in is unavailable at the store right now. Try again later.",
                    "دخول Google مش متاح عند المتجر هلّق. جرّب بعد شوي.")
                AndroidAuthPolicy.SignInIssue.SESSION_REJECTED -> l(
                    "The store could not open a verified account session. Try signing in again.",
                    "المتجر ما قدر يفتح جلسة مؤكّدة لحسابك. جرّب تسجيل الدخول من جديد.")
            }
            return "$copy (${issue.code})"
        }
        setContent {
            val dark = preference.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            val scope = rememberCoroutineScope()
            val session by AppCustomerSession.state.collectAsStateWithLifecycle()
            val account = session?.takeIf { it.accessToken() != null }
            val browserStatus by GoogleBrowserAuth.status.collectAsStateWithLifecycle()
            var showAddresses by rememberSaveable { mutableStateOf(intent.getBooleanExtra("showAddresses", false)) }
            var busy by remember { mutableStateOf(false) }
            var message by remember { mutableStateOf("") }
            LaunchedEffect(browserStatus) {
                if (browserStatus == GoogleBrowserAuth.Status.Cancelled || browserStatus == GoogleBrowserAuth.Status.Failed) {
                    message = if (browserStatus == GoogleBrowserAuth.Status.Cancelled) l(
                        "Sign-in cancelled.", "تم إلغاء تسجيل الدخول.")
                    else signInMessage(AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION)
                    GoogleBrowserAuth.resetNotice()
                }
            }
            LaunchedEffect(session) {
                val current = session ?: return@LaunchedEffect
                if (current.accessToken() != null && intent.getBooleanExtra("returnToSupportChat", false)) {
                    finish()
                    return@LaunchedEffect
                }
                delay(current.remaining())
                AppCustomerSession.expire(current)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    if (account == null) {
                        GuestSignInSheet(ar, enabled, busy || browserStatus == GoogleBrowserAuth.Status.Verifying,
                            notice = if (enabled) message else signInMessage(AndroidAuthPolicy.SignInIssue.CONFIGURATION),
                            onClose = ::finish, onGoogle = {
                                if (busy || !enabled) return@GuestSignInSheet
                                busy = true
                                message = ""
                                scope.launch {
                                    var storeVerificationStarted = false
                                    try {
                                        if (withContext(Dispatchers.IO) { GoogleBrowserAuth.relayAvailable() }) {
                                            GoogleBrowserAuth.open(this@AndroidAccountActivity, ar)
                                            return@launch
                                        }
                                        val nonce = AndroidAuthPolicy.newNonce()
                                        val option = GetSignInWithGoogleOption.Builder(localId)
                                            .setNonce(AndroidAuthPolicy.hashNonce(nonce)).build()
                                        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                                        val returned = credentials.getCredential(context = this@AndroidAccountActivity, request = request).credential
                                        if (returned !is CustomCredential || returned.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                            message = signInMessage(AndroidAuthPolicy.SignInIssue.GOOGLE_PROVIDER)
                                        } else {
                                            val idToken = GoogleIdTokenCredential.createFrom(returned.data).idToken
                                            storeVerificationStarted = true
                                            val verified = withContext(Dispatchers.IO) { api.signIn(idToken, nonce) }
                                            if (verified.accessToken() == null) {
                                                message = signInMessage(AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION)
                                            } else {
                                                AppCustomerSession.accept(verified)
                                            }
                                        }
                                    } catch (e: CancellationException) { throw e }
                                    catch (_: GetCredentialCancellationException) {
                                        message = l("Sign-in cancelled.", "تم إلغاء تسجيل الدخول.")
                                    } catch (_: NoCredentialException) {
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (_: GetCredentialProviderConfigurationException) {
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (_: GetCredentialUnsupportedException) {
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (failure: Exception) {
                                        message = signInMessage(AndroidAuthPolicy.signInIssue(storeVerificationStarted, failure))
                                    } finally { busy = false }
                                }
                        })
                    } else Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
                        TopAppBar(title = { Text(if (showAddresses) l("Saved addresses", "العناوين المحفوظة")
                            else l("Your account", "حسابك")) }, navigationIcon = {
                            TextButton(onClick = {
                                if (showAddresses && !intent.getBooleanExtra("showAddresses", false)) showAddresses = false else finish()
                            }) { Text(l("Back", "رجوع")) }
                        })
                    }) { insets ->
                        Column(Modifier.padding(insets).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (showAddresses) {
                                key(account.customerId) { SavedAddresses(account, ar) }
                            } else {
                                Text(l("Signed in", "تم تسجيل الدخول"), style = MaterialTheme.typography.headlineSmall)
                                if (account.displayEmail.isNotBlank()) Text(account.displayEmail)
                                OutlinedButton(onClick = { showAddresses = true }) {
                                    Text(l("Saved addresses", "العناوين المحفوظة"))
                                }
                                OutlinedButton(onClick = {
                                    startActivity(Intent(this@AndroidAccountActivity, AndroidOrdersActivity::class.java))
                                }) { Text(l("My orders", "طلباتي")) }
                                OutlinedButton(enabled = !busy, onClick = {
                                    if (busy) return@OutlinedButton
                                    busy = true
                                    message = ""
                                    val previous = AppCustomerSession.clear()
                                    scope.launch {
                                        try {
                                            val confirmed = previous == null || withContext(Dispatchers.IO) { api.signOut(previous) }
                                            try { credentials.clearCredentialState(ClearCredentialStateRequest()) }
                                            catch (e: CancellationException) { throw e }
                                            catch (_: Exception) { /* local session is already cleared */ }
                                            if (!confirmed) message = l("Signed out here. Server sign-out was not confirmed.",
                                                "تسجّلت خروج من التطبيق. الخروج على الخادم مش مؤكّد.")
                                        } finally { busy = false }
                                    }
                                }) { Text(l("Sign out", "تسجيل الخروج")) }
                            }
                            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                            if (message.isNotBlank()) Text(message)
                        }
                    }
                }
            }
        }
    }
}


@Composable
private fun SavedAddresses(account: CustomerAppSession, ar: Boolean) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var refresh by remember { mutableIntStateOf(0) }
    val addresses by produceState<Result<List<CheckoutAddress>>?>(null, account, refresh) {
        value = null
        value = try { Result.success(withContext(Dispatchers.IO) { CheckoutAddress.load(account) }) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(account)
            Result.failure(e)
        }
    }
    when {
        addresses == null -> CircularProgressIndicator(Modifier.size(24.dp))
        addresses?.isFailure == true -> {
            Text(l("Could not load your saved addresses.", "تعذّر تحميل العناوين المحفوظة."))
            TextButton(onClick = { refresh++ }) { Text(l("Try again", "أعد المحاولة")) }
        }
        addresses?.getOrNull().isNullOrEmpty() -> Text(l("You have no saved addresses.", "لا توجد عناوين محفوظة."))
        else -> addresses?.getOrNull()?.forEach { address ->
            OutlinedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(address.title, style = MaterialTheme.typography.titleLarge)
                    Text(address.detail, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
