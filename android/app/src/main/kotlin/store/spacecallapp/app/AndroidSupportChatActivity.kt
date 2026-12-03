package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.UUID

class AndroidSupportChatActivity : ComponentActivity() {
    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val productHandle = intent.getStringExtra("supportProductHandle")?.takeIf(CartRules::validHandle)
        val requestedVariant = intent.getStringExtra("supportVariantId")?.takeIf(CartRules::validId)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        fun l(en: String, arabic: String) = if (ar) arabic else en
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            val session by AppCustomerSession.state.collectAsStateWithLifecycle()
            val account = session?.takeIf { it.accessToken() != null }
            LaunchedEffect(session) {
                val current = session ?: return@LaunchedEffect
                delay(current.remaining())
                AppCustomerSession.expire(current)
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    val colors = MaterialTheme.colorScheme
                    Scaffold(containerColor = colors.background, topBar = {
                        Column(Modifier.statusBarsPadding().background(colors.surface)) {
                            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                IconButton(onClick = ::finish, modifier = Modifier.size(44.dp)) {
                                    Icon(painterResource(R.drawable.ic_store_back), l("Back", "رجوع"),
                                        Modifier.size(20.dp).graphicsLayer { scaleX = if (ar) -1f else 1f })
                                }
                                SupportIcon(36)
                                Column {
                                    Text(l("Space Call Support", "دعم Space Call"), fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                                    Text(l("Customer care team", "فريق خدمة العملاء"), fontSize = 11.sp, color = colors.onSurfaceVariant)
                                }
                            }
                            HorizontalDivider()
                        }
                    }) { insets ->
                        val content = Modifier.fillMaxSize().padding(insets).imePadding()
                        if (account == null) {
                            Column(content.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                                horizontalAlignment = Alignment.CenterHorizontally) {
                                SupportIcon(64)
                                Text(l("How can we help?", "كيف يمكننا مساعدتك؟"), style = MaterialTheme.typography.titleLarge)
                                Text(l("Sign in to view your support conversation.", "سجّل الدخول لعرض محادثة الدعم الخاصة بك."),
                                    color = colors.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 310.dp))
                                Button(onClick = {
                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidAccountActivity::class.java)
                                        .putExtra("returnToSupportChat", true))
                                }, shape = RoundedCornerShape(12.dp), modifier = Modifier.heightIn(min = 44.dp)) {
                                    Text(l("Sign in", "تسجيل الدخول"))
                                }
                            }
                        } else key(account) {
                            var readState by remember { mutableStateOf(SupportChatReadState()) }
                            var reading by remember { mutableStateOf(false) }
                            var retryAfter by remember { mutableLongStateOf(0L) }
                            val scope = rememberCoroutineScope()
                            val messagesScroll = rememberLazyListState()
                            var draft by remember { mutableStateOf("") }
                            var attachment by remember { mutableStateOf<SupportChatProduct?>(null) }
                            var sending by remember { mutableStateOf(false) }
                            var sendError by remember { mutableStateOf("") }
                            var requestId by remember { mutableStateOf<String?>(null) }
                            LaunchedEffect(productHandle) {
                                if (productHandle != null) try {
                                    val detail = withContext(Dispatchers.IO) { AndroidProductDetail.load(NativeCatalog(), productHandle) }
                                    if (detail != null) {
                                        val variant = detail.variants.firstOrNull { it.id == requestedVariant }
                                            ?: VariantPicker.primary(detail.variants)
                                        attachment = SupportChatProduct(detail.id, variant?.id, detail.product.displayTitle(ar))
                                    }
                                } catch (cancelled: CancellationException) { throw cancelled }
                                catch (_: Exception) { sendError = l("Could not attach this product.", "تعذّر إرفاق المنتج.") }
                            }
                            val refresh = remember { Channel<Unit>(Channel.CONFLATED) }
                            LaunchedEffect(account) {
                                lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                                    delay((retryAfter - SystemClock.elapsedRealtime()).coerceAtLeast(0))
                                    refresh.tryReceive()
                                    while (isActive) {
                                        if (AppCustomerSession.state.value !== account || account.accessToken() == null) {
                                            readState = SupportChatReadState()
                                            return@repeatOnLifecycle
                                        }
                                        reading = true
                                        try {
                                            val latest = withContext(Dispatchers.IO) { SupportChatHistoryApi.latest(account) }
                                            if (AppCustomerSession.state.value !== account || account.accessToken() == null) {
                                                readState = SupportChatReadState()
                                                return@repeatOnLifecycle
                                            }
                                            readState = readState.loaded(latest)
                                            if (requestId?.let { id -> latest.messages.any { it.requestId == id } } == true) {
                                                requestId = null
                                                draft = ""
                                                attachment = null
                                                sendError = ""
                                            }
                                        } catch (e: CancellationException) { throw e }
                                        catch (e: Exception) {
                                            val code = (e as? StoreApiError)?.code
                                            readState = readState.failed(code)
                                            if (code == "invalid_session") AppCustomerSession.invalidate(account)
                                        } finally { reading = false }
                                        val waitMs = readState.nextDelayMs ?: return@repeatOnLifecycle
                                        if (readState.rateLimited) {
                                            retryAfter = SystemClock.elapsedRealtime() + waitMs
                                            delay(waitMs)
                                        } else {
                                            withTimeoutOrNull(waitMs) { refresh.receive() }
                                        }
                                    }
                                }
                            }
                            fun send() {
                                if (sending || draft.isBlank() || readState.history == null ||
                                    readState.rateLimited || account.accessToken() == null) return
                                val text = draft
                                val product = attachment
                                val id = requestId ?: UUID.randomUUID().toString()
                                requestId = id
                                sending = true
                                sendError = ""
                                scope.launch {
                                    try {
                                        withContext(Dispatchers.IO) { SupportChatHistoryApi.send(account, id, text, product) }
                                        if (AppCustomerSession.state.value === account && requestId == id) {
                                            draft = ""
                                            attachment = null
                                            requestId = null
                                        }
                                        refresh.trySend(Unit)
                                        messagesScroll.scrollToItem(0)
                                    } catch (cancelled: CancellationException) { throw cancelled }
                                    catch (error: Exception) {
                                        if ((error as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(account)
                                        sendError = l("Could not confirm delivery. Tap send to retry.", "تعذّر تأكيد وصول الرسالة. اضغط إرسال لإعادة المحاولة.")
                                        refresh.trySend(Unit)
                                    } finally { sending = false }
                                }
                            }
                            Column(content) {
                                val ready = readState.history
                                Row(Modifier.fillMaxWidth().heightIn(min = 42.dp).padding(horizontal = 12.dp),
                                    verticalAlignment = Alignment.CenterVertically) {
                                    Icon(painterResource(R.drawable.ic_store_lock), l("Encrypted at rest", "تشفير عند التخزين"),
                                        Modifier.size(15.dp), tint = colors.onSurfaceVariant)
                                    Spacer(Modifier.weight(1f))
                                    Text(if (readState.failed) l("Reconnecting…", "إعادة الاتصال…")
                                        else if (ready == null) l("Connecting…", "جارٍ الاتصال…")
                                        else l("Synced", "متزامن"),
                                        fontSize = 11.sp, color = colors.onSurfaceVariant)
                                    TextButton(enabled = !reading && !readState.rateLimited,
                                        onClick = { refresh.trySend(Unit) }) { Text(l("Refresh", "تحديث")) }
                                }
                                HorizontalDivider()
                                LazyColumn(Modifier.fillMaxWidth().weight(1f), state = messagesScroll, reverseLayout = true,
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                                    verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                    items(ready?.messages.orEmpty().asReversed(), key = { it.id }) { message ->
                                        Box(Modifier.fillMaxWidth(), contentAlignment = if (message.own) Alignment.CenterEnd else Alignment.CenterStart) {
                                            Surface(Modifier.fillMaxWidth(.82f).widthIn(max = 344.dp),
                                                shape = RoundedCornerShape(16.dp), color = if (message.own) colors.primaryContainer else colors.surfaceVariant) {
                                                Text(message.text.ifBlank { l("Attachment", "مرفق") }, Modifier.padding(11.dp),
                                                    fontSize = 14.sp, lineHeight = 20.sp)
                                            }
                                        }
                                    }
                                    if (ready == null || ready.messages.isEmpty() || readState.failed || ready.hasOlder) item("status") {
                                        Text(when {
                                            ready == null && readState.failed -> l("Could not load your conversation.", "تعذّر تحميل المحادثة.")
                                            readState.failed -> l("Showing the last loaded messages.", "نعرض آخر رسائل تمّ تحميلها.")
                                            ready == null -> l("Loading conversation…", "جارٍ تحميل المحادثة…")
                                            ready.messages.isEmpty() -> l("Hello! How can we help you?", "مرحباً! كيف يمكننا مساعدتك؟")
                                            else -> l("Showing recent messages.", "نعرض الرسائل الأخيرة.")
                                        }, Modifier.fillMaxWidth().padding(12.dp), textAlign = TextAlign.Center,
                                            color = colors.onSurfaceVariant, fontSize = 12.sp)
                                    }
                                }
                                HorizontalDivider()
                                Column(Modifier.fillMaxWidth().background(colors.surface).padding(horizontal = 10.dp, vertical = 8.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    attachment?.let { product ->
                                        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                                            .background(colors.surfaceVariant).padding(start = 10.dp),
                                            verticalAlignment = Alignment.CenterVertically) {
                                            Column(Modifier.weight(1f)) {
                                                Text(l("Attached product", "المنتج المرفق"), color = colors.primary, fontSize = 11.sp)
                                                Text(product.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 13.sp)
                                            }
                                            IconButton(enabled = !sending, onClick = { attachment = null; requestId = null }) {
                                                Icon(painterResource(R.drawable.ic_store_close), l("Remove product", "إزالة المنتج"), Modifier.size(16.dp))
                                            }
                                        }
                                    }
                                    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        OutlinedTextField(draft, { value -> draft = value.take(2000); requestId = null; sendError = "" },
                                            Modifier.weight(1f), enabled = !sending, maxLines = 4,
                                            placeholder = { Text(l("Message…", "اكتب رسالة…")) }, shape = RoundedCornerShape(16.dp))
                                        FilledIconButton(onClick = ::send, modifier = Modifier.size(44.dp),
                                            enabled = !sending && !readState.rateLimited && ready != null && draft.isNotBlank(),
                                            shape = RoundedCornerShape(12.dp)) {
                                            if (sending) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                            else Icon(painterResource(R.drawable.ic_store_send), l("Send", "إرسال"),
                                                Modifier.size(18.dp).graphicsLayer { scaleX = if (ar) -1f else 1f })
                                        }
                                    }
                                    if (sendError.isNotBlank()) Text(sendError, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                                        color = colors.error, fontSize = 12.sp)
                                    Text(l("Never send passwords or card details.", "لا ترسل كلمات المرور أو بيانات البطاقات."),
                                        Modifier.fillMaxWidth(), textAlign = TextAlign.Center, color = colors.onSurfaceVariant, fontSize = 10.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SupportIcon(size: Int) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(size.dp).background(colors.primary.copy(alpha = .10f), RoundedCornerShape((size / 3).dp)),
        contentAlignment = Alignment.Center) {
        Icon(painterResource(R.drawable.ic_store_headphones), null, Modifier.size((size / 2).dp), tint = colors.primary)
    }
}
