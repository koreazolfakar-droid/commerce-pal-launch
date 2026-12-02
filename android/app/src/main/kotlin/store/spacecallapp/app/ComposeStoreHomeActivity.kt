package store.spacecallapp.app

import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.CancellationException
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

class ComposeStoreHomeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val model = ViewModelProvider(this, viewModelFactory {
            initializer { StorefrontHomeModel(PublicHomeRepository()) }
        })[StorefrontHomeModel::class.java]
        val preference = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val initial = preference.getBoolean("arabic",
            resources.configuration.locales[0].language == "ar")
        setContent {
            var arabic by rememberSaveable { mutableStateOf(initial) }
            DisposableEffect(preference) {
                val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
                    if (key == "arabic") arabic = preference.getBoolean("arabic", initial)
                }
                preference.registerOnSharedPreferenceChangeListener(listener)
                onDispose { preference.unregisterOnSharedPreferenceChangeListener(listener) }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light) {
                    val state by model.state.collectAsStateWithLifecycle()
                    StorefrontHome(state, model.repository, arabic, onLocale = {
                        arabic = !arabic
                        preference.edit { putBoolean("arabic", arabic) }
                    }, onRefresh = model::refresh, onBrowse = { mode, query ->
                        startActivity(Intent(this, NativeStoreActivity::class.java)
                            .putExtra("nativeMode", mode).putExtra("nativeQuery", query))
                    }, onWeb = { path ->
                        startActivity(Intent(this, SpaceCallLauncherActivity::class.java)
                            .setAction(Intent.ACTION_VIEW).setData(("https://www.spacecallapp.store" + path).toUri()))
                    })
                }
            }
        }
    }

    companion object {
        private val Light = lightColorScheme(primary = Color(0xff275adc),
            background = Color(0xfff9fbfc), surface = Color.White, onSurface = Color(0xff101820))
        private val Dark = darkColorScheme(primary = Color(0xff7ca6ff),
            background = Color(0xff0c1018), surface = Color(0xff141b27), onSurface = Color(0xfff0f4fa))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StorefrontHome(state: HomeUiState, repository: HomeRepository, arabic: Boolean,
    onLocale: () -> Unit, onRefresh: () -> Unit, onBrowse: (String, String) -> Unit,
    onWeb: (String) -> Unit) {
    fun l(en: String, ar: String) = if (arabic) ar else en
    var menu by rememberSaveable { mutableStateOf(false) }
    Scaffold(
        topBar = {
            TopAppBar(title = { Text("Space Call", fontWeight = FontWeight.Bold) }, navigationIcon = {
                Image(painterResource(R.drawable.storefront_wordmark), null, Modifier.padding(8.dp).size(35.dp).clip(RoundedCornerShape(9.dp)))
            }, actions = {
                TextButton(onClick = onLocale) { Text(l("العربية", "English")) }
                Box {
                    TextButton(onClick = { menu = true }) { Text(l("Menu", "القائمة")) }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        listOf(Triple(l("Shop", "المتجر"), "shop", ""),
                            Triple(l("Wishlist", "المفضّلة"), "", "/wishlist"),
                            Triple(l("Compare", "قارن المنتجات"), "", "/compare"),
                            Triple(l("Help & support", "المساعدة والدعم"), "", "/help")).forEach { (label, mode, path) ->
                            DropdownMenuItem(text = { Text(label) }, onClick = {
                                menu = false
                                if (mode.isNotEmpty()) onBrowse(mode, "") else onWeb(path)
                            })
                        }
                    }
                }
            })
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(true, {}, { Icon(painterResource(R.drawable.ic_store_home), null) },
                    label = { Text(l("Home", "الرئيسية")) })
                NavigationBarItem(false, { onBrowse("search", "") },
                    { Icon(painterResource(R.drawable.ic_store_search), null) },
                    label = { Text(l("Search", "بحث")) })
                NavigationBarItem(false, { onWeb("/cart") },
                    { Icon(painterResource(R.drawable.ic_store_bag), null) },
                    label = { Text(l("Cart", "السلّة")) })
                NavigationBarItem(false, { onWeb("/my-orders") },
                    { Icon(painterResource(R.drawable.ic_store_orders), null) },
                    label = { Text(l("My orders", "طلباتي")) })
            }
        }
    ) { padding ->
        PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = onRefresh,
            modifier = Modifier.padding(padding).fillMaxSize()) {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                item(key = "hero") {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            ShopPhoto(NativeCatalog.HERO, repository, Modifier.fillMaxWidth().height(184.dp))
                            Text(l("Shop the latest tech", "تسوّق أحدث التكنولوجيا"), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                            Button(onClick = { onBrowse("shop", "") }) { Text(l("Shop now", "تسوّق الآن")) }
                        }
                    }
                }
                if (state.refreshing && state.sections.newArrivals.isEmpty()) {
                    item(key = "skeleton") {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(l("Loading catalogue…", "عم نحمّل الكتالوغ…"))
                            repeat(2) {
                                Spacer(Modifier.fillMaxWidth().height(60.dp).clip(RoundedCornerShape(16.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant))
                            }
                        }
                    }
                }
                if (state.failed) {
                    item(key = "retry") {
                        Column {
                            Text(l("Couldn't load the catalogue. Check your connection.", "ما قدرنا نحمّل المنتجات. تأكّد من الإنترنت."))
                            OutlinedButton(onClick = onRefresh) { Text(l("Try again", "جرّب من جديد")) }
                            TextButton(onClick = { onWeb("/shop") }) { Text(l("Open the web store", "افتح المتجر على الموقع")) }
                        }
                    }
                }
                if (!state.refreshing && !state.failed && state.sections.newArrivals.isEmpty()) {
                    item(key = "empty") { Text(l("No products are available now.", "ما في منتجات متوفّرة هلّق.")) }
                }
                if (state.sections.categories.isNotEmpty()) item(key = "categories") {
                    ChipRail(l("Shop by category", "تسوّق حسب الفئة"), state.sections.categories) { onBrowse("category", it) }
                }
                if (state.sections.brands.isNotEmpty()) item(key = "brands") {
                    ChipRail(l("Top brands", "أبرز الماركات"), state.sections.brands) { onBrowse("search", it) }
                }
                if (state.sections.bestSellers.isNotEmpty()) item(key = "best") {
                    ProductRail(l("Best sellers", "الأكثر مبيعًا"), state.sections.bestSellers, repository, arabic) { onBrowse("product", it) }
                }
                if (state.sections.newArrivals.isNotEmpty()) item(key = "recent") {
                    ProductRail(l("New arrivals", "وصل حديثًا"), state.sections.newArrivals, repository, arabic) { onBrowse("product", it) }
                }
                item(key = "support") { TextButton(onClick = { onWeb("/help") }) { Text(l("Help & support", "المساعدة والدعم")) } }
            }
        }
    }
}

