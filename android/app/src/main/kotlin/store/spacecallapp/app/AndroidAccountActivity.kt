package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.lifecycle.compose.collectAsStateWithLifecycle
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
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val openAddresses = intent.getBooleanExtra("showAddresses", false)
        val api = AndroidCustomerAuth()
        val credentials = CredentialManager.create(this)
        fun l(en: String, arabic: String) = if (ar) arabic else en
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            val session by AppCustomerSession.state.collectAsStateWithLifecycle()
            val account = session?.takeIf { it.accessToken() != null }
            var addresses by rememberSaveable { mutableStateOf(openAddresses) }
            var showProfile by rememberSaveable { mutableStateOf(false) }
            var confirmSignOut by rememberSaveable { mutableStateOf(intent.getBooleanExtra("confirmSignOut", false)) }
            var signingOut by remember { mutableStateOf(false) }
            var message by remember { mutableStateOf("") }
            val scope = rememberCoroutineScope()
            LaunchedEffect(session) {
                val current = session ?: return@LaunchedEffect
                delay(current.remaining())
                AppCustomerSession.expire(current)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    if (account == null) {
                        CustomerSignInSheet(this, ar, api, credentials, finish = ::finish) {
                            AppCustomerSession.accept(it)
                            if (!openAddresses) finish()
                        }
                    } else {
                        Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
                            TopAppBar(title = { Text(when {
                                addresses -> l("Saved addresses", "العناوين المحفوظة")
                                showProfile -> l("Profile", "الملف الشخصي")
                                else -> l("Your account", "حسابك")
                            }) }, navigationIcon = {
                                IconButton(onClick = {
                                    when {
                                        showProfile -> showProfile = false
                                        addresses && !openAddresses -> addresses = false
                                        else -> finish()
                                    }
                                }) {
                                    Icon(painterResource(R.drawable.ic_store_close), l("Back", "رجوع"))
                                }
                            })
                        }) { insets ->
                            Column(Modifier.fillMaxSize().padding(insets).verticalScroll(rememberScrollState()).padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                if (addresses) {
                                    key(account.customerId) { SavedAddresses(account, ar) }
                                } else if (showProfile) {
                                    key(account.customerId) { CustomerProfileEditor(account, ar) }
                                } else {
                                    OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text(account.displayIdentity.ifBlank { l("Your account", "حسابك") },
                                                style = MaterialTheme.typography.titleLarge)
                                            Text(l("Signed in", "تم تسجيل الدخول"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                    Button(onClick = { showProfile = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                        shape = RoundedCornerShape(16.dp)) {
                                        Text(l("Edit profile", "تعديل الملف الشخصي"))
                                    }
                                    OutlinedButton(onClick = { addresses = true }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                        shape = RoundedCornerShape(16.dp)) {
                                        Text(l("Delivery addresses", "عناوين التوصيل"))
                                    }
                                    OutlinedButton(onClick = {
                                        startActivity(Intent(this@AndroidAccountActivity, AndroidOrdersActivity::class.java))
                                    }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = RoundedCornerShape(16.dp)) {
                                        Text(l("My orders", "طلباتي"))
                                    }
                                    OutlinedButton(enabled = !signingOut, onClick = { confirmSignOut = true },
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = RoundedCornerShape(16.dp)) {
                                        Text(l("Sign out", "تسجيل الخروج"))
                                    }
                                    if (signingOut) LinearProgressIndicator(Modifier.fillMaxWidth())
                                }
                            }
                        }
                        if (confirmSignOut) AlertDialog(onDismissRequest = { if (!signingOut) confirmSignOut = false },
                            title = { Text(l("Sign out", "تسجيل الخروج")) },
                            confirmButton = {
                                TextButton(enabled = !signingOut, onClick = {
                                    signingOut = true
                                    confirmSignOut = false
                                    scope.launch {
                                        try {
                                            val confirmed = withContext(Dispatchers.IO) { api.signOut(account) }
                                            try { credentials.clearCredentialState(ClearCredentialStateRequest()) }
                                            catch (e: CancellationException) { throw e }
                                            catch (_: Exception) { }
                                            if (!confirmed) message = l("Server sign-out could not be confirmed.", "تعذّر تأكيد تسجيل الخروج على الخادم.")
                                        } finally {
                                            AppCustomerSession.invalidate(account)
                                            signingOut = false
                                        }
                                    }
                                }) { Text(l("Sign out", "تسجيل الخروج")) }
                            },
                            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(l("Cancel", "إلغاء")) } })
                    }
                    if (message.isNotBlank()) {
                        Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = androidx.compose.ui.Alignment.TopCenter) {
                            Snackbar(Modifier.padding(12.dp)) { Text(message) }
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
