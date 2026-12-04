package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
import kotlinx.coroutines.delay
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
                    Scaffold(topBar = {
                        TopAppBar(title = { Text(l("Space Call Support", "دعم Space Call")) }, navigationIcon = {
                            TextButton(onClick = { finish() }) { Text(l("Back", "رجوع")) }
                        })
                    }) { insets ->
                        val content = Modifier.fillMaxSize().padding(insets)
                        if (account == null) {
                            Column(content.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
                                horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(l("How can we help?", "كيف يمكننا مساعدتك؟"), style = MaterialTheme.typography.titleLarge)
                                Text(l("Sign in to view your support conversation.", "سجّل الدخول لعرض محادثة الدعم الخاصة بك."))
                                Button(onClick = {
                                    startActivity(Intent(this@AndroidSupportChatActivity, AndroidAccountActivity::class.java)
                                        .putExtra("returnToSupportChat", true))
                                }) {
                                    Text(l("Sign in", "تسجيل الدخول"))
                                }
                            }
                        } else key(account) {
                            var readState by remember { mutableStateOf(SupportChatReadState()) }
                            var reading by remember { mutableStateOf(false) }
                            var retryAfter by remember { mutableLongStateOf(0L) }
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
                            Column(content.padding(horizontal = 12.dp)) {
                                val ready = readState.history
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(l("Read-only preview", "معاينة للقراءة فقط"), Modifier.weight(1f))
                                    TextButton(enabled = !reading && !readState.rateLimited,
                                        onClick = { refresh.trySend(Unit) }) { Text(l("Refresh", "تحديث")) }
                                }
                                if (ready != null && readState.failed) {
                                    Text(l("Couldn't refresh. Showing the last loaded messages.", "تعذّر التحديث. نعرض آخر رسائل تمّ تحميلها."))
                                }
                                when {
                                    ready == null && !readState.failed -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(16.dp))
                                    ready == null -> Text(if (readState.rateLimited)
                                        l("Please wait. We'll retry automatically.", "يرجى الانتظار. سنحاول مجدداً تلقائياً.")
                                    else l("Could not load your conversation. Try refresh.", "تعذّر تحميل محادثتك. جرّب التحديث."))
                                    ready.messages.isEmpty() -> Text(l("No support messages yet.", "لا توجد رسائل دعم بعد."))
                                    else -> {
                                        if (ready.hasOlder) Text(l("Showing recent messages only.", "نعرض الرسائل الأخيرة فقط."))
                                        LazyColumn(Modifier.fillMaxWidth().weight(1f), reverseLayout = true,
                                            contentPadding = PaddingValues(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            items(ready.messages.asReversed(), key = { it.id }) { message ->
                                                Box(Modifier.fillMaxWidth(), contentAlignment = if (message.own) Alignment.CenterEnd else Alignment.CenterStart) {
                                                    Surface(Modifier.widthIn(max = 344.dp).fillMaxWidth(.82f), shape = RoundedCornerShape(16.dp),
                                                        color = if (message.own) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant) {
                                                        Column(Modifier.padding(12.dp)) {
                                                            Text(if (message.own) l("You", "أنت") else l("Support", "الدعم"), style = MaterialTheme.typography.labelMedium)
                                                            Text(message.text.ifBlank { l("Attachment or item not available in this preview", "المرفق أو العنصر غير متاح في هذه المعاينة") })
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
            }
        }
    }
}
