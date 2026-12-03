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
        setContent {
            val dark = preference.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            val scope = rememberCoroutineScope()
            val session by AppCustomerSession.state.collectAsStateWithLifecycle()
            val account = session?.takeIf { it.accessToken() != null }
            var showAddresses by rememberSaveable { mutableStateOf(intent.getBooleanExtra("showAddresses", false)) }
            var busy by remember { mutableStateOf(false) }
            var message by remember { mutableStateOf("") }
            LaunchedEffect(session) {
                val current = session ?: return@LaunchedEffect
                delay(current.remaining())
                AppCustomerSession.expire(current)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
                        TopAppBar(title = { Text(if (showAddresses && account != null) l("Saved addresses", "العناوين المحفوظة")
                            else l("Your account", "حسابك")) }, navigationIcon = {
                            TextButton(onClick = {
                                if (showAddresses && !intent.getBooleanExtra("showAddresses", false)) showAddresses = false else finish()
                            }) { Text(l("Back", "رجوع")) }
                        })
                    }) { insets ->
                        Column(Modifier.padding(insets).fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (account == null) {
                                Text(l("Sign in to Space Call", "سجّل دخولك إلى Space Call"),
                                    style = MaterialTheme.typography.headlineSmall)
                                OutlinedButton(enabled = enabled && !busy, modifier = Modifier.fillMaxWidth(), onClick = {
                                    if (busy || !enabled) return@OutlinedButton
                                    busy = true
                                    message = ""
                                    scope.launch {
                                        try {
                                            val nonce = AndroidAuthPolicy.newNonce()
                                            val option = GetSignInWithGoogleOption.Builder(localId)
                                                .setNonce(AndroidAuthPolicy.hashNonce(nonce)).build()
                                            val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
                                            val returned = credentials.getCredential(context = this@AndroidAccountActivity, request = request).credential
                                            if (returned !is CustomCredential || returned.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                                                message = l("Google sign-in was not confirmed.", "ما تأكّد تسجيل الدخول عبر Google.")
                                            } else {
                                                val verified = withContext(Dispatchers.IO) {
                                                    val idToken = GoogleIdTokenCredential.createFrom(returned.data).idToken
                                                    api.signIn(idToken, nonce)
                                                }
                                                AppCustomerSession.accept(verified)
                                            }
                                        } catch (e: CancellationException) { throw e }
                                        catch (_: GetCredentialCancellationException) {
                                            message = l("Sign-in cancelled.", "تم إلغاء تسجيل الدخول.")
                                        } catch (_: NoCredentialException) {
                                            message = l("No Google account is available on this device.", "لا يوجد حساب Google متاح على هذا الجهاز.")
                                        } catch (_: Exception) {
                                            message = l("Sign-in could not be completed. Try again.", "ما قدرنا نسجّل الدخول. جرّب من جديد.")
                                        } finally { busy = false }
                                    }
                                }) { Text(l("Continue with Google", "المتابعة عبر Google")) }
                                if (!enabled) Text(l("Google sign-in has not been configured for this build.",
                                    "تسجيل الدخول عبر Google مش مهيّأ لهالنسخة."))
                            } else if (showAddresses) {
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
