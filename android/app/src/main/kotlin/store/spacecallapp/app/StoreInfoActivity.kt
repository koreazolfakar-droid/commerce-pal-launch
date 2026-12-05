package store.spacecallapp.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.core.text.HtmlCompat
import androidx.core.view.WindowCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal enum class InfoPage(val path: String, val icon: Int, val policy: String? = null) {
    Help("help", R.drawable.ic_store_chat),
    Faq("faq", R.drawable.ic_store_receipt),
    Contact("contact", R.drawable.ic_store_chat),
    About("about", R.drawable.ic_store_warranty),
    Shipping("shipping", R.drawable.ic_store_bike, "shipping_policy"),
    Returns("returns", R.drawable.ic_store_returns, "refund_policy"),
    Warranty("warranty", R.drawable.ic_store_warranty, "warranty_policy"),
    Privacy("privacy", R.drawable.ic_store_lock, "privacy_policy"),
    Terms("terms", R.drawable.ic_store_receipt, "terms_of_service");

    companion object {
        @JvmStatic
        fun matches(path: String) = entries.any { "/${it.path}" == path }
        fun parse(path: String?) = entries.firstOrNull { it.path == path }
    }
}

internal fun JSONObject?.infoText(key: String): String =
    (this?.opt(key) as? String)?.trim().orEmpty()

internal fun openStoreWhatsApp(context: Context, settings: JSONObject?, message: String) {
    val number = settings.infoText("whatsapp_number").filter { it in '0'..'9' }
        .takeIf { it.length in 7..15 } ?: "96181813805"
    val url = "https://wa.me/$number".toUri().buildUpon().appendQueryParameter("text", message).build()
    openExternalStoreLink(context, url.toString())
}

private fun openExternalStoreLink(context: Context, rawUrl: String) {
    val url = rawUrl.toUri()
    if (url.scheme != "https" || url.host.isNullOrBlank() || url.userInfo != null) return
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, url))
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(context, R.string.browser_required, Toast.LENGTH_SHORT).show()
    }
}

class StoreInfoActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val page = InfoPage.parse(intent.getStringExtra("infoPage")) ?: run { finish(); return }
        val content = assets.open("content.json").bufferedReader().use { JSONObject(it.readText()) }
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        val catalog = NativeCatalog()
        enableEdgeToEdge()
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            val settings by produceState<Result<JSONObject>?>(null) {
                try {
                    value = Result.success(withContext(Dispatchers.IO) { catalog.publicCms().getJSONObject("settings") })
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    value = Result.failure(e)
                }
            }
            val whatsapp = {
                val store = settings?.getOrNull().infoText("site_name").ifBlank { "Space Call" }
                openStoreWhatsApp(this, settings?.getOrNull(), "Hello $store, I would like help choosing a product.")
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    val cartCount = remember { NativeCartStore(this).read().sumOf(CartLine::quantity) }
                    StorefrontScreenChrome(ar, dark, links, null, cartCount, showChat = true) { insets ->
                        InfoContent(page, content, settings, ar, Modifier.padding(insets), links, whatsapp) {
                            openExternalStoreLink(this, it)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun InfoContent(page: InfoPage, content: JSONObject, settings: Result<JSONObject>?, ar: Boolean,
    modifier: Modifier, links: StorefrontScreenLinks, whatsapp: () -> Unit, openExternal: (String) -> Unit) {
    val language = if (ar) "ar" else "en"
    val pages = content.getJSONObject("pages")
    val guide = pages.getJSONObject(page.path)
    fun JSONObject.localized(key: String) = getJSONObject(key).getString(language)
    fun title(item: InfoPage) = pages.getJSONObject(item.path).localized("title")
    val contactLabel = if (ar) "تواصل عبر واتساب" else "Contact on WhatsApp"
    val colors = MaterialTheme.colorScheme

    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        InfoCard {
            InfoBadge(page.icon, primary = true)
            InfoHeading(title(page), large = true)
            Text(guide.localized("intro"), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
        }
        guide.optJSONArray("cards")?.let { cards ->
            for (index in 0 until cards.length()) {
                val card = cards.getJSONObject(index)
                InfoCard {
                    InfoBadge(infoIcon(card.getString("icon")))
                    InfoHeading(card.localized("title"))
                    InfoBody(card.localized("body"))
                    card.optJSONObject("bullets")?.getJSONArray(language)?.let { bullets ->
                        for (bullet in 0 until bullets.length()) InfoBody("✓  " + bullets.getString(bullet))
                    }
                }
            }
        }
        guide.optJSONObject("note")?.let { InfoCard { InfoBody(it.getString(language)) } }

        if (page == InfoPage.Help || page == InfoPage.Contact) {
            InfoCard {
                InfoHeading(title(InfoPage.Contact))
                InfoBody(if (ar) "للدعم الفوري تواصل معنا عبر واتساب." else "For immediate support contact us on WhatsApp.")
                Button(onClick = whatsapp) { Text(contactLabel) }
                OutlinedButton(onClick = links::chat) { Text(if (ar) "محادثة دعم العملاء" else "Customer support chat") }
            }
            InfoCard {
                InfoHeading(if (ar) "حسابي وطلباتي" else "My account & orders")
                InfoBody(if (ar) "لمتابعة طلباتك وتتبع الشحن وإدارة حسابك." else "Track orders and manage your account.")
                Button(onClick = links::orders) { Text(if (ar) "طلباتي" else "My orders") }
            }
        }
        if (page == InfoPage.Faq) {
            val questions = content.getJSONArray("faq")
            var expanded by rememberSaveable { mutableIntStateOf(-1) }
            InfoCard {
                for (index in 0 until questions.length()) {
                    val question = questions.getJSONObject(index)
                    if (index > 0) HorizontalDivider(color = colors.outlineVariant)
                    TextButton(onClick = { expanded = if (expanded == index) -1 else index },
                        modifier = Modifier.fillMaxWidth()) {
                        Text(question.localized("q"), Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                        Text(if (expanded == index) "−" else "+")
                    }
                    if (expanded == index) InfoBody(question.localized("a"))
                }
            }
        }
        page.policy?.let { policy ->
            InfoCard {
                InfoHeading(if (ar) "السياسة الرسمية للمتجر" else "Published store policy")
                val body = settings?.getOrNull().infoText("${policy}_body")
                when {
                    settings == null -> InfoBody(if (ar) "جارٍ تحميل السياسة…" else "Loading policy…")
                    settings.isFailure -> {
                        InfoBody(if (ar) "تعذّر تحميل السياسة الآن." else "The published policy could not be loaded.")
                        OutlinedButton(onClick = whatsapp) { Text(contactLabel) }
                    }
                    body.isBlank() -> {
                        InfoBody(if (ar) "تواصل معنا لتأكيد الشروط التي تنطبق على طلبك."
                            else "Contact support to confirm the terms that apply to your order.")
                        OutlinedButton(onClick = whatsapp) { Text(contactLabel) }
                    }
                    else -> {
                        InfoBody(HtmlCompat.fromHtml(body, HtmlCompat.FROM_HTML_MODE_COMPACT).toString().trim())
                        val url = settings.getOrNull().infoText("${policy}_url")
                        if (url.startsWith("https://")) TextButton(onClick = { openExternal(url) }) {
                            Text(if (ar) "قراءة السياسة المنشورة" else "Read the published policy")
                        }
                    }
                }
            }
        }
        if (page == InfoPage.Warranty) {
            InfoCard {
                InfoHeading(if (ar) "هل تحتاج تأكيد الضمان؟" else "Need warranty confirmation?")
                InfoBody(if (ar) "أرسل اسم المنتج أو رابط صفحته إلى الدعم لمعرفة معلومات الضمان."
                    else "Send the product name or page link to support to confirm warranty coverage.")
                Button(onClick = whatsapp) { Text(contactLabel) }
            }
        }
        InfoCard {
            InfoHeading(if (ar) "اكتشف المزيد من Space Call" else "Explore more from Space Call")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = links::shop) { Text(if (ar) "تصفّح الإلكترونيات" else "Shop electronics") }
                OutlinedButton(onClick = { links.directory(Directory.Categories) }) { Text(if (ar) "الفئات" else "Categories") }
                OutlinedButton(onClick = { links.directory(Directory.Brands) }) { Text(if (ar) "العلامات التجارية" else "Brands") }
            }
        }
        InfoCard {
            InfoHeading(if (ar) "المساعدة وسياسات المتجر" else "Help and store policies")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (item in InfoPage.entries.filter { it != page }) {
                    OutlinedButton(onClick = { links.info(item) }) { Text(title(item)) }
                }
            }
        }
    }
}

@Composable
private fun InfoCard(content: @Composable ColumnScope.() -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
    }
}

@Composable
private fun InfoHeading(title: String, large: Boolean = false) {
    Text(title, Modifier.semantics { heading() }, fontWeight = FontWeight.Bold,
        style = if (large) MaterialTheme.typography.headlineMedium else MaterialTheme.typography.titleMedium)
}

@Composable
private fun InfoBody(body: String) {
    Text(body, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
}

@Composable
private fun InfoBadge(icon: Int, primary: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(10.dp), color = if (primary) colors.primary else colors.primary.copy(alpha = .10f)) {
        Box(Modifier.size(if (primary) 48.dp else 40.dp), contentAlignment = Alignment.Center) {
            Icon(painterResource(icon), null, Modifier.size(21.dp), tint = if (primary) colors.onPrimary else colors.primary)
        }
    }
}

private fun infoIcon(name: String): Int = when (name) {
    "ShoppingBag" -> R.drawable.ic_store_bag
    "BadgeCheck", "ShieldCheck", "CheckCircle2" -> R.drawable.ic_store_warranty
    "PackageCheck" -> R.drawable.ic_store_orders
    "MessageCircle" -> R.drawable.ic_store_chat
    "Truck" -> R.drawable.ic_store_bike
    "RotateCcw" -> R.drawable.ic_store_returns
    "LockKeyhole" -> R.drawable.ic_store_lock
    else -> R.drawable.ic_store_receipt
}
