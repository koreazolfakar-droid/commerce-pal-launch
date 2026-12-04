package store.spacecallapp.app

import android.os.Bundle
import android.content.Intent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.viewModels
import java.security.MessageDigest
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
import androidx.credentials.exceptions.GetCredentialInterruptedException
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
    private val signInDiagnostics: SignInDiagnosticsModel by viewModels()

    @Suppress("DEPRECATION") // Compatibility with devices predating SigningInfo.
    private fun installedSignerSha1(): String? = runCatching {
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES
            else PackageManager.GET_SIGNATURES
        val info = packageManager.getPackageInfo(packageName, flags)
        val signer = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners?.singleOrNull()
            else info.signatures?.singleOrNull()
        signer?.let { MessageDigest.getInstance("SHA-1").digest(it.toByteArray()).joinToString("") { byte ->
            "%02x".format(byte.toInt() and 0xff)
        } }
    }.getOrNull()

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
                when (val status = browserStatus) {
                    GoogleBrowserAuth.Status.Cancelled -> {
                        message = l("Google sign-in in the browser didn't complete. (SC-G12)",
                            "تسجيل دخول Google عبر المتصفح ما اكتمل. (SC-G12)")
                        GoogleBrowserAuth.resetNotice()
                    }
                    is GoogleBrowserAuth.Status.Failed -> {
                        message = signInMessage(status.issue)
                        GoogleBrowserAuth.resetNotice()
                    }
                    else -> Unit
                }
            }
            LaunchedEffect(session) {
                val current = session ?: return@LaunchedEffect
                if (current.accessToken() != null) {
                    signInDiagnostics.clear()
                    if (intent.getBooleanExtra("returnToSupportChat", false)) {
                        finish()
                        return@LaunchedEffect
                    }
                }
                delay(current.remaining())
                AppCustomerSession.expire(current)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    if (account == null) {
                        GuestSignInSheet(ar, enabled, busy || browserStatus == GoogleBrowserAuth.Status.Verifying,
                            notice = if (enabled) message else signInMessage(AndroidAuthPolicy.SignInIssue.CONFIGURATION),
                            onClose = {
                                GoogleBrowserAuth.clearPending(this@AndroidAccountActivity)
                                finish()
                            },
                            onBrowserGoogle = {
                                if (!busy && browserStatus != GoogleBrowserAuth.Status.Verifying) {
                                    busy = true
                                    message = ""
                                    val trace = signInDiagnostics.begin()
                                    scope.launch {
                                        try {
                                            check(withContext(Dispatchers.IO) { GoogleBrowserAuth.relayAvailable() })
                                            GoogleBrowserAuth.open(this@AndroidAccountActivity, ar, trace)
                                        } catch (cancelled: CancellationException) {
                                            trace.finish(GoogleSignInTrace.Outcome.APP_INTERRUPTED)
                                            throw cancelled
                                        } catch (_: Exception) {
                                            trace.finish(GoogleSignInTrace.Outcome.BROWSER_UNAVAILABLE)
                                            message = l("Couldn't open Google sign-in in your browser. Try again. (SC-G13)",
                                                "تعذّر فتح دخول Google بالمتصفح. جرّب من جديد. (SC-G13)")
                                        } finally { busy = false }
                                    }
                                }
                            },
                            onCopyDiagnostics = ({
                                val trace = signInDiagnostics.last ?: signInDiagnostics.begin().apply {
                                    finish(GoogleSignInTrace.Outcome.BUILD_CONFIG)
                                }
                                (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(
                                    ClipData.newPlainText("Space Call sign-in diagnostics",
                                        trace.report(Build.VERSION.SDK_INT, installedSignerSha1())))
                                if (Build.VERSION.SDK_INT < 33)
                                    Toast.makeText(this, l("Diagnostics copied.", "تم نسخ التشخيص."), Toast.LENGTH_SHORT).show()
                                Unit
                            }).takeIf { !busy && (signInDiagnostics.last != null || !enabled) },
                            onGoogle = {
                                if (busy || !enabled || browserStatus == GoogleBrowserAuth.Status.Verifying) return@GuestSignInSheet
                                GoogleBrowserAuth.clearPending(this@AndroidAccountActivity)
                                busy = true
                                message = ""
                                val trace = signInDiagnostics.begin()
                                scope.launch {
                                    var storeVerificationStarted = false
                                    var parsingCredential = false
                                    try {
                                        val nonce = AndroidAuthPolicy.newNonce()
                                        val option = GetSignInWithGoogleOption.Builder(localId)
                                            .setNonce(AndroidAuthPolicy.hashNonce(nonce)).build()
                                        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                                        trace.mark(GoogleSignInTrace.Stage.GOOGLE_REQUEST)
                                        val returned = credentials.getCredential(context = this@AndroidAccountActivity, request = request).credential
                                        trace.mark(GoogleSignInTrace.Stage.GOOGLE_RETURNED)
                                        if (returned !is CustomCredential || returned.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                            trace.finish(GoogleSignInTrace.Outcome.UNEXPECTED_CREDENTIAL)
                                            message = signInMessage(AndroidAuthPolicy.SignInIssue.GOOGLE_PROVIDER)
                                        } else {
                                            parsingCredential = true
                                            val idToken = GoogleIdTokenCredential.createFrom(returned.data).idToken
                                            parsingCredential = false
                                            trace.mark(GoogleSignInTrace.Stage.CREDENTIAL_PARSED)
                                            storeVerificationStarted = true
                                            val verified = withContext(Dispatchers.IO) { api.signIn(idToken, nonce, trace) }
                                            if (verified.accessToken() == null) {
                                                trace.finish(GoogleSignInTrace.Outcome.SESSION_REJECTED)
                                                message = signInMessage(AndroidAuthPolicy.SignInIssue.STORE_VERIFICATION)
                                            } else {
                                                AppCustomerSession.accept(verified)
                                                trace.mark(GoogleSignInTrace.Stage.SESSION_ACCEPTED)
                                                trace.finish(GoogleSignInTrace.Outcome.SUCCESS)
                                                signInDiagnostics.clear()
                                                if (intent.getBooleanExtra("returnToSupportChat", false)) finish()
                                            }
                                        }
                                    } catch (e: CancellationException) {
                                        trace.finish(GoogleSignInTrace.Outcome.APP_INTERRUPTED)
                                        throw e
                                    } catch (_: GetCredentialCancellationException) {
                                        trace.finish(GoogleSignInTrace.Outcome.PROVIDER_NOT_AUTHORIZED)
                                        message = l("Google sign-in didn't complete. Copy the diagnostics if it happens again. (SC-G09)",
                                            "ما اكتمل تسجيل الدخول عبر Google. إذا تكرّرت، انسخ التشخيص. (SC-G09)")
                                    } catch (_: GetCredentialInterruptedException) {
                                        trace.finish(GoogleSignInTrace.Outcome.PROVIDER_INTERRUPTED)
                                        message = l("Google sign-in was interrupted. Try again. (SC-G10)",
                                            "انقطع تسجيل الدخول عبر Google. جرّب من جديد. (SC-G10)")
                                    } catch (_: NoCredentialException) {
                                        trace.finish(GoogleSignInTrace.Outcome.NO_CREDENTIAL)
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (_: GetCredentialProviderConfigurationException) {
                                        trace.finish(GoogleSignInTrace.Outcome.PROVIDER_CONFIG)
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (_: GetCredentialUnsupportedException) {
                                        trace.finish(GoogleSignInTrace.Outcome.PROVIDER_UNSUPPORTED)
                                        message = signInMessage(AndroidAuthPolicy.SignInIssue.DEVICE)
                                    } catch (failure: Exception) {
                                        val issue = AndroidAuthPolicy.signInIssue(storeVerificationStarted, failure)
                                        trace.finish(if (parsingCredential) GoogleSignInTrace.Outcome.CREDENTIAL_PARSE_FAILED
                                            else GoogleSignInTrace.Outcome.fromIssue(issue))
                                        message = signInMessage(issue)
                                    } finally { busy = false }
                                }
                        })
                    } else Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
                        TopAppBar(title = { Text(if (showAddresses) l("Saved addresses", "العناوين المحفوظة")
                            else l("My profile", "ملفي الشخصي")) }, navigationIcon = {
                            TextButton(onClick = {
                                if (showAddresses && !intent.getBooleanExtra("showAddresses", false)) showAddresses = false else finish()
                            }) { Text(l("Back", "رجوع")) }
                        })
                    }) { insets ->
                        Column(Modifier.padding(insets).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (showAddresses) {
                                key(account) { SavedAddresses(account, ar) }
                            } else key(account) {
                                var refreshedProfile by remember(account) { mutableStateOf<CustomerProfileSummary?>(null) }
                                var reload by remember(account) { mutableIntStateOf(0) }
                                val profile by produceState<Result<CustomerProfileSummary?>?>(null, account, reload) {
                                    value = null
                                    try {
                                        val current = withContext(Dispatchers.IO) { CustomerProfileSummary.load(account) }
                                        if (AppCustomerSession.state.value === account) value = Result.success(current)
                                    } catch (cancelled: CancellationException) { throw cancelled }
                                    catch (failure: Exception) {
                                        if ((failure as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(account)
                                        else if (AppCustomerSession.state.value === account) value = Result.failure(failure)
                                    }
                                }
                                CustomerProfileHome(ar = ar, email = account.displayEmail,
                                    profile = refreshedProfile?.let { Result.success(it) } ?: profile, busy = busy,
                                    onProfileReload = { refreshedProfile = null; reload++ },
                                    onProfileSave = { old, draft ->
                                        try {
                                            val updated = withContext(Dispatchers.IO) { CustomerProfileSummary.save(account, old, draft) }
                                            if (AppCustomerSession.state.value !== account) throw StoreApiError("invalid_session")
                                            refreshedProfile = updated
                                        } catch (failure: StoreApiError) {
                                            if (failure.code == "invalid_session") AppCustomerSession.invalidate(account)
                                            throw failure
                                        }
                                    },
                                    onOrders = { startActivity(Intent(this@AndroidAccountActivity, AndroidOrdersActivity::class.java)) },
                                    onWishlist = { startActivity(Intent(this@AndroidAccountActivity, AndroidWishlistActivity::class.java)) },
                                    onAddresses = { showAddresses = true },
                                    onSupport = { startActivity(Intent(this@AndroidAccountActivity, AndroidSupportChatActivity::class.java)) },
                                    onLanguage = { StorefrontScreenLinks(this@AndroidAccountActivity, preference).language(ar) },
                                    onTheme = { StorefrontScreenLinks(this@AndroidAccountActivity, preference).theme(dark) },
                                    onSignOut = signOut@{
                                    if (busy) return@signOut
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
                                })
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
    var adding by remember { mutableStateOf(false) }
    var changing by remember { mutableStateOf(false) }
    var addressError by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    if (adding) NativeAddressDialog(account, ar, onDismiss = { adding = false }, onSaved = { adding = false; refresh++ })
    Button(onClick = { adding = true }, enabled = !changing, modifier = Modifier.fillMaxWidth(),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp)) { Text(l("Add new address", "إضافة عنوان جديد")) }
    if (addressError) Text(l("Could not update address. Try again.", "تعذر تحديث العنوان. حاول مجدداً."), color = MaterialTheme.colorScheme.error)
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
                    if (address.isDefault) Text(l("Default address", "العنوان الافتراضي"), color = MaterialTheme.colorScheme.primary)
                    else TextButton(enabled = !changing, onClick = {
                        if (!changing && AppCustomerSession.state.value === account) {
                            changing = true; addressError = false
                            scope.launch {
                                try {
                                    withContext(Dispatchers.IO) { NativeAddressApi.setDefault(account, address.id) }
                                    if (AppCustomerSession.state.value === account) refresh++
                                } catch (e: CancellationException) { throw e }
                                catch (e: Exception) {
                                    if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(account)
                                    else addressError = true
                                } finally { changing = false }
                            }
                        }
                    }) { Text(l("Set as default", "تعيين كافتراضي")) }
                }
            }
        }
    }
}
