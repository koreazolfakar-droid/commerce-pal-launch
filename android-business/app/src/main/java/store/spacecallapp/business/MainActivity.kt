package store.spacecallapp.business

import android.os.Bundle
import android.content.Intent
import android.content.ActivityNotFoundException
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.activity.enableEdgeToEdge
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    private var pairing by mutableStateOf<Pairing?>(null)
    private var session by mutableStateOf<StaffSession?>(null)
    private var signingIn by mutableStateOf(false)
    private var authError by mutableStateOf(false)
    private var backendUnavailable by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent {
            val scope = rememberCoroutineScope()
            BusinessApp(session, pairing?.state?.take(8), signingIn, authError, backendUnavailable, {
                if (!signingIn) {
                    signingIn = true
                    authError = false
                    backendUnavailable = false
                    scope.launch {
                        try {
                            if (!BusinessAvailability.ready()) {
                                pairing = null
                                backendUnavailable = true
                            } else {
                                val existing = pairing
                                if (existing != null && existing.valid()) {
                                    CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this@MainActivity, existing.url)
                                } else {
                                    pairing = withContext(Dispatchers.Default) { Pairing.create() }
                                }
                            }
                        } catch (e: CancellationException) { throw e }
                        catch (_: Exception) { pairing = null; authError = true }
                        finally { signingIn = false }
                    }
                }
            }, {
                session = null; pairing = null; authError = false; backendUnavailable = false
            })
        }
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        val uri = intent.data ?: return
        val pending = pairing ?: return
        if (uri.scheme != "spacecallbusiness" || uri.host != "auth" || uri.getQueryParameter("state") != pending.state) return
        pairing = null
        try { session = pending.accept(uri); authError = false }
        catch (_: Exception) { session = null; authError = true }
        // Never retain callback ciphertext in the activity intent.
        setIntent(Intent(this, MainActivity::class.java))
    }
}

