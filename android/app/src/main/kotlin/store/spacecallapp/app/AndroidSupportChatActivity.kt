package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.shape.CircleShape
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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

class AndroidSupportChatActivity : ComponentActivity() {
    @OptIn(ExperimentalMaterial3Api::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        fun l(en: String, arabic: String) = if (ar) arabic else en
        val productImages = PublicHomeRepository()
        val inquiryProductId = intent.getStringExtra("inquiryProductId")?.takeIf(NativeCatalog::validCategoryId)
        val inquiryVariantId = intent.getStringExtra("inquiryVariantId")?.takeIf(NativeCatalog::validCategoryId)
        val inquiryTitle = intent.getStringExtra("inquiryTitle").orEmpty().take(240)
        var inquiryConsumed = false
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
                    Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
                        TopAppBar(colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface), title = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
                                    Icon(painterResource(R.drawable.ic_store_chat), null, Modifier.padding(9.dp).size(20.dp),
                                        tint = MaterialTheme.colorScheme.primary)
                                }
                                Column {
                                    Text(l("Space Call Support", "دعم Space Call"), style = MaterialTheme.typography.titleMedium)
                                    Text(l("Customer support", "خدمة الزبائن"), style = MaterialTheme.typography.labelSmall)
                                }
                            }
                        }, navigationIcon = {
                            TextButton(onClick = { finish() }) { Text(l("Back", "رجوع")) }
                        })
                    }) { insets ->
                        val content = Modifier.fillMaxSize().padding(insets).consumeWindowInsets(insets)
                        if (account == null) {
                            Column(content.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
                                horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(l("How can we help?", "كيف يمكننا مساعدتك؟"), style = MaterialTheme.typography.titleLarge)
                                Text(l("Sign in to message Space Call support.", "سجّل الدخول لتراسل دعم Space Call."))
                                Button(onClick = {
                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidAccountActivity::class.java)
                                        .putExtra("returnToSupportChat", true))
                                }) {
                                    Text(l("Sign in", "تسجيل الدخول"))
                                }
                            }
                        } else key(account) {
                            var cursor by remember { mutableStateOf<SupportHistoryCursor?>(null) }
                            var readState by remember(cursor) { mutableStateOf(SupportChatReadState()) }
                            var reading by remember { mutableStateOf(false) }
                            var retryAfter by remember { mutableLongStateOf(0L) }
                            val refresh = remember(cursor) { Channel<Unit>(Channel.CONFLATED) }
                            val scope = rememberCoroutineScope()
                            var attachedProduct by remember { mutableStateOf(inquiryProductId.takeUnless { inquiryConsumed }) }
                            var draft by remember { mutableStateOf("") }
                            var replyingTo by remember { mutableStateOf<SupportChatMessage?>(null) }
                            var attempt by remember { mutableStateOf<SupportTextAttempt?>(null) }
                            var sending by remember { mutableStateOf(false) }
                            var sendError by remember { mutableStateOf("") }
                            var searchOpen by remember { mutableStateOf(false) }
                            var searchTerm by remember { mutableStateOf("") }
                            LaunchedEffect(account, cursor) {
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
                                            val selectedCursor = cursor
                                            val latest = withContext(Dispatchers.IO) {
                                                if (selectedCursor == null) SupportChatHistoryApi.latest(account)
                                                else SupportChatHistoryApi.page(account, selectedCursor)
                                            }
                                            if (AppCustomerSession.state.value !== account || account.accessToken() == null) {
                                                readState = SupportChatReadState()
                                                return@repeatOnLifecycle
                                            }
                                            readState = readState.loaded(latest)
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
                            Column(content.imePadding()) {
                                val ready = readState.history
                                Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).heightIn(min = 46.dp).padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(l("Conversation", "المحادثة"), Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                                    TextButton(onClick = { searchOpen = !searchOpen; searchTerm = "" }) { Text(if (searchOpen) l("Close search", "إغلاق البحث") else l("Search", "بحث")) }
                                    TextButton(enabled = !reading && !readState.rateLimited,
                                        onClick = { if (cursor != null) cursor = null else refresh.trySend(Unit) }) { Text(if (cursor != null) l("Latest", "الأحدث") else l("Refresh", "تحديث")) }
                                }
                                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                if (searchOpen) {
                                    OutlinedTextField(value = searchTerm, onValueChange = { searchTerm = it.take(100) },
                                        modifier = Modifier.fillMaxWidth().padding(8.dp), singleLine = true,
                                        shape = RoundedCornerShape(16.dp),
                                        label = { Text(l("Search this message page", "البحث في صفحة الرسائل")) })
                                    Text(l("Search covers loaded messages only.", "البحث ضمن الرسائل المحمّلة فقط."),
                                        Modifier.padding(horizontal = 10.dp, vertical = 4.dp), style = MaterialTheme.typography.bodySmall)
                                }
                                if (ready != null && readState.failed) {
                                    Text(l("Couldn't refresh. Showing the last loaded messages.", "تعذّر التحديث. نعرض آخر رسائل تمّ تحميلها."))
                                }
                                Column(Modifier.fillMaxWidth().weight(1f).background(lerp(MaterialTheme.colorScheme.background, MaterialTheme.colorScheme.surfaceVariant, .48f)).padding(horizontal = 10.dp)) {
                                when {
                                    ready == null && !readState.failed -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(16.dp))
                                    ready == null -> Text(if (readState.rateLimited)
                                        l("Please wait. We'll retry automatically.", "يرجى الانتظار. سنحاول مجدداً تلقائياً.")
                                    else l("Could not load your conversation. Try refresh.", "تعذّر تحميل محادثتك. جرّب التحديث."))
                                    ready.messages.isEmpty() -> Surface(Modifier.fillMaxWidth().padding(vertical = 12.dp),
                                        shape = RoundedCornerShape(20.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                        color = MaterialTheme.colorScheme.surface) {
                                        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Text(l("Hello! How can we help you?", "مرحباً! كيف يمكننا مساعدتك؟"), fontWeight = FontWeight.SemiBold)
                                            for (suggestion in SupportRecentSearch.suggestions(ar)) {
                                                OutlinedButton(enabled = !sending, onClick = { draft = (draft.takeIf { it.isNotBlank() }?.plus("\n") .orEmpty() + suggestion).take(SupportTextAttempt.MAX_LENGTH) },
                                                    shape = RoundedCornerShape(50)) { Text(suggestion) }
                                            }
                                        }
                                    }
                                    else -> {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                                            if (ready.hasOlder) TextButton(enabled = !reading && !readState.rateLimited, onClick = {
                                                cursor = SupportHistoryCursor("older", ready.messages.first().id)
                                            }) { Text(l("Older messages", "رسائل أقدم")) }
                                            if (ready.hasNewer) TextButton(enabled = !reading && !readState.rateLimited, onClick = {
                                                cursor = SupportHistoryCursor("newer", ready.messages.last().id)
                                            }) { Text(l("Newer messages", "رسائل أحدث")) }
                                        }
                                        val visible = SupportRecentSearch.filter(ready.messages, searchTerm)
                                        if (visible.isEmpty()) Text(l("No matches in recent messages.", "لا توجد نتائج في الرسائل الأخيرة."), Modifier.padding(12.dp))
                                        LazyColumn(Modifier.fillMaxWidth().weight(1f), reverseLayout = true,
                                            contentPadding = PaddingValues(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            items(visible.asReversed(), key = { it.id }) { message ->
                                                Box(Modifier.fillMaxWidth(), contentAlignment = if (message.own) Alignment.CenterEnd else Alignment.CenterStart) {
                                                    Surface(Modifier.fillMaxWidth(.83f).widthIn(max = 576.dp),
                                                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = if (message.own) 16.dp else 4.dp, bottomEnd = if (message.own) 4.dp else 16.dp),
                                                        color = if (message.own) lerp(MaterialTheme.colorScheme.surface, MaterialTheme.colorScheme.primary, .12f) else MaterialTheme.colorScheme.surface,
                                                        border = BorderStroke(1.dp, if (message.own) lerp(MaterialTheme.colorScheme.outline, MaterialTheme.colorScheme.primary, .17f) else MaterialTheme.colorScheme.outline)) {
                                                        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                                            Text(if (message.own) l("You", "أنت") else l("Support", "الدعم"), style = MaterialTheme.typography.labelMedium)
                                                            message.product?.let { product ->
                                                                SupportSnapshotCard(product, ar, productImages) {
                                                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidProductActivity::class.java).putExtra("productHandle", product.handle))
                                                                }
                                                            }
                                                            message.quote?.let { quote ->
                                                                SupportReplyPreview(
                                                                    if (quote.own) l("You", "أنت") else l("Support", "الدعم"),
                                                                    quote.text.ifBlank { l("Attachment or item", "مرفق أو منتج") })
                                                            }
                                                            if (message.text.isNotBlank() || message.product == null) Text(message.text.ifBlank { l("Attachment or item not available here", "المرفق أو العنصر غير متاح هنا") }, style = MaterialTheme.typography.bodyMedium)
                                                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                                                val status = when (message.delivery) {
                                                                    SupportDelivery.SENT -> l("Sent", "حُفظت الرسالة")
                                                                    SupportDelivery.DELIVERED -> l("Delivered", "تم التسليم")
                                                                    SupportDelivery.READ -> l("Read", "تمت القراءة")
                                                                    null -> null
                                                                }
                                                                if (status != null) Text(status, Modifier.weight(1f),
                                                                    style = MaterialTheme.typography.labelSmall,
                                                                    color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                                TextButton(enabled = !sending, onClick = {
                                                                    replyingTo = message
                                                                    sendError = ""
                                                                }) { Text(l("Reply", "ردّ")) }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                }
                                HorizontalDivider()
                                replyingTo?.let { target ->
                                    Row(Modifier.fillMaxWidth().padding(top = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically) {
                                        Box(Modifier.weight(1f)) {
                                            SupportReplyPreview(
                                                if (target.own) l("Replying to you", "ردّ على رسالتك")
                                                else l("Replying to Support", "ردّ على الدعم"),
                                                target.text.ifBlank { l("Attachment or item", "مرفق أو منتج") })
                                        }
                                        TextButton(enabled = !sending, onClick = {
                                            replyingTo = null
                                            sendError = ""
                                        }) { Text(l("Cancel reply", "إلغاء الردّ")) }
                                    }
                                }
                                if (attachedProduct != null) {
                                    Surface(Modifier.fillMaxWidth().padding(horizontal = 8.dp), shape = RoundedCornerShape(12.dp),
                                        color = MaterialTheme.colorScheme.surfaceVariant) {
                                        Row(Modifier.padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                            Column(Modifier.weight(1f)) {
                                                Text(l("Product inquiry", "استفسار عن منتج"), style = MaterialTheme.typography.labelSmall)
                                                Text(inquiryTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                            }
                                            TextButton(enabled = !sending, onClick = { attachedProduct = null; inquiryConsumed = true }) { Text(l("Remove", "إزالة")) }
                                        }
                                    }
                                }
                                if (sendError.isNotEmpty()) {
                                    Text(sendError, Modifier.padding(top = 6.dp), color = MaterialTheme.colorScheme.error,
                                        style = MaterialTheme.typography.bodySmall)
                                }
                                Surface(Modifier.fillMaxWidth().padding(8.dp), shape = RoundedCornerShape(16.dp),
                                    color = lerp(MaterialTheme.colorScheme.surface, MaterialTheme.colorScheme.surfaceVariant, .45f),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
                                Row(Modifier.fillMaxWidth().padding(4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
                                    OutlinedTextField(value = draft, onValueChange = {
                                        if (it.length <= SupportTextAttempt.MAX_LENGTH) draft = it
                                    }, placeholder = { Text(l("Message", "رسالة")) }, maxLines = 4,
                                        modifier = Modifier.weight(1f), enabled = !sending, shape = RoundedCornerShape(16.dp),
                                        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = androidx.compose.ui.graphics.Color.Transparent,
                                            unfocusedBorderColor = androidx.compose.ui.graphics.Color.Transparent, disabledBorderColor = androidx.compose.ui.graphics.Color.Transparent))
                                    Button(shape = RoundedCornerShape(12.dp), enabled = draft.isNotBlank() && !sending, onClick = {
                                        if (sending || AppCustomerSession.state.value !== account || account.accessToken() == null) return@Button
                                        val pending = SupportTextAttempt.prepare(draft, attempt, replyingTo?.id, attachedProduct, inquiryVariantId.takeIf { attachedProduct != null }) ?: return@Button
                                        attempt = pending
                                        sending = true
                                        sendError = ""
                                        scope.launch {
                                            try {
                                                withContext(Dispatchers.IO) { SupportChatSendApi.send(account, pending) }
                                                if (AppCustomerSession.state.value === account) {
                                                    draft = ""
                                                    replyingTo = null
                                                    attempt = null
                                                    attachedProduct = null
                                                    inquiryConsumed = true
                                                    if (cursor != null) cursor = null
                                                    refresh.trySend(Unit)
                                                }
                                            } catch (e: CancellationException) { throw e }
                                            catch (e: Exception) {
                                                if (AppCustomerSession.state.value === account) {
                                                    val code = (e as? StoreApiError)?.code
                                                    if (code == "invalid_session") AppCustomerSession.invalidate(account)
                                                    else sendError = if (code == "rate_limited")
                                                        l("Please wait before sending again.", "انتظر شوي قبل ما تعيد الإرسال.")
                                                    else l("Couldn't confirm delivery. Tap Send to retry.", "ما تأكّد وصول الرسالة. إضغط إرسال لتعيد المحاولة.")
                                                }
                                            } finally { sending = false }
                                        }
                                    }) { Text(if (sending) l("Sending…", "عم نرسل…") else l("Send", "إرسال")) }
                                }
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
private fun SupportReplyPreview(label: String, text: String) {
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp),
        color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall)
            Text(text, style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}
