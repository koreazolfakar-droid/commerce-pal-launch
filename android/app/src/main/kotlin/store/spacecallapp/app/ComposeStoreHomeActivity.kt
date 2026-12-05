package store.spacecallapp.app

import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.runtime.key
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
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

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
        val links = StorefrontScreenLinks(this, preference)
        setContent {
            var cartCount by rememberSaveable { mutableIntStateOf(cart.read().sumOf { it.quantity }) }
            var savedHandles by remember { mutableStateOf(wishlist.handles()) }
            LifecycleResumeEffect(Unit) {
                savedHandles = wishlist.handles()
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
                        savedHandles = savedHandles,
                        toggleSaved = { handle -> savedHandles = wishlist.set(handle, handle !in savedHandles) },
                        loadQuickAdd = { handle -> withContext(Dispatchers.IO) {
                            AndroidProductDetail.load(NativeCatalog(), handle)
                        } },
                        addQuickItem = { product, variant ->
                            cart.add(product.handle, variant, 1).also { added ->
                                if (added) cartCount = cart.read().sumOf { it.quantity }
                            }
                        },
                        openCart = { startActivity(Intent(this, AndroidCartActivity::class.java)) },
                        openDirectory = links::directory, openChat = links::chat, links = links,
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
    onWeb: (String) -> Unit, openDirectory: (Directory) -> Unit, openChat: () -> Unit, links: StorefrontScreenLinks,
    savedHandles: Set<String>, toggleSaved: (String) -> Unit,
    loadQuickAdd: suspend (String) -> AndroidProductDetail?, addQuickItem: (NativeProduct, ProductVariant) -> Boolean) {
    fun l(en: String, ar: String) = if (arabic) ar else en
    var menu by rememberSaveable { mutableStateOf(false) }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    val scroll = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val snackbars = remember { SnackbarHostState() }
    var pendingQuickAdd by remember { mutableStateOf<String?>(null) }
    var preview by remember { mutableStateOf<NativeProduct?>(null) }
    fun quickAdd(product: NativeProduct) {
        if (pendingQuickAdd != null || !product.available || (product.price?.signum() ?: 0) <= 0) return
        pendingQuickAdd = product.handle
        scope.launch {
            val outcome = try {
                val detail = loadQuickAdd(product.handle)
                val variant = resolveHomeQuickAdd(product, detail)
                when {
                    detail == null -> l("Product unavailable. Refresh and try again.", "المنتج غير متاح. حدّث الصفحة وحاول مجددًا.")
                    variant == null -> {
                        onBrowse("product", product.handle, "")
                        null
                    }
                    !addQuickItem(product, variant) -> l("Could not add more. Check your cart.", "تعذّرت إضافة المزيد. راجع السلّة.")
                    else -> ""
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { l("Could not check the product. Try again.", "تعذّر التحقّق من المنتج. حاول مجددًا.") }
            finally { pendingQuickAdd = null }
            when {
                outcome == "" -> if (snackbars.showSnackbar(
                        l("Added to cart", "تمّت الإضافة إلى السلّة"), l("View cart", "عرض السلّة"),
                        duration = SnackbarDuration.Short,
                    ) == SnackbarResult.ActionPerformed) openCart()
                outcome != null -> snackbars.showSnackbar(outcome, duration = SnackbarDuration.Short)
            }
        }
    }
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
    preview?.let { product ->
        HomeQuickPreview(product, repository, arabic, dark, dismiss = { preview = null },
            open = { preview = null; onBrowse("product", product.handle, "") },
            add = { preview = null; quickAdd(product) })
    }
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
        snackbarHost = { SnackbarHost(snackbars) },
        floatingActionButton = { SupportChatLauncher(ar = arabic, open = openChat) },
        bottomBar = {
            StoreBottomNav(arabic, cartCount, { scope.launch { scroll.scrollToItem(0) } },
                { searchOpen = true }, openCart, openOrders)
        }
    ) { padding ->
        PullToRefreshBox(isRefreshing = state.refreshing, onRefresh = onRefresh,
            modifier = Modifier.padding(padding).statusBarsPadding().fillMaxSize()) {
            LazyColumn(state = scroll, contentPadding = PaddingValues(start = 14.dp, end = 14.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(28.dp)) {
                item(key = "home-header-and-search") {
                    Column {
                        StoreHeader(brand = chrome.storeName, arabic = arabic, dark = dark, onTheme = onTheme,
                            onAccount = openAccount, onSearch = { searchOpen = true },
                            onLocale = onLocale, onBrowse = { onBrowse("shop", "", "") },
                            onWishlist = { onWeb("/wishlist") }, onDeals = { onWeb("/shop?availability=on-sale") },
                            onSupport = { onWeb("/help") }, menuOpen = menu, onMenu = { menu = it },
                            onLocation = openLocation, onHome = { scope.launch { scroll.scrollToItem(0) } },
                            showSearch = false, inHomeFeed = true, onDirectory = openDirectory, onOrders = openOrders, drawerRefresh = onRefresh,
                            drawerCategories = chrome.categories.orEmpty().take(5).map { item ->
                                DrawerLink(item.title(arabic), R.drawable.ic_store_bag) { category(item) }
                            }, drawerBrands = chrome.brands.take(5).map { item ->
                                DrawerLink(item.title(arabic), R.drawable.ic_store_warranty) {
                                    onBrowse("cmsBrand", item.id, item.title(arabic))
                                }
                            }, onChat = openChat)
                        StoreSearchRows(arabic, onLocation = openLocation, onSearch = { searchOpen = true }, inHomeFeed = true)
                    }
                }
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
                                StorefrontFeedback(R.drawable.ic_store_bag,
                                    l("Could not load products right now.", "تعذّر تحميل المنتجات حاليًا."),
                                    actionLabel = l("Try again", "جرّب من جديد"), action = onRefresh)
                            }
                            if (state.sections.bestSellers.isNotEmpty()) item(key = "best") {
                                ProductRail(title(key, l("Best sellers", "الأكثر مبيعًا")), state.sections.bestSellers,
                                    repository, arabic, dark, pendingQuickAdd = pendingQuickAdd, onQuickAdd = ::quickAdd,
                                    savedHandles = savedHandles, toggleSaved = toggleSaved, onPreview = { preview = it }) {
                                    onBrowse("product", it, "")
                                }
                            }
                            if (state.sections.deals.isNotEmpty()) item(key = "deals") {
                                ProductRail(l("Today's Deals", "عروض اليوم"), state.sections.deals,
                                    repository, arabic, dark, pendingQuickAdd = pendingQuickAdd, onQuickAdd = ::quickAdd,
                                    savedHandles = savedHandles, toggleSaved = toggleSaved, onPreview = { preview = it }) {
                                    onBrowse("product", it, "")
                                }
                            }
                            if (state.sections.newArrivals.isNotEmpty()) item(key = "recent") {
                                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                    HomeRailHeader(l("New arrivals", "وصل حديثًا"),
                                        l("The latest additions to Space Call", "أحدث الإضافات إلى Space Call"),
                                        arabic, actionAtEnd = true, browse = { onWeb("/shop?sort=newest") })
                                    ProductRail(null, state.sections.newArrivals,
                                        repository, arabic, dark, pendingQuickAdd = pendingQuickAdd, onQuickAdd = ::quickAdd,
                                        savedHandles = savedHandles, toggleSaved = toggleSaved, onPreview = { preview = it }) {
                                        onBrowse("product", it, "")
                                    }
                                }
                            }
                            if (!state.refreshing || state.sections.newArrivals.isNotEmpty()) {
                                items(chrome.brandShowcases, key = { "brand-showcase-" + it.brand.id }) { showcase ->
                                    BrandShowcaseRail(showcase, repository, arabic, dark, reserved, pendingQuickAdd, ::quickAdd,
                                        savedHandles, toggleSaved, { preview = it },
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
                item(key = "store-footer") { HomeStoreFooter(arabic, openDirectory, onWeb) }
            }
        }
    }
    if (searchOpen) StoreSearchOverlay(arabic, links, { searchOpen = false })
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun HomeStoreFooter(ar: Boolean, directory: (Directory) -> Unit, open: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    fun l(en: String, arabic: String) = if (ar) arabic else en
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        HorizontalDivider(color = colors.outlineVariant)
        Text(l("Shop", "المتجر"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        androidx.compose.foundation.layout.FlowRow {
            TextButton(onClick = { open("/shop") }) { Text(l("All products", "كل المنتجات")) }
            TextButton(onClick = { directory(Directory.Categories) }) { Text(l("Categories", "التصنيفات")) }
            TextButton(onClick = { directory(Directory.Brands) }) { Text(l("Brands", "العلامات التجارية")) }
            TextButton(onClick = { directory(Directory.Collections) }) { Text(l("Collections", "المجموعات")) }
        }
        Text(l("Support", "الدعم"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        val support = listOf("help" to l("Help & Support", "المساعدة والدعم"),
            "contact" to l("Contact us", "تواصل معنا"), "shipping" to l("Shipping", "الشحن"),
            "returns" to l("Returns", "الإرجاع"), "warranty" to l("Warranty", "الضمان"),
            "faq" to l("FAQ", "الأسئلة الشائعة"))
        androidx.compose.foundation.layout.FlowRow {
            support.forEach { (path, title) -> TextButton(onClick = { open("/$path") }) { Text(title) } }
        }
        Text(l("Company", "الشركة"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        androidx.compose.foundation.layout.FlowRow {
            TextButton(onClick = { open("/about") }) { Text(l("About", "من نحن")) }
            TextButton(onClick = { open("/privacy") }) { Text(l("Privacy", "الخصوصية")) }
            TextButton(onClick = { open("/terms") }) { Text(l("Terms", "الشروط")) }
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
private fun BrandShowcaseRail(showcase: HomeBrandShowcase, repository: HomeRepository, ar: Boolean, dark: Boolean,
    reserved: Set<String>, pendingQuickAdd: String?, onQuickAdd: (NativeProduct) -> Unit,
    savedHandles: Set<String>, toggleSaved: (String) -> Unit, onPreview: (NativeProduct) -> Unit,
    browse: () -> Unit, openProduct: (String) -> Unit) {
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
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            HomeRailHeader(title, subtitle, ar, actionAtEnd = false, browse = browse)
            if (products != null) ProductRail(null, products, repository, ar, dark, showcase.brand.slug,
                pendingQuickAdd, onQuickAdd, savedHandles, toggleSaved, onPreview, openProduct)
            else OutlinedButton(onClick = { retry++ }) {
                Text(if (ar) "أعد تحميل المنتجات" else "Retry products")
            }
        }
    }
}

@Composable
private fun HomeRailHeader(title: String, subtitle: String, ar: Boolean, actionAtEnd: Boolean, browse: () -> Unit) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, if (actionAtEnd) Modifier.weight(1f).semantics { heading() } else
                Modifier.weight(1f, fill = false).semantics { heading() },
                style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold,
                maxLines = 2, overflow = TextOverflow.Ellipsis)
            TextButton(onClick = browse, contentPadding = PaddingValues(horizontal = 6.dp, vertical = 3.dp)) {
                Text(if (ar) "عرض الكل" else "View all", fontWeight = FontWeight.Bold,
                    style = MaterialTheme.typography.labelMedium)
                Spacer(Modifier.width(4.dp))
                Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(14.dp))
            }
        }
        Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun ProductRail(title: String?, products: List<NativeProduct>, repository: HomeRepository,
    arabic: Boolean, dark: Boolean, showcaseSlug: String? = null,
    pendingQuickAdd: String?, onQuickAdd: (NativeProduct) -> Unit,
    savedHandles: Set<String>, toggleSaved: (String) -> Unit, onPreview: (NativeProduct) -> Unit,
    onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (title != null) Text(title, Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            // Match the mobile rail's clamp(156px, 44cqw, 208px), with a third-card peek.
            val cardWidth = if (products.size == 1) maxWidth.coerceAtMost(384.dp)
                else (maxWidth * 0.44f).coerceIn(156.dp, 208.dp).coerceAtMost(maxWidth)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 2.dp)) {
                items(products, key = { it.handle }) { product ->
                    val colors = MaterialTheme.colorScheme
                    val name = product.displayTitle(arabic)
                    val saved = product.handle in savedHandles
                    val marker = if (BuildConfig.DEBUG) Modifier.semantics {
                        contentDescription = if (showcaseSlug == null) "home-product:${product.handle}"
                        else "home-brand-product:$showcaseSlug:${product.handle}"
                    } else Modifier
                    val adding = pendingQuickAdd == product.handle
                    val purchasable = product.available && (product.price?.signum() ?: 0) > 0
                    Card(modifier = Modifier.width(cardWidth), shape = RoundedCornerShape(14.dp),
                        colors = CardDefaults.cardColors(containerColor = colors.surface),
                        border = BorderStroke(1.dp, colors.outline.copy(alpha = .75f)),
                        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)) {
                        // Keep the image/title link, favourite, preview and cart as distinct targets.
                        Box(Modifier.fillMaxWidth().aspectRatio(1f)) {
                            val stage = Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage)
                            Box(Modifier.matchParentSize().then(marker).clickable { onSelect(product.handle) }) {
                                val art = Modifier.padding((cardWidth - 2.dp) * 0.03f)
                                    .then(if (product.available) Modifier else Modifier.blur(2.dp).alpha(.7f))
                                ShopPhoto(product.photos.firstOrNull(), repository, Modifier.fillMaxSize(),
                                    crop = false, shape = RectangleShape, artwork = art, stageColor = stage)
                                if (!product.available) {
                                    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .15f)))
                                    Text(if (arabic) "نفد المخزون" else "SOLD OUT",
                                        Modifier.align(Alignment.Center).background(Color(0xFFD90A16), CircleShape)
                                            .padding(horizontal = 10.dp, vertical = 5.dp),
                                        color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.ExtraBold)
                                }
                            }
                            HomeCardAction(if (saved) R.drawable.ic_store_heart_filled else R.drawable.ic_store_heart,
                                if (arabic) (if (saved) "إزالة من المفضلة: $name" else "حفظ في المفضلة: $name")
                                else (if (saved) "Remove from wishlist: $name" else "Save to wishlist: $name"),
                                Modifier.align(Alignment.TopEnd).padding(top = 2.dp, end = 2.dp),
                                diameter = 38, iconSize = 17, tint = if (saved) colors.primary else colors.onSurfaceVariant,
                                onClick = { toggleSaved(product.handle) })
                            product.discountPercent()?.let { discount ->
                                Text("-$discount%", Modifier.align(Alignment.TopStart).padding(6.dp)
                                    .background(colors.error, RoundedCornerShape(6.dp))
                                    .padding(horizontal = 5.dp, vertical = 3.dp),
                                    color = colors.onError, style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold)
                            }
                            HomeCardAction(R.drawable.ic_store_eye, if (arabic) "معاينة $name" else "Quick view $name",
                                Modifier.align(Alignment.BottomStart).padding(start = 2.dp, bottom = 2.dp),
                                diameter = 24, iconSize = 13, tint = colors.onSurface, onClick = { onPreview(product) })
                        }
                        HorizontalDivider(color = colors.outline)
                        Column(Modifier.padding(start = 10.dp, end = 7.dp, top = 9.dp, bottom = 3.dp)) {
                            HomeMarketCardCopy(product, arabic, onSelect = { onSelect(product.handle) })
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                val stockColor = if (product.available) colors.tertiary else colors.error
                                val stock = if (product.available) { if (arabic) "متوفر" else "In stock" }
                                    else { if (arabic) "نفد المخزون" else "Out of stock" }
                                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    Box(Modifier.size(6.dp).background(stockColor, CircleShape))
                                    Text(stock, style = MaterialTheme.typography.labelSmall, color = stockColor,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                                HomeCardAction(R.drawable.ic_store_plus,
                                    if (arabic) "أضف $name إلى السلة" else "Add $name to cart",
                                    diameter = 38, iconSize = 16, tint = colors.primary,
                                    enabled = purchasable && pendingQuickAdd == null, busy = adding,
                                    onClick = { onQuickAdd(product) })
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeCardAction(icon: Int, label: String, modifier: Modifier = Modifier, diameter: Int, iconSize: Int,
    tint: Color, enabled: Boolean = true, busy: Boolean = false, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Box(modifier.size(48.dp).clip(CircleShape).clickable(enabled = enabled,
        role = androidx.compose.ui.semantics.Role.Button, onClick = onClick)
        .semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
        Box(Modifier.size(diameter.dp).alpha(if (enabled || busy) 1f else .42f)
            .background(colors.background, CircleShape).border(1.dp, colors.outline.copy(alpha = .7f), CircleShape),
            contentAlignment = Alignment.Center) {
            if (busy) CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp)
            else Icon(painterResource(icon), null, Modifier.size(iconSize.dp), tint = tint)
        }
    }
}

@Composable
private fun HomeMarketCardCopy(product: NativeProduct, ar: Boolean, onSelect: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    val oldPrice = product.compare?.takeIf { product.discountPercent() != null }
    Column(Modifier.fillMaxWidth().clickable(onClick = onSelect), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(product.brand.ifBlank { " " }, style = type.labelSmall,
            color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(product.displayTitle(ar), style = type.bodyMedium, lineHeight = 18.sp,
            minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
        Text(product.variantSummary.ifBlank { " " }, style = type.labelSmall,
            color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(product.price?.let { productMoney(it, product.currency, ar) }
                ?: if (ar) "السعر غير متاح" else "Price unavailable",
                color = colors.onSurface, style = type.bodyMedium, fontWeight = FontWeight.Medium, maxLines = 1)
            if (oldPrice != null) Text(productMoney(oldPrice, product.currency, ar), style = type.labelSmall,
                color = colors.onSurfaceVariant, textDecoration = TextDecoration.LineThrough, maxLines = 1)
        }
    }
}

@Composable
private fun HomeQuickPreview(product: NativeProduct, repository: HomeRepository, ar: Boolean, dark: Boolean,
    dismiss: () -> Unit, open: () -> Unit, add: () -> Unit) {
    AlertDialog(onDismissRequest = dismiss,
        title = { Text(product.displayTitle(ar), maxLines = 3, overflow = TextOverflow.Ellipsis) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ShopPhoto(product.photos.firstOrNull(), repository, Modifier.fillMaxWidth().height(156.dp),
                    stageColor = Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage))
                if (product.variantSummary.isNotBlank()) Text(product.variantSummary)
                product.price?.let { Text(productMoney(it, product.currency, ar), fontWeight = FontWeight.Bold) }
            }
        },
        confirmButton = { TextButton(onClick = open) { Text(if (ar) "التفاصيل" else "Full details") } },
        dismissButton = {
            if (product.available && (product.price?.signum() ?: 0) > 0)
                TextButton(onClick = add) { Text(if (ar) "أضف إلى السلة" else "Add to cart") }
            else TextButton(onClick = dismiss) { Text(if (ar) "إغلاق" else "Close") }
        })
}

@Composable
internal fun HomeProductCopy(product: NativeProduct, ar: Boolean, hasDiscounts: Boolean) {
    val colors = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    val stockColor = if (product.available) colors.tertiary else colors.error
    val stock = if (product.available) { if (ar) "متوفر" else "In stock" }
        else { if (ar) "نفد المخزون" else "Out of stock" }
    val oldPrice = product.compare?.takeIf { product.discountPercent() != null }
    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(product.brand.ifBlank { "\u00A0" }, style = type.labelSmall,
            color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(product.displayTitle(ar), style = type.bodyMedium, lineHeight = 18.sp,
            minLines = 2, maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold)
        Text(product.price?.let { productMoney(it, product.currency, ar) }
            ?: if (ar) "السعر غير متاح" else "Price unavailable",
            color = if (product.price != null) colors.primary else colors.onSurfaceVariant,
            style = type.titleMedium, fontWeight = FontWeight.ExtraBold)
        // A genuine compare-at quote gets a slot on every card in this rail so stock labels line up.
        if (hasDiscounts) Text(oldPrice?.let { productMoney(it, product.currency, ar) } ?: "\u00A0",
            style = type.labelSmall, color = colors.onSurfaceVariant,
            textDecoration = if (oldPrice != null) TextDecoration.LineThrough else TextDecoration.None)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Box(Modifier.size(6.dp).background(stockColor, CircleShape))
            Text(stock, style = type.labelSmall, color = colors.onSurfaceVariant)
        }
    }
}

@Composable
internal fun ShopPhoto(url: String?, repository: HomeRepository, modifier: Modifier,
    crop: Boolean = false, shape: Shape = RoundedCornerShape(12.dp),
    alignment: Alignment = Alignment.Center, artwork: Modifier = Modifier,
    stageColor: Color = MaterialTheme.colorScheme.surfaceVariant) {
    val image = key(url, repository) {
        val cached = remember { url?.let(repository::cachedImage)?.asImageBitmap() }
        val bitmap by produceState<ImageBitmap?>(cached) {
            if (value == null && !url.isNullOrEmpty()) {
                try { value = repository.image(url)?.asImageBitmap() }
                catch (cancelled: CancellationException) { throw cancelled }
                catch (_: Exception) { /* Keep placeholder. */ }
            }
        }
        bitmap
    }
    Box(modifier.clip(shape).background(stageColor)) {
        if (image != null) Image(image, null, Modifier.matchParentSize().then(artwork),
            alignment = alignment, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit)
    }
}