private fun displayTime(value: String): String = try {
    java.time.Instant.parse(value).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
} catch (_: Exception) { "" }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BusinessApp(session: StaffSession?, code: String?, signingIn: Boolean, authError: Boolean, backendUnavailable: Boolean, signIn: () -> Unit, signOut: () -> Unit) {
    var arabic by remember { mutableStateOf(false) }
    var darkOverride by remember { mutableStateOf<Boolean?>(null) }
    val dark = darkOverride ?: isSystemInDarkTheme()
    fun t(en: String, ar: String) = if (arabic) ar else en
    CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
        MaterialTheme(colorScheme = if (dark) darkColorScheme(primary = Color(0xFFADC6FF))
            else lightColorScheme(primary = Color(0xFF2458CF), surface = Color(0xFFFDFEFF))) {
            if (session == null) {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(26.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                        Surface(shape = RoundedCornerShape(26.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                            Box(Modifier.size(82.dp), contentAlignment = Alignment.Center) { Text("SC", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold) }
                        }
                        Spacer(Modifier.height(24.dp))
                        Text("Space Call Business", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                        Text(t("Customer support", "خدمة الزبائن"), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(24.dp))
                        if (code != null) Text(t("Confirm this code in the browser: ", "طابق هذا الرمز في المتصفح: ") + code)
                        if (backendUnavailable) Text(t("Live chat sign-in is not enabled on the server yet. No dashboard will be opened.", "ربط المحادثات غير مفعّل على الخادم بعد. لن تُفتح لوحة الإدارة."), color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(bottom = 12.dp))
                        if (authError) Text(t("Connection failed. Start a new request.", "تعذّر الاتصال. ابدأ طلباً جديداً."), color = MaterialTheme.colorScheme.error)
                        Button(onClick = signIn, enabled = !signingIn, modifier = Modifier.fillMaxWidth().heightIn(min = 54.dp)) {
                            Text(if (signingIn) t("Preparing…", "جارٍ التحضير…") else if (code != null) t("Continue secure verification", "متابعة التحقق الآمن") else t("Secure staff sign-in", "تسجيل دخول الموظف"))
                        }
                        if (code != null) TextButton(onClick = signOut) { Text(t("Cancel / new code", "إلغاء / رمز جديد")) }
                        Text(t("Browser for verification only. Chats open here.", "المتصفح للتحقق فقط. المحادثات داخل التطبيق."), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 12.dp))
                        TextButton(onClick = { arabic = !arabic }) { Text(if (arabic) "English" else "العربية") }
                    }
                }
            } else key(session) {
                LiveInbox(session, arabic, dark, { arabic = !arabic }, { darkOverride = !dark }, signOut)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LiveInbox(session: StaffSession, arabic: Boolean, dark: Boolean, toggleLanguage: () -> Unit, toggleTheme: () -> Unit, signOut: () -> Unit) {
    val api = remember(session) { SupportApi(session) }
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var rows by remember { mutableStateOf<List<Conversation>>(emptyList()) }
    var selected by remember { mutableStateOf<Conversation?>(null) }
    var messages by remember { mutableStateOf<List<Message>>(emptyList()) }
    var query by remember { mutableStateOf("") }
    var needsReply by remember { mutableStateOf(false) }
    var inboxPage by remember { mutableIntStateOf(0) }
    var threadPage by remember { mutableIntStateOf(0) }
    var hasMore by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(false) }
    var revision by remember { mutableIntStateOf(0) }
    fun t(en: String, ar: String) = if (arabic) ar else en
    val customer = selected
    BackHandler(enabled = customer != null) { selected = null; messages = emptyList(); threadPage = 0; error = false }
    LaunchedEffect(session, lifecycle, selected?.id, inboxPage, threadPage, revision) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                try {
                    if (!session.valid()) throw AccessDenied()
                    if (customer == null) {
                        val result = api.inbox(inboxPage)
                        rows = result.first; hasMore = result.second
                    } else messages = api.thread(customer.id, threadPage)
                    loaded = true; error = false
                } catch (e: CancellationException) { throw e }
                catch (_: AccessDenied) { signOut(); return@repeatOnLifecycle }
                catch (_: Exception) { error = true }
                delay(if (error) 10000 else if (customer == null) 3000 else 2000)
            }
        }
    }
    Scaffold(topBar = {
        TopAppBar(
            title = { Column {
                Text(customer?.name ?: "Space Call", maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
                Text(if (customer == null) t("Business · Chats", "الأعمال · المحادثات") else if (error) t("Reconnecting…", "إعادة الاتصال…") else t("Customer support", "خدمة الزبائن"), style = MaterialTheme.typography.labelSmall)
            } },
            navigationIcon = { if (customer != null) TextButton(onClick = { selected = null; messages = emptyList(); threadPage = 0; error = false }) { Text("‹") } },
            actions = {
                if (customer == null) {
                    TextButton(onClick = toggleLanguage) { Text(if (arabic) "EN" else "ع") }
                    TextButton(onClick = toggleTheme) { Text(if (dark) "☀" else "☾") }
                    TextButton(onClick = signOut) { Text(t("Exit", "خروج")) }
                }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface)
        )
    }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
            if (error) Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.errorContainer).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(t("Connection failed", "تعذّر الاتصال"), Modifier.weight(1f), style = MaterialTheme.typography.labelMedium)
                TextButton(onClick = { revision++ }) { Text(t("Retry", "إعادة")) }
            }
            if (customer == null) {
                OutlinedTextField(query, { query = it }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    label = { Text(t("Search chats", "البحث في المحادثات")) }, singleLine = true, shape = RoundedCornerShape(28.dp))
                Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(!needsReply, { needsReply = false }, { Text(t("All", "الكل")) })
                    FilterChip(needsReply, { needsReply = true }, { Text(t("Needs reply", "بانتظار الرد") + " · " + rows.count { it.needsReply }) })
                }
                val filtered = filterInbox(rows, query, needsReply)
                if (!loaded && !error) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (loaded && filtered.isEmpty()) Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) { Text(t("No chats here", "لا توجد محادثات"), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                else LazyColumn(modifier = Modifier.weight(1f)) {
                    items(filtered, key = { it.id }) { item ->
                        Row(Modifier.fillMaxWidth().clickable { selected = item; messages = emptyList(); threadPage = 0; error = false }.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(Modifier.size(53.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape), contentAlignment = Alignment.Center) { Text(item.name.take(2).uppercase(), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onPrimaryContainer) }
                            Column(Modifier.weight(1f)) {
                                Text(item.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(item.preview, maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(displayTime(item.time), style = MaterialTheme.typography.labelSmall)
                                if (item.needsReply) Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) { Text(t("Reply", "رد"), Modifier.padding(horizontal = 8.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall) }
                            }
                        }
                        HorizontalDivider(Modifier.padding(start = 80.dp), color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f))
                    }
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    TextButton(enabled = inboxPage > 0, onClick = { inboxPage--; rows = emptyList(); loaded = false }) { Text(t("Previous", "السابق")) }
                    Text((inboxPage + 1).toString(), style = MaterialTheme.typography.labelSmall)
                    TextButton(enabled = hasMore, onClick = { inboxPage++; rows = emptyList(); loaded = false }) { Text(t("Next", "التالي")) }
                }
            } else key(customer.id) {
                var draft by remember { mutableStateOf("") }
                var showProfile by remember { mutableStateOf(false) }
                var sending by remember { mutableStateOf(false) }
                var sendError by remember { mutableStateOf(false) }
                var quick by remember { mutableStateOf(false) }
                val listState = rememberLazyListState()
                LaunchedEffect(messages.lastOrNull()?.id, threadPage) {
                    if (messages.isNotEmpty() && threadPage == 0) listState.scrollToItem(messages.lastIndex)
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { showProfile = !showProfile }) { Text(t("Customer info", "معلومات الزبون")) }
                    Spacer(Modifier.weight(1f))
                    TextButton(enabled = messages.size >= 50, onClick = { threadPage++; messages = emptyList() }) { Text(t("Older", "أقدم")) }
                    if (threadPage > 0) TextButton(onClick = { threadPage = 0; messages = emptyList() }) { Text(t("Latest", "الأحدث")) }
                }
                if (showProfile) Surface(color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp)) {
                        Text(customer.phone.ifBlank { "—" } + if (customer.phone.isNotBlank() && !customer.phoneVerified) t(" (unverified)", " (غير موثّق)") else "")
                        Text(customer.email.ifBlank { "—" })
                        Text(t("Orders: ", "الطلبات: ") + customer.orderCount)
                    }
                }
                LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.38f)),
                    verticalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp)) {
                    items(messages, key = { it.id }) { m ->
                        Box(Modifier.fillMaxWidth(), contentAlignment = if (m.staff) Alignment.CenterEnd else Alignment.CenterStart) {
                            Surface(color = if (m.staff) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                                shape = if (m.staff) RoundedCornerShape(16.dp, 16.dp, 4.dp, 16.dp) else RoundedCornerShape(16.dp, 16.dp, 16.dp, 4.dp), modifier = Modifier.widthIn(max = 290.dp)) {
                                Column(Modifier.padding(11.dp)) {
                                    m.product?.let { product -> Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant) { Column(Modifier.padding(9.dp)) { Text(product.title, fontWeight = FontWeight.Bold); Text(product.variant + " · " + product.price, style = MaterialTheme.typography.labelSmall) } } }
                                    Text(m.text)
                                    Text(displayTime(m.time), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.align(Alignment.End))
                                }
                            }
                        }
                    }
                }
                if (sendError) Text(t("Send not confirmed. Check the thread before retrying.", "لم يتأكد الإرسال. تحقق من المحادثة قبل إعادة الإرسال."), color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(8.dp), style = MaterialTheme.typography.labelSmall)
                if (quick) Column(Modifier.padding(horizontal = 12.dp)) {
                    listOf(t("Welcome to Space Call!", "أهلاً بك في Space Call!"), t("Could you send the order number?", "هل يمكنك إرسال رقم الطلب؟")).forEach { reply ->
                        TextButton(onClick = { draft = reply; quick = false }) { Text(reply) }
                    }
                }
                Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    TextButton(onClick = { quick = !quick }, contentPadding = PaddingValues(4.dp)) { Text("+") }
                    OutlinedTextField(draft, { if (it.length <= 4000) draft = it }, modifier = Modifier.weight(1f),
                        placeholder = { Text(t("Message", "رسالة")) }, maxLines = 4, shape = RoundedCornerShape(26.dp))
                    Button(enabled = !sending && validReply(draft), contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp), onClick = {
                        if (!sending) {
                            sending = true; sendError = false
                            val body = draft
                            scope.launch {
                                try { api.send(customer.id, body); draft = ""; threadPage = 0; revision++ }
                                catch (e: CancellationException) { throw e }
                                catch (_: AccessDenied) { signOut() }
                                catch (_: Exception) { sendError = true; revision++ }
                                finally { sending = false }
                            }
                        }
                    }) { Text(if (sending) "…" else t("Send", "إرسال")) }
                }
            }
        }
    }
}
