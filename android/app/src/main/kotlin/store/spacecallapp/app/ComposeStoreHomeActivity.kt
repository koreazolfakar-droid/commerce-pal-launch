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
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.rememberLazyListState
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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.view.WindowCompat
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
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
        val cart = NativeCartStore(this)
        val links = StorefrontScreenLinks(this, preference)
        setContent {
            var cartCount by rememberSaveable { mutableIntStateOf(cart.read().sumOf { it.quantity }) }
            LifecycleResumeEffect(Unit) {
                cartCount = cart.read().sumOf { it.quantity }
                onPauseOrDispose { }
            }
            val deviceDark = isSystemInDarkTheme()
            var darkOverride by rememberSaveable { mutableStateOf(preference.getString("theme", null)) }
            val dark = darkOverride?.let { it == "dark" } ?: deviceDark
            var arabic by rememberSaveable { mutableStateOf(initial) }
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            DisposableEffect(preference) {
                val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
                    if (key == "arabic") arabic = preference.getBoolean("arabic", initial)
                }
                preference.registerOnSharedPreferenceChangeListener(listener)
                onDispose { preference.unregisterOnSharedPreferenceChangeListener(listener) }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                val state by model.state.collectAsStateWithLifecycle()
                SpaceCallTheme(arabic = arabic, dark = dark, brandColor = state.chrome.brandColor) {
                    StorefrontHome(state, model.repository, arabic, dark, cartCount,
                        openCart = { startActivity(Intent(this, AndroidCartActivity::class.java)) },
                        openDirectory = links::directory,
                        openOrders = { startActivity(Intent(this, AndroidOrdersActivity::class.java)) },
                        openLocation = { startActivity(Intent(this, AndroidAccountActivity::class.java)
                            .putExtra("showAddresses", true)) },
                        openAccount = { startActivity(Intent(this, AndroidAccountActivity::class.java)) },
                        onTheme = {
                            darkOverride = if (dark) "light" else "dark"
                            preference.edit { putString("theme", darkOverride) }
                        }, onLocale = {
                        arabic = !arabic
                        preference.edit { putBoolean("arabic", arabic) }
                    }, onRefresh = model::refresh, onBrowse = { mode, query, caption ->
                        if (mode == "product") startActivity(Intent(this, AndroidProductActivity::class.java)
                            .putExtra("productHandle", query))
                        else startActivity(Intent(this, NativeStoreActivity::class.java)
                            .putExtra("nativeMode", mode).putExtra("nativeQuery", query).putExtra("nativeCaption", caption))
                    }, onWeb = { path ->
                        startActivity(Intent(this, SpaceCallLauncherActivity::class.java)
                            .setAction(Intent.ACTION_VIEW).setData(("https://www.spacecallapp.store" + path).toUri()))
                    })
                }
            }
        }
    }

}
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StorefrontHome(state: HomeUiState, repository: HomeRepository, arabic: Boolean, dark: Boolean,
    cartCount: Int, openCart: () -> Unit, openAccount: () -> Unit, openOrders: () -> Unit, openLocation: () -> Unit, onTheme: () -> Unit, onLocale: () -> Unit, onRefresh: () -> Unit, onBrowse: (String, String, String) -> Unit,
    onWeb: (String) -> Unit, openDirectory: (Directory) -> Unit) {
    fun l(en: String, ar: String) = if (arabic) ar else en
    var menu by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val chrome = state.chrome
    val reserved = remember(state.sections) {
        (state.sections.bestSellers + state.sections.deals + state.sections.newArrivals).map { it.handle }.toSet()
    }
    fun title(key: String, fallback: String) = chrome.sections[key]?.title(arabic, fallback) ?: fallback
    fun category(item: HomeCategory) = onBrowse("cmsCategory", item.id, item.title(arabic))
    fun action(value: HomeAction) {
        if (value.mode == "categorySlug") chrome.categories?.firstOrNull { it.slug == value.value }?.let(::category)
        else onBrowse(value.mode, value.value, "")
    }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
        topBar = {
            val context = LocalContext.current
            StoreHeader(brand = chrome.storeName, arabic = arabic, dark = dark, onTheme = onTheme,
                onAccount = openAccount, onSearch = { onBrowse("search", "", "") },
                onLocale = onLocale, onBrowse = { onBrowse("shop", "", "") },
                onWishlist = { onWeb("/wishlist") }, onCompare = { onWeb("/compare") },
                onSupport = { onWeb("/help") }, menuOpen = menu, onMenu = { menu = it },
                onLocation = openLocation, onHome = { scope.launch { scroll.scrollToItem(0) } },
                onDirectory = openDirectory, onOrders = openOrders, drawerRefresh = onRefresh,
                drawerCategories = chrome.categories.orEmpty().take(5).map { item ->
                    DrawerLink(item.title(arabic), R.drawable.ic_store_bag) { category(item) }
                }, drawerBrands = chrome.brands.take(5).map { item ->
                    DrawerLink(item.title(arabic), R.drawable.ic_store_warranty) {
                        onBrowse("cmsBrand", item.id, item.title(arabic))
                    }
                }, onChat = {
                    context.startActivity(Intent(context, AndroidSupportChatActivity::class.java))
                })
        },
        bottomBar = {
            StoreBottomNav(arabic, cartCount, { scope.launch { scroll.scrollToItem(0) } },
                { onBrowse("search", "", "") }, openCart, openOrders)
        }
    ) { padding ->
        PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = onRefresh,
            modifier = Modifier.padding(padding).fillMaxSize()) {
            LazyColumn(state = scroll, contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(28.dp)) {
                for (key in chrome.orderedSections()) {
                    when (key) {
                        "hero" -> item(key = "hero") {
                            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                CampaignRail(chrome.campaigns, repository, arabic, ::action)
                                HomeBenefits(arabic, dark)
                            }
                        }
                        "categories" -> {
                            val managed = chrome.categories
                            val headline = title(key, l("Shop by Category", "تسوّق حسب الفئة"))
                            if (!managed.isNullOrEmpty()) item(key = "categories") {
                                ManagedCategoryRail(headline, managed, repository, arabic, ::category, { openDirectory(Directory.Categories) })
                            } else if (managed == null && state.sections.categories.isNotEmpty()) item(key = "categories") {
                                ChipRail(headline, state.sections.categories) { onBrowse("category", it, "") }
                            }
                        }
                        "brands" -> {
                            val headline = title(key, l("Top Brands", "أبرز الماركات"))
                            if (chrome.brands.isNotEmpty()) item(key = "brands") {
                                ManagedBrandRail(headline, chrome.brands, repository, arabic,
                                    { onBrowse("cmsBrand", it.id, it.title(arabic)) }, { openDirectory(Directory.Brands) })
                            } else if (state.sections.brands.isNotEmpty()) item(key = "brands") {
                                ChipRail(headline, state.sections.brands) { onBrowse("search", it, "") }
                            }
                        }
                        "featured_products" -> {
                            if (state.refreshing && state.sections.newArrivals.isEmpty()) item(key = "skeleton") {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Text(l("Loading catalogue…", "عم نحمّل الكتالوغ…"))
                                    repeat(2) {
                                        Spacer(Modifier.fillMaxWidth().height(60.dp).clip(RoundedCornerShape(16.dp))
                                            .background(MaterialTheme.colorScheme.surfaceVariant))
                                    }
                                }
                            }
                            if (state.failed) item(key = "retry") {
                                Column {
                                    Text(l("Could not load products right now.", "تعذّر تحميل المنتجات حاليًا."))
                                    OutlinedButton(onClick = onRefresh) { Text(l("Try again", "جرّب من جديد")) }
                                }
                            }
                            if (state.sections.bestSellers.isNotEmpty()) item(key = "best") {
                                ProductRail(title(key, l("Best sellers", "الأكثر مبيعًا")), state.sections.bestSellers,
                                    repository, arabic) { onBrowse("product", it, "") }
                            }
                            if (state.sections.deals.isNotEmpty()) item(key = "deals") {
                                ProductRail(l("Today's Deals", "عروض اليوم"), state.sections.deals,
                                    repository, arabic) { onBrowse("product", it, "") }
                            }
                            if (state.sections.newArrivals.isNotEmpty()) item(key = "recent") {
                                ProductRail(l("New arrivals", "وصل حديثًا"), state.sections.newArrivals,
                                    repository, arabic) { onBrowse("product", it, "") }
                            }
                            if (!state.refreshing || state.sections.newArrivals.isNotEmpty()) {
                                items(chrome.brandShowcases, key = { "brand-showcase-" + it.brand.id }) { showcase ->
                                    BrandShowcaseRail(showcase, repository, arabic, reserved,
                                        { onBrowse("cmsBrand", showcase.brand.id, showcase.brand.title(arabic)) }) {
                                        onBrowse("product", it, "")
                                    }
                                }
                            }
                        }
                        "trust" -> item(key = "trust") {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(title(key, l("Why shop with Space Call", "لماذا تتسوق من Space Call")),
                                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                                for (name in listOf(l("Fast delivery", "توصيل سريع"), l("Official warranty", "كفالة رسمية"),
                                    l("Easy returns", "إرجاع سهل"), l("Secure payment", "دفع آمن"))) {
                                    Text(name, style = MaterialTheme.typography.bodyMedium)
                                }
                                TextButton(onClick = { onWeb("/help") }) { Text(l("Help & support", "المساعدة والدعم")) }
                            }
                        }
                    }
                }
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
private fun BrandShowcaseRail(showcase: HomeBrandShowcase, repository: HomeRepository, ar: Boolean,
    reserved: Set<String>, browse: () -> Unit, openProduct: (String) -> Unit) {
    var retry by rememberSaveable(showcase.brand.id) { mutableIntStateOf(0) }
    val result by produceState<Result<List<NativeProduct>>?>(null, repository, showcase.brand.id, retry, reserved) {
        value = null
        value = try {
            Result.success(repository.brandProducts(showcase.brand.id)
                .filter { it.handle !in reserved && (it.price?.signum() ?: 0) > 0 }
                .distinctBy { it.handle }.take(6))
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { Result.failure(e) }
    }
    val products = result?.getOrNull()
    val shape = RoundedCornerShape(14.dp)
    if (products != null && products.isEmpty()) return
    val title = if (ar) showcase.brand.title(true) else showcase.title.ifBlank { showcase.brand.title(false) }
    val subtitle = if (ar) "اكتشف المجموعة واختر جهازك القادم."
        else showcase.description.ifBlank { "Discover the collection. Find your next favourite." }
    if (result == null) {
        Row(Modifier.fillMaxWidth().height(156.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            repeat(2) { Spacer(Modifier.weight(1f).height(144.dp).clip(shape)
                .background(MaterialTheme.colorScheme.surfaceVariant)) }
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f), fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                TextButton(onClick = browse) { Text(if (ar) "عرض الكل" else "View all") }
            }
            Text(subtitle, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (products != null) ProductRail(null, products, repository, ar, showcase.brand.slug, openProduct)
            else OutlinedButton(onClick = { retry++ }) {
                Text(if (ar) "أعد تحميل المنتجات" else "Retry products")
            }
        }
    }
}

@Composable
private fun ProductRail(title: String?, products: List<NativeProduct>, repository: HomeRepository,
    arabic: Boolean, showcaseSlug: String? = null, onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (title != null) Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            items(products, key = { it.handle }) { product ->
                val marker = if (BuildConfig.DEBUG && showcaseSlug != null) Modifier.semantics {
                    contentDescription = "home-brand-product:$showcaseSlug:${product.handle}"
                } else Modifier
                Card(Modifier.width(158.dp).clickable { onSelect(product.handle) }.then(marker),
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
                        val compare = product.compare
                        val price = product.price
                        if (compare != null && price != null && compare > price) {
                            Text(productMoney(compare, product.currency, arabic),
                                color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp,
                                textDecoration = TextDecoration.LineThrough)
                        }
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
internal fun ShopPhoto(url: String?, repository: HomeRepository, modifier: Modifier,
    crop: Boolean = false, shape: Shape = RoundedCornerShape(12.dp),
    alignment: Alignment = Alignment.Center, artwork: Modifier = Modifier,
    stageColor: Color = MaterialTheme.colorScheme.surfaceVariant) {
    val bitmap by produceState<ImageBitmap?>(null, url, repository) {
        value = null
        if (!url.isNullOrEmpty()) {
            try { value = repository.image(url)?.asImageBitmap() }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { /* Keep placeholder. */ }
        }
    }
    val image = bitmap
    Box(modifier.clip(shape).background(stageColor)) {
        if (image != null) Image(image, null, Modifier.matchParentSize().then(artwork),
            alignment = alignment, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit)
    }
}
