package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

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
                            var refresh by remember { mutableIntStateOf(0) }
                            val history by produceState<Result<SupportChatHistory>?>(null, refresh) {
                                value = null
                                value = try { Result.success(withContext(Dispatchers.IO) { SupportChatHistoryApi.latest(account) }) }
                                catch (e: CancellationException) { throw e }
                                catch (e: Exception) {
                                    if (e is StoreApiError && e.code == "invalid_session") AppCustomerSession.invalidate(account)
                                    Result.failure(e)
                                }
                            }
                            Column(content.padding(horizontal = 12.dp)) {
                                val ready = history?.getOrNull()
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(l("Read-only preview", "معاينة للقراءة فقط"), Modifier.weight(1f))
                                    TextButton(enabled = history != null, onClick = { refresh++ }) { Text(l("Refresh", "تحديث")) }
                                }
                                when {
                                    history == null -> CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally).padding(16.dp))
                                    ready == null -> Text(l("Could not load your conversation. Try refresh.", "تعذّر تحميل محادثتك. جرّب التحديث."))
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
