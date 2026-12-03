package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Surface
import androidx.compose.material3.Icon
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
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
        val wishlist = NativeWishlist(this)
        val catalog = NativeCatalog()
        val links = StorefrontScreenLinks(this, preference)
        setContent {
            var cartCount by rememberSaveable { mutableIntStateOf(cart.read().sumOf { it.quantity }) }
            var saved by remember { mutableStateOf(wishlist.handles()) }
            LifecycleResumeEffect(Unit) {
                saved = wishlist.handles()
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
                        saved = saved, links = links,
                        toggleSaved = { handle -> saved = wishlist.set(handle, handle !in saved) },
                        addProduct = { handle ->
                            val detail = withContext(Dispatchers.IO) { AndroidProductDetail.load(catalog, handle) }
                            val variant = detail?.let { VariantPicker.primary(it.variants) }
                            val added = variant != null && cart.add(handle, variant, 1)
                            cartCount = cart.read().sumOf { it.quantity }
                            added
                        },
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
    onWeb: (String) -> Unit, openDirectory: (Directory) -> Unit,
    saved: Set<String>, links: StorefrontScreenLinks, toggleSaved: (String) -> Unit,
    addProduct: suspend (String) -> Boolean) {
    fun l(en: String, ar: String) = if (arabic) ar else en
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
    val scrollToTop: () -> Unit = { scope.launch { scroll.scrollToItem(0) } }
    StorefrontMenu(arabic, dark, links, onHome = scrollToTop, onTheme = onTheme,
        onLanguage = onLocale, onRefresh = onRefresh) { openMenu ->
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
            topBar = {
                StoreHeader(brand = chrome.storeName, arabic = arabic, dark = dark, onTheme = onTheme,
                    onAccount = openAccount, onSearch = { onBrowse("search", "", "") },
                    onMenu = openMenu, onLocation = openLocation, onHome = scrollToTop)
            },
            bottomBar = {
                StoreBottomNav(arabic, cartCount, scrollToTop,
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
                                        repository, arabic, dark, saved, toggleSaved, addProduct,
                                        { links.shopShelf("featured") }) { onBrowse("product", it, "") }
                                }
                                if (state.sections.deals.isNotEmpty()) item(key = "deals") {
                                    ProductRail(l("Today's Deals", "عروض اليوم"), state.sections.deals,
                                        repository, arabic, dark, saved, toggleSaved, addProduct,
                                        { links.shopShelf("discount") }) { onBrowse("product", it, "") }
                                }
                                if (state.sections.newArrivals.isNotEmpty()) item(key = "recent") {
                                    ProductRail(l("New arrivals", "وصل حديثًا"), state.sections.newArrivals,
                                        repository, arabic, dark, saved, toggleSaved, addProduct,
                                        { links.shopShelf("newest") }) { onBrowse("product", it, "") }
                                }
                                if (!state.refreshing || state.sections.newArrivals.isNotEmpty()) {
                                    items(chrome.brandShowcases, key = { "brand-showcase-" + it.brand.id }) { showcase ->
                                        BrandShowcaseRail(showcase, repository, arabic, dark, saved, toggleSaved, addProduct, reserved,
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
    dark: Boolean, saved: Set<String>, toggleSaved: (String) -> Unit, addProduct: suspend (String) -> Boolean,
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
            if (products != null) ProductRail(null, products, repository, ar, dark, saved, toggleSaved, addProduct, browse, showcase.brand.slug, openProduct)
            else OutlinedButton(onClick = { retry++ }) {
                Text(if (ar) "أعد تحميل المنتجات" else "Retry products")
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProductRail(title: String?, products: List<NativeProduct>, repository: HomeRepository,
    arabic: Boolean, dark: Boolean, saved: Set<String>, toggleSaved: (String) -> Unit,
    addProduct: suspend (String) -> Boolean, browse: () -> Unit, showcaseSlug: String? = null, onSelect: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    fun l(en: String, ar: String) = if (arabic) ar else en
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (title != null) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, Modifier.weight(1f), fontSize = 20.sp, fontWeight = FontWeight.Bold)
            TextButton(onClick = browse, contentPadding = PaddingValues(4.dp)) {
                Text(l("View all", "عرض الكل"), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(14.dp))
            }
        }
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val cardWidth = if (products.size == 1) maxWidth.coerceAtMost(384.dp)
                else (maxWidth * .44f).coerceIn(156.dp, 208.dp)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(end = if (products.size == 1) 0.dp else 24.dp, bottom = 8.dp)) {
                items(products.take(10), key = { it.handle }) { product ->
                    val marker = if (BuildConfig.DEBUG && showcaseSlug != null) Modifier.semantics {
                        contentDescription = "home-brand-product:$showcaseSlug:${product.handle}"
                    } else Modifier
                    val scope = rememberCoroutineScope()
                    var adding by remember(product.handle) { mutableStateOf(false) }
                    var feedback by remember(product.handle) { mutableStateOf<String?>(null) }
                    val displayTitle = product.displayTitle(arabic)
                    val wishlisted = product.handle in saved
                    val compare = product.compare
                    val price = product.price
                    val discount = if (compare != null && price != null && compare.signum() > 0 && compare > price)
                        compare.subtract(price).multiply(java.math.BigDecimal(100))
                            .divide(compare, 0, java.math.RoundingMode.HALF_UP).toInt().takeIf { it > 0 }
                        else null
                    val stockColor = if (product.available)
                        Color(if (dark) StorefrontColors.darkSuccess else StorefrontColors.lightSuccess)
                        else colors.error
                    OutlinedCard(Modifier.width(cardWidth).then(marker), shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.outlinedCardColors(containerColor = colors.surface),
                        border = BorderStroke(1.dp, colors.outlineVariant)) {
                        Column {
                            Box(Modifier.fillMaxWidth().aspectRatio(1f)
                                .background(Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage))
                                .clickable { onSelect(product.handle) }) {
                                ShopPhoto(product.photos.firstOrNull(), repository,
                                    Modifier.matchParentSize(), shape = RoundedCornerShape(0.dp),
                                    artwork = Modifier.padding(5.dp), stageColor = Color(if (dark)
                                        StorefrontColors.darkImageStage else StorefrontColors.lightImageStage))
                                if (!product.available) {
                                    Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = .15f)))
                                    Text(l("SOLD OUT", "نفد المخزون"), Modifier.align(Alignment.Center)
                                        .clip(CircleShape).background(colors.error).padding(horizontal = 10.dp, vertical = 4.dp),
                                        color = colors.onError, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                }
                                if (discount != null) Text(l("$discount% OFF", "خصم $discount%"), Modifier.align(Alignment.TopStart)
                                    .padding(6.dp).clip(RoundedCornerShape(8.dp)).background(colors.error)
                                    .padding(horizontal = 7.dp, vertical = 4.dp), color = colors.onError,
                                    fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                Surface(onClick = { toggleSaved(product.handle) },
                                    modifier = Modifier.align(Alignment.TopEnd).padding(8.dp).size(38.dp)
                                        .semantics {
                                            contentDescription = if (wishlisted)
                                                l("Remove $displayTitle from wishlist", "إزالة $displayTitle من المفضّلة")
                                            else l("Save $displayTitle to wishlist", "حفظ $displayTitle في المفضّلة")
                                            stateDescription = if (wishlisted) l("Saved", "محفوظ") else l("Not saved", "غير محفوظ")
                                        },
                                    shape = CircleShape, color = colors.background, border = BorderStroke(1.dp, colors.outlineVariant)) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(if (wishlisted) "♥" else "♡", color = if (wishlisted) colors.primary else colors.onSurfaceVariant, fontSize = 21.sp)
                                    }
                                }
                            }
                            Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(product.brand, Modifier.height(16.dp), color = colors.onSurfaceVariant,
                                    fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(displayTitle, Modifier.fillMaxWidth().height(40.dp)
                                    .clickable { onSelect(product.handle) }, maxLines = 2,
                                    overflow = TextOverflow.Ellipsis, fontSize = 13.sp, lineHeight = 18.sp,
                                    fontWeight = FontWeight.SemiBold)
                                // Match the storefront's flex-wrap price row: preserve both prices on narrow screens.
                                FlowRow(Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(price?.let { productMoney(it, product.currency, arabic) }
                                        ?: l("Price unavailable", "السعر غير متاح"), fontSize = 14.sp,
                                        fontWeight = FontWeight.Medium, color = colors.onSurface)
                                    if (discount != null && compare != null) Text(productMoney(compare, product.currency, arabic),
                                        color = colors.onSurfaceVariant, fontSize = 10.sp,
                                        textDecoration = TextDecoration.LineThrough, maxLines = 1)
                                }
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Spacer(Modifier.size(6.dp).clip(CircleShape).background(stockColor))
                                    Text(if (product.available) l("In stock", "متوفر") else l("Out of stock", "نفد المخزون"),
                                        Modifier.weight(1f), fontSize = 10.sp, color = stockColor,
                                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Surface(onClick = {
                                        adding = true
                                        feedback = null
                                        scope.launch {
                                            try {
                                                feedback = if (addProduct(product.handle)) l("Added to bag", "تمت الإضافة للسلة")
                                                    else l("Could not add", "تعذّرت الإضافة")
                                            } catch (e: CancellationException) { throw e }
                                            catch (_: Exception) { feedback = l("Could not add", "تعذّرت الإضافة") }
                                            finally { adding = false }
                                        }
                                    }, enabled = product.available && price != null && !adding,
                                        modifier = Modifier.size(38.dp).semantics {
                                            contentDescription = l("Add $displayTitle to bag", "إضافة $displayTitle للسلة")
                                        }, shape = CircleShape, color = colors.background,
                                        border = BorderStroke(1.dp, colors.outlineVariant)) {
                                        Box(contentAlignment = Alignment.Center) {
                                            if (adding) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                                            else Text("+", fontSize = 20.sp, color = if (product.available && price != null) colors.primary else colors.onSurfaceVariant)
                                        }
                                    }
                                }
                                feedback?.let { Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                                    fontSize = 10.sp, color = colors.onSurfaceVariant) }
                            }
                        }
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
