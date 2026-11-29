package store.spacecallapp.business

import android.os.Bundle
import android.net.Uri
import android.content.ActivityNotFoundException
import android.widget.Toast
import androidx.browser.customtabs.CustomTabsIntent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.BackHandler
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent {
            var demo by remember { mutableStateOf(false) }
            if (demo) {
                BackHandler { demo = false }
                BusinessApp()
            } else {
                MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme(primary = Color(0xFFADC6FF)) else lightColorScheme(primary = Color(0xFF2458CF))) {
                    Surface(Modifier.fillMaxSize()) {
                        Column(Modifier.fillMaxSize().safeDrawingPadding().padding(24.dp),
                            verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("Space Call Business", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                            Spacer(Modifier.height(12.dp))
                            Text("Customer conversations · محادثات الزبائن", style = MaterialTheme.typography.bodyMedium)
                            Spacer(Modifier.height(24.dp))
                            Button(onClick = { openLiveChat() }, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("Open live chats · المحادثات المباشرة") }
                            Text("Secure staff sign-in in your browser", style = MaterialTheme.typography.labelSmall, modifier = Modifier.padding(top = 8.dp))
                            TextButton(onClick = { demo = true }) { Text("Offline demo · تجربة بدون اتصال") }
                        }
                    }
                }
            }
        }
    }

    private fun openLiveChat() {
        try {
            CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(this, Uri.parse("https://www.spacecallapp.store/dashboard/business-chat"))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "A trusted browser is required", Toast.LENGTH_LONG).show()
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BusinessApp() {
    var arabic by remember { mutableStateOf(false) }
    var darkOverride by remember { mutableStateOf<Boolean?>(null) }
    val dark = darkOverride ?: isSystemInDarkTheme()
    var rows by remember { mutableStateOf(demoInbox()) }
    var selected by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var needsReply by remember { mutableStateOf(false) }
    fun t(en: String, ar: String) = if (arabic) ar else en
    val row = rows.find { it.id == selected }
    BackHandler(enabled = row != null) { selected = null }
    CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
        MaterialTheme(colorScheme = if (dark) darkColorScheme(primary = Color(0xFFADC6FF))
            else lightColorScheme(primary = Color(0xFF2458CF))) {
            Scaffold(topBar = {
                TopAppBar(
                    title = { Column {
                        Text(row?.name ?: "Space Call Business", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(t("Support · Offline preview", "الدعم · نسخة تجريبية"), style = MaterialTheme.typography.labelSmall)
                    } },
                    navigationIcon = { if (row != null) TextButton(onClick = { selected = null }) { Text(t("Back", "رجوع")) } },
                    actions = {
                        TextButton(onClick = { arabic = !arabic }) { Text(if (arabic) "EN" else "ع") }
                        TextButton(onClick = { darkOverride = !dark }) { Text(if (dark) "☀" else "☾") }
                    }
                )
            }) { padding ->
                Column(Modifier.fillMaxSize().padding(padding).imePadding().padding(horizontal = 16.dp)) {
                    Text(t("Demo data only · no messages leave this app", "بيانات تجريبية فقط · لا تُرسل الرسائل للموقع"),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.tertiary,
                        modifier = Modifier.padding(vertical = 8.dp))
                    if (row == null) {
                        OutlinedTextField(query, { query = it }, modifier = Modifier.fillMaxWidth(),
                            label = { Text(t("Search customers", "البحث عن زبون")) }, singleLine = true)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(!needsReply, { needsReply = false }, { Text(t("All", "الكل")) })
                            FilterChip(needsReply, { needsReply = true }, { Text(t("Needs reply", "بانتظار الرد") + " (" + rows.count { it.needsReply } + ")") })
                        }
                        val filtered = filterInbox(rows, query, needsReply)
                        if (filtered.isEmpty()) Text(t("No matching conversations", "لا توجد محادثات مطابقة"))
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                            items(filtered, key = { it.id }) { item ->
                                ElevatedCard(modifier = Modifier.fillMaxWidth().clickable { selected = item.id }) {
                                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        Box(Modifier.size(42.dp).background(MaterialTheme.colorScheme.primaryContainer, RoundedCornerShape(24.dp)),
                                            contentAlignment = Alignment.Center) { Text(item.name.takeLast(2), fontWeight = FontWeight.Bold) }
                                        Column(Modifier.weight(1f)) {
                                            Text(item.name, fontWeight = FontWeight.SemiBold)
                                            Text(item.messages.lastOrNull()?.text.orEmpty(), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                            item.product?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary) }
                                        }
                                        Column(horizontalAlignment = Alignment.End) {
                                            Text(item.messages.lastOrNull()?.time.orEmpty(), style = MaterialTheme.typography.labelSmall)
                                            if (item.needsReply) Text(t("Reply", "رد"), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelSmall)
                                        }
                                    }
                                }
                            }
                        }
                    } else {
                        key(row.id) {
                            var draft by remember { mutableStateOf("") }
                            var showProfile by remember { mutableStateOf(false) }
                            val listState = rememberLazyListState()
                            LaunchedEffect(row.messages.size) { if (row.messages.isNotEmpty()) listState.scrollToItem(row.messages.lastIndex) }
                            TextButton(onClick = { showProfile = !showProfile }) { Text(t("Customer details", "معلومات الزبون")) }
                            if (showProfile) Text(row.phone + "\n" + row.email, modifier = Modifier.padding(bottom = 8.dp))
                            row.product?.let { product ->
                                Card(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                                    Column(Modifier.padding(12.dp)) {
                                        Text(t("Product inquiry · demo", "استفسار عن منتج · تجريبي"), style = MaterialTheme.typography.labelSmall)
                                        Text(product, fontWeight = FontWeight.SemiBold)
                                        Text(row.price.orEmpty())
                                    }
                                }
                            }
                            LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth(),
                                verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 8.dp)) {
                                items(row.messages, key = { it.id }) { message ->
                                    Box(Modifier.fillMaxWidth(), contentAlignment = if (message.staff) Alignment.CenterEnd else Alignment.CenterStart) {
                                        Surface(color = if (message.staff) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                                            shape = RoundedCornerShape(18.dp), modifier = Modifier.widthIn(max = 290.dp)) {
                                            Column(Modifier.padding(12.dp)) {
                                                Text(message.text)
                                                Text(message.time, style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    }
                                }
                            }
                            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(draft, { if (it.length <= 2000) draft = it }, modifier = Modifier.weight(1f),
                                    label = { Text(t("Write a reply", "اكتب الرد")) }, maxLines = 4)
                                Button(enabled = draft.isNotBlank() && draft.toByteArray(Charsets.UTF_8).size <= 8000, onClick = {
                                    val updated = addReply(row, draft)
                                    rows = listOf(updated) + rows.filterNot { it.id == row.id }
                                    draft = ""
                                }) { Text(t("Send", "إرسال")) }
                            }
                        }
                    }
                }
            }
        }
    }
}
