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
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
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
                                Text(l("Space Call Support", "دعم Space Call"), style = MaterialTheme.typography.titleMedium)
                            }
                        }, navigationIcon = {
                            IconButton(onClick = { finish() }) {
                                Icon(painterResource(R.drawable.ic_store_arrow), l("Back", "رجوع"),
                                    Modifier.size(22.dp).rotate(180f))
                            }
                        })
                    }) { insets ->
                        val content = Modifier.fillMaxSize().padding(insets).consumeWindowInsets(insets)
                        if (account == null) {
                            Column(content.padding(StorefrontLayout.sectionGap),
                                verticalArrangement = Arrangement.spacedBy(StorefrontLayout.gutter, Alignment.CenterVertically),
                                horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(l("How can we help?", "كيف يمكننا مساعدتك؟"), style = MaterialTheme.typography.titleLarge)
                                Text(l("Sign in to message Space Call support.", "سجّل الدخول لتراسل دعم Space Call."),
                                    style = MaterialTheme.typography.bodyLarge, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
                                StorefrontPrimaryAction(l("Sign in", "تسجيل الدخول"), onClick = {
                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidAccountActivity::class.java)
                                        .putExtra("returnToSupportChat", true))
                                })
                            }
                        } else key(account) {
                            var cursor by remember { mutableStateOf<SupportHistoryCursor?>(null) }
                            var readState by remember(cursor) { mutableStateOf(SupportChatReadState()) }
                            var reading by remember { mutableStateOf(false) }
                            var retryAfter by remember { mutableLongStateOf(0L) }
                            val refresh = remember(cursor) { Channel<Unit>(Channel.CONFLATED) }
                            val refreshMessages = {
                                if (cursor != null) cursor = null else refresh.trySend(Unit)
                                Unit
                            }
                            val scope = rememberCoroutineScope()
                            var attachedProduct by remember { mutableStateOf(inquiryProductId.takeUnless { inquiryConsumed }) }
                            var draft by remember { mutableStateOf("") }
                            var replyingTo by remember { mutableStateOf<SupportChatMessage?>(null) }
                            var attempt by remember { mutableStateOf<SupportTextAttempt?>(null) }
                            var sending by remember { mutableStateOf(false) }
                            var sendError by remember { mutableStateOf("") }
                            var searchOpen by remember { mutableStateOf(false) }
                            var searchTerm by remember { mutableStateOf("") }
                            var conversation by remember { mutableStateOf<SupportConversationStatus?>(null) }
                            var lifecycleBusy by remember { mutableStateOf(false) }
                            var lifecycleFailed by remember { mutableStateOf(false) }
                            var lifecycleRevision by remember { mutableIntStateOf(0) }
                            var lifecycleError by remember { mutableStateOf("") }
                            var confirmClose by remember { mutableStateOf(false) }
                            var rating by remember { mutableIntStateOf(0) }
                            var additionProduct by remember { mutableStateOf<SupportProductSnapshot?>(null) }
                            var additions by remember { mutableStateOf<List<SupportAdditionStatus>>(emptyList()) }
                            // An empty list is not evidence that a product message has no linked request.
                            var additionsReady by remember { mutableStateOf(false) }
                            var additionsRevision by remember { mutableIntStateOf(0) }
                            LaunchedEffect(account, additionsRevision) {
                                lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                                    additionsReady = false
                                    while (isActive) {
                                        try {
                                            val result = withContext(Dispatchers.IO) { SupportAdditionApi.list(account) }
                                            if (AppCustomerSession.state.value !== account) return@repeatOnLifecycle
                                            additions = result; additionsReady = true
                                        } catch (e: CancellationException) { throw e }
                                        catch (e: Exception) {
                                            additionsReady = false
                                            if ((e as? StoreApiError)?.code == "invalid_session") { AppCustomerSession.invalidate(account); return@repeatOnLifecycle }
                                        }
                                        delay(if (additionsReady) 5_000L else 15_000L)
                                    }
                                }
                            }
                            val canSend = conversation?.canSend == true && !lifecycleFailed && !lifecycleBusy
                            LaunchedEffect(account, lifecycleRevision) {
                                lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                                    // Reverify after returning to the foreground; do not send while status is unknown.
                                    lifecycleFailed = true
                                    while (isActive) {
                                        if (!lifecycleBusy) {
                                            try {
                                                val current = withContext(Dispatchers.IO) { SupportConversationApi.read(account) }
                                                if (AppCustomerSession.state.value !== account) return@repeatOnLifecycle
                                                conversation = current
                                                lifecycleFailed = false
                                            } catch (e: CancellationException) { throw e }
                                            catch (e: Exception) {
                                                lifecycleFailed = true
                                                if ((e as? StoreApiError)?.code == "invalid_session") {
                                                    AppCustomerSession.invalidate(account)
                                                    return@repeatOnLifecycle
                                                }
                                            }
                                        }
                                        delay(if (lifecycleFailed) 15_000L else 5_000L)
                                    }
                                }
                            }
                            fun changeConversation(action: SupportConversationAction, stars: Int? = null) {
                                val old = conversation ?: return
                                if (sending || lifecycleBusy || lifecycleFailed || AppCustomerSession.state.value !== account ||
                                    account.accessToken() == null || !old.allows(action, stars)) return
                                lifecycleBusy = true
                                lifecycleRevision++
                                confirmClose = false
                                lifecycleError = ""
                                scope.launch {
                                    try {
                                        val updated = withContext(Dispatchers.IO) { SupportConversationApi.change(account, old, action, stars) }
                                        if (AppCustomerSession.state.value !== account) return@launch
                                        conversation = updated
                                        if (action == SupportConversationAction.CLOSE) {
                                            draft = ""; replyingTo = null; attempt = null
                                            attachedProduct = null; inquiryConsumed = true
                                        }
                                        rating = 0
                                    } catch (e: CancellationException) { throw e }
                                    catch (e: Exception) {
                                        if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(account)
                                        else lifecycleError = l("Could not update conversation. Try again.", "تعذّر تحديث المحادثة. حاول مجدداً.")
                                        lifecycleFailed = true
                                    } finally {
                                        lifecycleBusy = false
                                        lifecycleRevision++
                                    }
                                }
                            }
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
                                additionProduct?.let { selected ->
                                    if (canSend) SupportAdditionDialog(account, selected, ar, onDismiss = { additionProduct = null }, onSubmitted = {
                                        additionProduct = null; additionsRevision++; cursor = null; refresh.trySend(Unit)
                                    })
                                }
                                Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).heightIn(min = 46.dp).padding(horizontal = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(l("Conversation", "المحادثة"), Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                                    if (canSend && !sending && (ready?.messages?.any { it.own } == true)) {
                                        TextButton(onClick = { confirmClose = true }) { Text(l("End", "إنهاء")) }
                                    }
                                    TextButton(onClick = { searchOpen = !searchOpen; searchTerm = "" }) { Text(if (searchOpen) l("Close search", "إغلاق البحث") else l("Search", "بحث")) }
                                    TextButton(enabled = !reading && !readState.rateLimited,
                                        onClick = refreshMessages) { Text(if (cursor != null) l("Latest", "الأحدث") else l("Refresh", "تحديث")) }
                                }
                                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                                if (confirmClose) {
                                    AlertDialog(onDismissRequest = { confirmClose = false },
                                        title = { Text(l("End conversation?", "إنهاء المحادثة؟")) },
                                        text = { Text(l("You can reopen it later.", "يمكنك إعادة فتحها لاحقاً.")) },
                                        confirmButton = { TextButton(onClick = { changeConversation(SupportConversationAction.CLOSE) }, enabled = canSend && !sending) { Text(l("Confirm", "تأكيد")) } },
                                        dismissButton = { TextButton(onClick = { confirmClose = false }) { Text(l("Cancel", "إلغاء")) } })
                                }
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
                                    ready == null && !readState.failed -> StorefrontLoading(l("Loading conversation…", "جارٍ تحميل المحادثة…"))
                                    ready == null && readState.rateLimited -> StorefrontFeedback(R.drawable.ic_store_chat,
                                        l("Please wait. We'll retry automatically.", "يرجى الانتظار. سنحاول مجدداً تلقائياً."),
                                        Modifier.padding(vertical = 12.dp))
                                    ready == null -> StorefrontFeedback(R.drawable.ic_store_chat,
                                        l("Could not load your conversation. Try refresh.", "تعذّر تحميل محادثتك. جرّب التحديث."),
                                        Modifier.padding(vertical = 12.dp), actionLabel = l("Refresh", "تحديث"),
                                        action = refreshMessages.takeUnless { reading })
                                    ready.messages.isEmpty() -> Surface(Modifier.fillMaxWidth().padding(vertical = 12.dp),
                                        shape = RoundedCornerShape(20.dp), border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                                        color = MaterialTheme.colorScheme.surface) {
                                        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally,
                                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Text(l("Hello! How can we help you?", "مرحباً! كيف يمكننا مساعدتك؟"), fontWeight = FontWeight.SemiBold)
                                            for (suggestion in SupportRecentSearch.suggestions(ar)) {
                                                OutlinedButton(enabled = canSend && !sending, onClick = { draft = (draft.takeIf { it.isNotBlank() }?.plus("\n") .orEmpty() + suggestion).take(SupportTextAttempt.MAX_LENGTH) },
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
                                                    Surface(Modifier.widthIn(max = 576.dp).fillMaxWidth(.85f),
                                                        shape = RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp, bottomStart = if (message.own) 16.dp else 4.dp, bottomEnd = if (message.own) 4.dp else 16.dp),
                                                        color = if (message.own) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
                                                        border = BorderStroke(1.dp, if (message.own) lerp(MaterialTheme.colorScheme.outline, MaterialTheme.colorScheme.primary, .17f) else MaterialTheme.colorScheme.outline)) {
                                                        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                                            Text(if (message.own) l("You", "أنت") else l("Support", "الدعم"),
                                                                style = MaterialTheme.typography.labelMedium,
                                                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                            message.product?.let { product ->
                                                                SupportSnapshotCard(product, ar, productImages) {
                                                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidProductActivity::class.java).putExtra("productHandle", product.handle))
                                                                }
                                                            }
                                                            val linked = additions.filter { it.requestMessageId == message.id || it.decisionMessageId == message.id }
                                                            for (addition in linked) SupportAdditionStatusCard(addition, ar)
                                                            message.product?.let { snapshot ->
                                                                if (linked.isEmpty() && additionsReady && snapshot.productId != null && snapshot.variantId != null) {
                                                                    OutlinedButton(onClick = { additionProduct = snapshot }, enabled = canSend && !sending,
                                                                        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                                                                        Text(l("Add item to order", "إضافة إلى طلبية"), style = MaterialTheme.typography.bodySmall)
                                                                    }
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
                                                                TextButton(enabled = canSend && !sending, onClick = {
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
                                val status = conversation
                                if (lifecycleError.isNotBlank()) Text(lifecycleError, Modifier.padding(8.dp), color = MaterialTheme.colorScheme.error)
                                if (status?.blocked == true) {
                                    Text(l("Support messaging is blocked for this account.", "المراسلة محظورة لهذا الحساب."),
                                        Modifier.padding(12.dp), color = MaterialTheme.colorScheme.error)
                                } else if (status?.closureId != null) {
                                    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(12.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(if (status.closedBy == "customer") l("You left the conversation", "لقد غادرت المحادثة")
                                            else l("Support ended the conversation", "أنهى فريق الدعم المحادثة"),
                                            style = MaterialTheme.typography.bodySmall)
                                        if (status.rating == null) {
                                            Text(l("How was your support experience?", "كيف كانت تجربتك مع الدعم؟"), fontWeight = FontWeight.SemiBold)
                                            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                                                for (stars in 1..5) {
                                                    TextButton(onClick = { rating = stars }, enabled = !lifecycleBusy && !lifecycleFailed,
                                                        modifier = Modifier.width(48.dp), contentPadding = PaddingValues(0.dp)) {
                                                        Text(if (stars <= rating) "★" else "☆",
                                                            color = if (stars <= rating) androidx.compose.ui.graphics.Color(0xfff59e0b) else MaterialTheme.colorScheme.onSurfaceVariant,
                                                            style = MaterialTheme.typography.headlineSmall,
                                                            modifier = Modifier.semantics { contentDescription = l("$stars out of 5", "$stars من 5") })
                                                    }
                                                }
                                            }
                                            Button(onClick = { changeConversation(SupportConversationAction.RATE, rating) },
                                                enabled = rating in 1..5 && !lifecycleBusy && !lifecycleFailed,
                                                shape = RoundedCornerShape(16.dp)) { Text(l("Submit rating", "إرسال التقييم")) }
                                        } else Text(l("Rating", "التقييم") + ": ${status.rating}/5 ★")
                                        OutlinedButton(onClick = { changeConversation(SupportConversationAction.REOPEN) },
                                            enabled = !lifecycleBusy && !lifecycleFailed, shape = RoundedCornerShape(16.dp)) {
                                            Text(l("Reopen conversation", "إعادة فتح المحادثة"))
                                        }
                                    }
                                }
                                if (lifecycleFailed || status == null) {
                                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(l("Could not verify conversation status.", "تعذّر التحقق من حالة المحادثة."),
                                            Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
                                        TextButton(enabled = !lifecycleBusy, onClick = { lifecycleRevision++ }) { Text(l("Retry", "إعادة المحاولة")) }
                                    }
                                }
                                if (canSend) {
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
                                    Text(sendError, Modifier.padding(horizontal = 12.dp, vertical = 6.dp).semantics {
                                        liveRegion = LiveRegionMode.Polite
                                    }, color = MaterialTheme.colorScheme.error,
                                        style = MaterialTheme.typography.bodySmall)
                                }
                                Surface(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                                    shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface,
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                                Row(Modifier.fillMaxWidth().padding(4.dp),
                                    horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.Bottom) {
                                    OutlinedTextField(value = draft, onValueChange = {
                                        if (it.length <= SupportTextAttempt.MAX_LENGTH) draft = it
                                    }, placeholder = { Text(l("Message", "رسالة")) }, maxLines = 4,
                                        modifier = Modifier.weight(1f), enabled = !sending, shape = RoundedCornerShape(16.dp),
                                        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = androidx.compose.ui.graphics.Color.Transparent,
                                            unfocusedBorderColor = androidx.compose.ui.graphics.Color.Transparent, disabledBorderColor = androidx.compose.ui.graphics.Color.Transparent))
                                    Button(modifier = Modifier.heightIn(min = 48.dp).widthIn(max = 128.dp),
                                        shape = MaterialTheme.shapes.medium, enabled = canSend && draft.isNotBlank() && !sending, onClick = {
                                        if (!canSend || sending || AppCustomerSession.state.value !== account || account.accessToken() == null) return@Button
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
