package store.spacecallapp.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

/** The former Home footer now has a first-class guest-accessible native destination. */
class StoreSettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        setContent {
            var theme by rememberSaveable { mutableStateOf(prefs.getString("theme", null)) }
            val dark = theme?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    StoreSettings(ar, theme, links, onBack = ::finish, onAppearanceChange = { choice ->
                        prefs.edit().putString("theme", choice).apply()
                        theme = choice
                    })
                }
            }
        }
    }
}

private data class SettingsRow(val title: String, val icon: Int, val subtitle: String? = null, val open: (() -> Unit)? = null)

@Composable
private fun StoreSettings(ar: Boolean, theme: String?, links: StorefrontScreenLinks, onBack: () -> Unit,
    onAppearanceChange: (String?) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    fun info(title: String, page: InfoPage, subtitle: String? = null) =
        SettingsRow(title, page.icon, subtitle) { links.info(page) }
    val colors = MaterialTheme.colorScheme
    var appearanceOpen by rememberSaveable { mutableStateOf(false) }
    val choices = listOf(null to l("System default", "حسب النظام"), "light" to l("Light", "فاتح"),
        "dark" to l("Dark", "داكن"))
    if (appearanceOpen) {
        AlertDialog(onDismissRequest = { appearanceOpen = false },
            title = { Text(l("Appearance", "المظهر")) },
            text = {
                Column {
                    choices.forEach { (value, label) ->
                        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).selectable(
                            selected = value == theme, role = Role.RadioButton,
                            onClick = { onAppearanceChange(value); appearanceOpen = false }),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            RadioButton(selected = value == theme, onClick = null)
                            Text(label)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { appearanceOpen = false }) { Text(l("Close", "إغلاق")) } })
    }
    Surface(Modifier.fillMaxSize(), color = colors.background) {
        Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth().heightIn(min = 62.dp).padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) {
                    Icon(painterResource(R.drawable.ic_store_arrow), l("Back", "رجوع"),
                        Modifier.size(22.dp).rotate(180f))
                }
                Text(l("Settings", "الإعدادات"), Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            }
            HorizontalDivider(color = colors.outlineVariant)
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                item(key = "preferences") {
                    SettingsGroup(l("Preferences", "التفضيلات"), listOf(
                        SettingsRow(l("Appearance", "المظهر"), if (theme == "dark") R.drawable.ic_store_moon else R.drawable.ic_store_sun,
                            choices.firstOrNull { it.first == theme }?.second ?: choices.first().second) { appearanceOpen = true },
                        SettingsRow(l("Language", "اللغة"), R.drawable.ic_store_settings,
                            if (ar) "العربية" else "English") { links.language(ar) },
                    ))
                }
                item(key = "shop") {
                    SettingsGroup(l("Shop", "المتجر"), listOf(
                        SettingsRow(l("All products", "كل المنتجات"), R.drawable.ic_store_bag, open = links::shop),
                        SettingsRow(l("Categories", "التصنيفات"), R.drawable.ic_store_categories) { links.directory(Directory.Categories) },
                        SettingsRow(l("Brands", "العلامات التجارية"), R.drawable.ic_store_categories) { links.directory(Directory.Brands) },
                        SettingsRow(l("Collections", "المجموعات"), R.drawable.ic_store_bag) { links.directory(Directory.Collections) },
                    ))
                }
                item(key = "support") {
                    SettingsGroup(l("Shopping & support", "التسوّق والدعم"), listOf(
                        SettingsRow(l("Customer support chat", "محادثة دعم العملاء"), R.drawable.ic_store_chat, open = links::chat),
                        info(l("Shipping", "الشحن"), InfoPage.Shipping, l("Fast delivery", "توصيل سريع")),
                        info(l("Warranty", "الضمان"), InfoPage.Warranty, l("Official warranty", "كفالة رسمية")),
                        info(l("Returns", "الإرجاع"), InfoPage.Returns, l("Easy returns", "إرجاع سهل")),
                        SettingsRow(l("Secure payment", "دفع آمن"), R.drawable.ic_store_payment),
                        info(l("FAQ", "الأسئلة الشائعة"), InfoPage.Faq),
                        info(l("Help & Support", "المساعدة والدعم"), InfoPage.Help),
                        info(l("Contact us", "تواصل معنا"), InfoPage.Contact),
                    ))
                }
                item(key = "company") {
                    SettingsGroup(l("Company", "الشركة"), listOf(
                        info(l("About", "من نحن"), InfoPage.About),
                        info(l("Privacy", "الخصوصية"), InfoPage.Privacy),
                        info(l("Terms", "الشروط"), InfoPage.Terms),
                    ))
                }
            }
        }
    }
}

@Composable
private fun SettingsGroup(title: String, rows: List<SettingsRow>) {
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, Modifier.padding(horizontal = 4.dp).semantics { heading() },
            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Surface(shape = RoundedCornerShape(16.dp), color = colors.surface,
            border = BorderStroke(1.dp, colors.outlineVariant)) {
            Column {
                rows.forEachIndexed { index, row ->
                    if (index > 0) HorizontalDivider(Modifier.padding(start = 54.dp), color = colors.outlineVariant)
                    val action = row.open?.let { Modifier.clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = it) }
                        ?: Modifier
                    Surface(color = colors.surface) {
                        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).then(action).padding(horizontal = 14.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(painterResource(row.icon), null, Modifier.size(20.dp), tint = colors.primary)
                            Column(Modifier.weight(1f)) {
                                Text(row.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                                row.subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant) }
                            }
                            if (row.open != null) Icon(painterResource(R.drawable.ic_store_chevron), null,
                                Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}