@Composable
private fun ChipRail(title: String, labels: List<String>, onClick: (String) -> Unit) {
    Column {
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(labels, key = { it }) { label ->
                AssistChip(onClick = { onClick(label) }, label = { Text(label) })
            }
        }
    }
}

@Composable
private fun ProductRail(title: String, products: List<NativeProduct>, repository: HomeRepository,
    arabic: Boolean, onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            items(products, key = { it.handle }) { product ->
                Card(Modifier.width(158.dp).clickable { onSelect(product.handle) },
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        ShopPhoto(product.photos.firstOrNull(), repository, Modifier.fillMaxWidth().height(106.dp))
                        Text(product.displayTitle(arabic), Modifier.height(42.dp), maxLines = 2,
                            overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
                        Text(product.price?.let { amount ->
                            runCatching { NumberFormat.getCurrencyInstance(if (arabic) Locale.forLanguageTag("ar-LB") else Locale.US)
                                .apply { currency = Currency.getInstance(product.currency) }.format(amount) }
                                .getOrElse { amount.toPlainString() + " " + product.currency }
                        } ?: if (arabic) "السعر عالموقع" else "See price on site",
                            color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold)
                        Text(if (product.available) { if (arabic) "متوفر" else "In stock" }
                            else { if (arabic) "نفد المخزون" else "Out of stock" },
                            style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

@Composable
private fun ShopPhoto(url: String?, repository: HomeRepository, modifier: Modifier) {
    val bitmap by produceState<ImageBitmap?>(null, url, repository) {
        value = null
        if (!url.isNullOrEmpty()) {
            try { value = repository.image(url)?.asImageBitmap() }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { /* Keep placeholder. */ }
        }
    }
    val image = bitmap
    if (image == null) Box(modifier.clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant))
    else Image(image, null, modifier.clip(RoundedCornerShape(12.dp)), contentScale = ContentScale.Fit)
}
