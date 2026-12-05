package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.style.LineBreak
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.math.BigDecimal
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

internal data class ProductCategory(val id: String, val name: String, val arabic: String) {
    fun title(ar: Boolean) = if (ar) arabic.ifBlank { name } else name
}

internal data class AndroidProductDetail(val id: String, val product: NativeProduct, val variants: List<ProductVariant>,
    val category: ProductCategory?, val specifications: Map<String, String>, val brandId: String? = null) {
    companion object {
        fun load(catalog: NativeCatalog, handle: String): AndroidProductDetail? {
            val row = catalog.productDetail(handle) ?: return null
            val productId = row.optString("id").takeIf(NativeCatalog::validCategoryId) ?: return null
            val product = NativeCatalog.parse(row) ?: return null
            val items = row.optJSONArray("variants")
            val canonical = linkedMapOf<String, String>()
            val variants = buildList {
                for (i in 0 until (items?.length() ?: 0)) {
                    val item = items?.optJSONObject(i) ?: continue
                    val price = NativeCatalog.money(item, "price") ?: continue
                    val id = item.optString("id")
                    if (!item.optBoolean("is_active") || !NativeCatalog.validCategoryId(id)) continue
                    val options = item.optJSONObject("options")
                    val selected = linkedMapOf<String, String>()
                    options?.keys()?.forEach { raw ->
                        val display = raw.trim().replace(Regex("\\s+"), " ").take(80)
                        val value = options.opt(raw)
                        if (display.isNotBlank() && (value is String || value is Number || value is Boolean)) {
                            val key = canonical.getOrPut(display.lowercase(Locale.ROOT)) { display }
                            val clean = value.toString().trim().take(120)
                            if (clean.isNotEmpty()) selected[key] = clean
                        }
                    }
                    add(ProductVariant(id, item.string("title"), price, NativeCatalog.money(item, "compare_at_price"),
                        item.optInt("stock_quantity"), item.optBoolean("track_inventory", true),
                        item.optBoolean("allow_backorder"), selected,
                        item.string("image_url").takeIf(NativeCatalog::allowedPhoto).orEmpty()))
                }
            }.distinctBy { it.id }
            val category = row.optJSONObject("category")?.let {
                val id = it.string("id")
                val name = it.string("name").take(100)
                if (NativeCatalog.validCategoryId(id) && name.isNotBlank()) ProductCategory(id, name,
                    it.string("name_ar").take(100)) else null
            }
            val brand = row.optJSONObject("brand_meta")
            val brandId = brand?.takeIf { it.optBoolean("is_visible") }?.string("id")?.takeIf(NativeCatalog::validCategoryId)
            return AndroidProductDetail(productId, product, variants, category, readProductSpecifications(row), brandId)
        }
        private fun JSONObject.string(key: String) = if (isNull(key)) "" else optString(key, "").trim()
    }
}

private sealed interface DetailState {
    data object Loading : DetailState
    data object Missing : DetailState
    data object Failure : DetailState
    data class Ready(val detail: AndroidProductDetail) : DetailState
}

class AndroidProductActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val handle = intent.getStringExtra("productHandle")
        if (!NativeProduct.safeHandle(handle)) {
            finish()
            return
        }
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val arabic = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val catalog = NativeCatalog()
        val viewPrefs = getSharedPreferences("space-call-shop-view", MODE_PRIVATE)
        val images = PublicHomeRepository(catalog)
        val cart = NativeCartStore(this)
        val wishlist = NativeWishlist(this)
        val links = StorefrontScreenLinks(this, prefs)
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            var cartCount by remember { mutableIntStateOf(cart.read().sumOf(CartLine::quantity)) }
            var saved by remember { mutableStateOf(handle in wishlist.handles()) }
            LifecycleResumeEffect(Unit) {
                cartCount = cart.read().sumOf(CartLine::quantity)
                saved = handle in wishlist.handles()
                onPauseOrDispose { }
            }
            var attempt by rememberSaveable { mutableIntStateOf(0) }
            val state by produceState<DetailState>(DetailState.Loading, attempt) {
                value = DetailState.Loading
                value = try {
                    withContext(Dispatchers.IO) { AndroidProductDetail.load(catalog, handle!!) }
                        ?.let { DetailState.Ready(it) } ?: DetailState.Missing
                } catch (e: CancellationException) { throw e }
                catch (_: Exception) { DetailState.Failure }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(arabic, dark) {
                    StorefrontScreenChrome(arabic, dark, links, null, cartCount, showSearch = false) { insets ->
                        var columns by remember { mutableStateOf(ShopColumnMode.fromKey(viewPrefs.getString("shop-catalog-columns", ""))) }
                        LifecycleResumeEffect(Unit) {
                            columns = ShopColumnMode.fromKey(viewPrefs.getString("shop-catalog-columns", ""))
                            onPauseOrDispose { }
                        }
                        ProductDetailScreen(state, catalog, images, arabic, dark, { attempt++ },
                            columns = columns, setColumns = {
                                columns = it
                                viewPrefs.edit().putString("shop-catalog-columns", it.key).apply()
                            }, openProduct = links::product, openBrand = links::brand,
                            add = { product, variant, quantity ->
                                cart.add(product, variant, quantity).also {
                                    cartCount = cart.read().sumOf(CartLine::quantity)
                                }
                            },
                            inCart = { variant -> cart.read().any { it.variantId == variant.id && it.quantity >= variant.maxQuantity } },
                            openCart = links::cart, openCheckout = links::checkout, openHome = links::home,
                            openChat = links::chat,
                            askProduct = { detail, variant ->
                                startActivity(Intent(this@AndroidProductActivity, AndroidSupportChatActivity::class.java)
                                    .putExtra("inquiryProductId", detail.id).putExtra("inquiryVariantId", variant?.id)
                                    .putExtra("inquiryTitle", detail.product.displayTitle(arabic)))
                            },
                            openShop = links::shop, openCategory = links::category, saved = saved,
                            toggleSaved = { saved = handle in wishlist.set(handle!!, !saved) },
                            modifier = Modifier.padding(insets)) {
                            val action = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, "https://www.spacecallapp.store/product/$handle")
                            startActivity(Intent.createChooser(action, if (arabic) "شارك المنتج" else "Share product"))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProductDetailScreen(state: DetailState, catalog: NativeCatalog, images: HomeRepository, ar: Boolean, dark: Boolean,
    retry: () -> Unit, add: (String, ProductVariant, Int) -> Boolean, inCart: (ProductVariant) -> Boolean,
    openCart: () -> Unit, openCheckout: () -> Unit, openHome: () -> Unit, openShop: () -> Unit,
    openChat: () -> Unit,
    columns: ShopColumnMode, setColumns: (ShopColumnMode) -> Unit,
    openProduct: (String) -> Unit, openBrand: (String, String) -> Unit,
    openCategory: (String, String) -> Unit, saved: Boolean, toggleSaved: () -> Unit,
    askProduct: (AndroidProductDetail, ProductVariant?) -> Unit,
    modifier: Modifier = Modifier, share: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    if (state !is DetailState.Ready) {
        Column(modifier.fillMaxSize().padding(16.dp).verticalScroll(rememberScrollState())) {
            when (state) {
                DetailState.Loading -> StorefrontLoading(l("Loading product…", "عم نحمّل المنتج…"))
                DetailState.Missing -> StorefrontFeedback(R.drawable.ic_store_bag,
                    l("This product is unavailable.", "المنتج غير متوفّر."),
                    actionLabel = l("Browse products", "تصفّح المنتجات"), action = openShop)
                DetailState.Failure -> StorefrontFeedback(R.drawable.ic_store_bag,
                    l("Could not load the product.", "تعذّر تحميل المنتج."),
                    actionLabel = l("Try again", "جرّب من جديد"), action = retry)
                is DetailState.Ready -> Unit
            }
        }
        return
    }
    val detail = state.detail
    val product = detail.product
    var id by rememberSaveable(product.handle) { mutableStateOf(VariantPicker.primary(detail.variants)?.id) }
    val selected = detail.variants.firstOrNull { it.id == id } ?: VariantPicker.primary(detail.variants)
    val photos = (listOfNotNull(selected?.image?.takeIf(String::isNotBlank)) + product.photos).distinct()
    val max = selected?.maxQuantity ?: 0
    var quantity by rememberSaveable(product.handle, selected?.id) { mutableIntStateOf(1) }
    var added by rememberSaveable(product.handle, selected?.id) { mutableStateOf<Boolean?>(null) }
    val effectiveQuantity = quantity.coerceIn(1, max.coerceAtLeast(1))
    val purchaseOptions = remember(product.handle) { BringIntoViewRequester() }
    val purchaseScope = rememberCoroutineScope()
    val optionSummary = selected?.options.orEmpty().values.filter(VariantPicker::visibleOption).joinToString(" · ")

    Column(modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)
            .padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Column {
                ProductBreadcrumb(product.displayTitle(ar), detail.category, ar, openHome, openShop, openCategory)
                key(product.handle, selected?.image) { ProductGallery(photos, images, ar, dark) }
            }
            val description = product.displayDescription(ar).trim()
            val specs = linkedMapOf<String, String>().apply {
                putAll(detail.specifications)
                selected?.options?.forEach { (name, value) ->
                    if (VariantPicker.visibleOption(value)) putIfAbsent(name, value)
                }
                if (product.type.isNotBlank()) putIfAbsent(l("Product type", "نوع المنتج"), product.type)
                if (product.brand.isNotBlank()) putIfAbsent(l("Brand", "العلامة التجارية"), product.brand)
            }
            val optionNames = detail.variants.asSequence().flatMap { variant ->
                variant.options.asSequence().filter { VariantPicker.visibleOption(it.value) }.map { it.key }
            }.toSet()
            val highlights = remember(specs, product.title, optionNames) {
                ProductHighlights.from(specs, product.title, optionNames)
            }
            val specsRequester = remember(product.handle) { BringIntoViewRequester() }
            var specsOpen by rememberSaveable(product.handle) { mutableStateOf(description.isBlank()) }
            val scope = rememberCoroutineScope()
            ProductPurchaseCard(detail, selected, ar, saved, toggleSaved, { id = it.id }, effectiveQuantity,
                { quantity = it }, share, catalog, Modifier.bringIntoViewRequester(purchaseOptions),
                if (specs.isEmpty()) null else {
                    {
                        specsOpen = true
                        scope.launch { specsRequester.bringIntoView() }
                    }
                }, openNativeInquiry = { askProduct(detail, selected) })
            ProductKeyFeatures(highlights, ar)
            ProductInformationCard(product.handle, description, specs, ar, specsOpen, { specsOpen = it }, specsRequester)
            ProductSuggestionsContent(detail, catalog, images, ar, dark, columns, setColumns,
                openCategory, openBrand, openProduct)
        }
        ProductPurchaseBar(ar, selected, effectiveQuantity, product.currency, optionSummary, added, openCart, openChat,
            showOptions = { purchaseScope.launch { purchaseOptions.bringIntoView() } },
            onAdd = { variant ->
            added = add(product.handle, variant, effectiveQuantity)
        }, onBuy = { variant ->
            if (inCart(variant) || add(product.handle, variant, effectiveQuantity)) openCheckout()
            else added = false
        })
    }
}

@Composable
private fun ProductPurchaseBar(ar: Boolean, variant: ProductVariant?, quantity: Int, currency: String,
    optionSummary: String, added: Boolean?, openCart: () -> Unit, openChat: () -> Unit, showOptions: () -> Unit, onAdd: (ProductVariant) -> Unit, onBuy: (ProductVariant) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val ready = variant != null && variant.maxQuantity >= quantity
    val colors = MaterialTheme.colorScheme
    StorefrontActionPanel {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val compact = maxWidth < 328.dp || LocalDensity.current.fontScale >= 1.25f
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (ready && variant != null) {
                    Text(productMoney(variant.price, currency, ar), Modifier.weight(1f),
                        color = colors.onSurface, style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold)
                    if (optionSummary.isNotEmpty() || quantity > 1) {
                        val selection = listOf(optionSummary, "×$quantity".takeIf { quantity > 1 }.orEmpty())
                            .filter(String::isNotEmpty).joinToString(" · ")
                        TextButton(onClick = showOptions,
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp).semantics {
                                if (compact) contentDescription = l("Edit options", "تعديل الخيارات") + ": " + selection
                            }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                            Text(if (compact) l("Edit options", "تعديل الخيارات") else selection,
                                maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
                        }
                    }
                } else {
                    Spacer(Modifier.weight(1f))
                }
                FilledTonalIconButton(onClick = openChat, modifier = Modifier.size(48.dp),
                    colors = IconButtonDefaults.filledTonalIconButtonColors(
                        containerColor = colors.primaryContainer, contentColor = colors.onPrimaryContainer)) {
                    Icon(painterResource(R.drawable.ic_store_chat), l("Customer support chat", "محادثة دعم العملاء"),
                        Modifier.size(22.dp))
                }
            }
        }
        if (added != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(if (added) l("Added to your bag", "انضاف إلى سلّتك")
                    else l("Could not add more of this option.", "ما أمكن إضافة كمية أكبر لهيدا الخيار."),
                    Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
                    color = if (added) colors.tertiary else colors.error, style = MaterialTheme.typography.bodySmall)
                if (added) TextButton(onClick = openCart) { Text(l("View bag", "عرض السلة")) }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { variant?.let(onAdd) }, enabled = ready,
                shape = MaterialTheme.shapes.medium,
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
                modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                Icon(painterResource(R.drawable.ic_store_bag), null, Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(if (ready) l("Add to cart", "أضف إلى السلة") else l("Sold out", "نفد المخزون"),
                    textAlign = TextAlign.Center)
            }
            OutlinedButton(onClick = { variant?.let(onBuy) }, enabled = ready,
                shape = MaterialTheme.shapes.medium,
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
                modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                Icon(painterResource(R.drawable.ic_store_bolt), null, Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(l("Buy now", "اشترِ الآن"), textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun ProductBreadcrumb(title: String, category: ProductCategory?, ar: Boolean,
    openHome: () -> Unit, openShop: () -> Unit, openCategory: (String, String) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Crumb(if (ar) "الرئيسية" else "Home", openHome)
        CrumbSeparator()
        Crumb(if (ar) "المتجر" else "Shop", openShop)
        category?.let {
            CrumbSeparator()
            val label = it.title(ar)
            Crumb(label, { openCategory(it.id, label) }, Modifier.widthIn(max = 80.dp))
        }
        CrumbSeparator()
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.labelMedium,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun Crumb(label: String, click: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.heightIn(min = 48.dp).clickable(role = Role.Button, onClick = click),
        contentAlignment = Alignment.CenterStart) {
        Text(label, style = MaterialTheme.typography.labelMedium, maxLines = 1,
            overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun CrumbSeparator() {
    Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(14.dp),
        tint = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun GalleryCounter(index: Int, total: Int, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Surface(modifier, shape = RoundedCornerShape(8.dp), tonalElevation = 0.dp, shadowElevation = 1.dp,
        color = colors.background, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Text("$index / $total", Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
            style = MaterialTheme.typography.labelSmall.copy(textDirection = TextDirection.Ltr),
            fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun ProductGallery(photos: List<String>, images: HomeRepository, ar: Boolean, dark: Boolean) {
    val colors = MaterialTheme.colorScheme
    val imageStage = Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage)
    val pager = rememberPagerState { photos.size.coerceAtLeast(1) }
    val selectedIndex = pager.currentPage
    val current = photos.getOrNull(selectedIndex)
    val scope = rememberCoroutineScope()
    var enlarged by rememberSaveable { mutableStateOf(false) }
    val frame = RoundedCornerShape(16.dp)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(Modifier.fillMaxWidth().aspectRatio(4f / 3f), shape = frame, color = imageStage,
            border = BorderStroke(1.dp, colors.outlineVariant)) {
            Box {
                HorizontalPager(pager, Modifier.matchParentSize(), userScrollEnabled = photos.size > 1) { index ->
                    ShopPhoto(photos.getOrNull(index), images, Modifier.fillMaxSize(), shape = frame,
                        artwork = Modifier.padding(8.dp), stageColor = imageStage)
                }
                if (selectedIndex >= 0 && photos.size > 1) {
                    GalleryCounter(selectedIndex + 1, photos.size, Modifier.align(Alignment.TopEnd).padding(12.dp))
                }
                if (current != null) Surface(Modifier.align(Alignment.BottomEnd).padding(12.dp),
                    shape = RoundedCornerShape(14.dp), shadowElevation = 2.dp,
                    border = BorderStroke(1.dp, colors.outlineVariant)) {
                    IconButton(onClick = { enlarged = true }) {
                        Icon(painterResource(R.drawable.ic_store_expand),
                            if (ar) "تكبير صورة المنتج" else "Enlarge product image", Modifier.size(20.dp))
                    }
                }
            }
        }
        if (photos.size > 1) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            itemsIndexed(photos) { index, url ->
                val isSelected = url == current
                Surface(onClick = { scope.launch { pager.scrollToPage(index) } }, modifier = Modifier.size(56.dp)
                    .semantics { contentDescription = if (ar) "صورة المنتج ${index + 1}" else "Product image ${index + 1}" },
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(if (isSelected) 2.dp else 1.dp,
                        if (isSelected) colors.primary else colors.outlineVariant)) {
                    ShopPhoto(url, images, Modifier.fillMaxSize(), artwork = Modifier.padding(4.dp), stageColor = imageStage)
                }
            }
        }
    }
    if (enlarged && current != null) Dialog(onDismissRequest = { enlarged = false }) {
        Surface(shape = frame) {
            Column(Modifier.padding(12.dp), horizontalAlignment = Alignment.End) {
                TextButton(onClick = { enlarged = false }) { Text(if (ar) "إغلاق" else "Close") }
                var scale by remember { mutableFloatStateOf(1f) }
                var offset by remember { mutableStateOf(Offset.Zero) }
                Box(Modifier.fillMaxWidth().aspectRatio(1f).clipToBounds().pointerInput(current) {
                    detectTransformGestures { _, pan, zoom, _ ->
                        scale = (scale * zoom).coerceIn(1f, 4f)
                        val maxX = size.width * (scale - 1f) / 2f
                        val maxY = size.height * (scale - 1f) / 2f
                        offset = Offset((offset.x + pan.x).coerceIn(-maxX, maxX), (offset.y + pan.y).coerceIn(-maxY, maxY))
                    }
                }) {
                    ShopPhoto(current, images, Modifier.fillMaxSize().graphicsLayer {
                        scaleX = scale
                        scaleY = scale
                        translationX = offset.x
                        translationY = offset.y
                    }, stageColor = imageStage)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProductPurchaseCard(detail: AndroidProductDetail, selected: ProductVariant?, ar: Boolean, saved: Boolean,
    toggleSaved: () -> Unit, changeVariant: (ProductVariant) -> Unit,
    quantity: Int, setQuantity: (Int) -> Unit, share: () -> Unit, catalog: NativeCatalog,
    optionsModifier: Modifier, openSpecs: (() -> Unit)?, openNativeInquiry: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    val product = detail.product
    val price = selected?.price ?: product.price
    val was = if (selected != null) selected.compare else product.compare
    val max = selected?.maxQuantity ?: 0
    val ready = selected != null && max > 0
    val context = LocalContext.current
    val coroutine = rememberCoroutineScope()
    var openingWhatsApp by remember { mutableStateOf(false) }
    fun ask() {
        if (openingWhatsApp) return
        openingWhatsApp = true
        val title = product.displayTitle(ar)
        val options = selected?.options.orEmpty().filterValues(VariantPicker::visibleOption)
            .entries.joinToString(", ") { "${it.key}: ${it.value}" }
        val count = quantity.coerceAtMost(max.coerceAtLeast(1))
        coroutine.launch {
            try {
                val settings = try {
                    withContext(Dispatchers.IO) { catalog.publicCms().optJSONObject("settings") }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    null
                }
                val store = settings.infoText("site_name").ifBlank { "Space Call" }
                val message = buildList {
                    add("Hello $store, I would like to order:")
                    add(title)
                    if (options.isNotEmpty()) add("Selected options: $options")
                    add("Quantity: $count")
                    add("https://www.spacecallapp.store/product/${product.handle}")
                }.joinToString("\n")
                openStoreWhatsApp(context, settings, message)
            } finally {
                openingWhatsApp = false
            }
        }
    }

    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), color = colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant), shadowElevation = 1.dp) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (product.brand.isNotBlank()) Text(product.brand.uppercase(Locale.ROOT), color = colors.onSurfaceVariant,
                fontSize = 12.sp, letterSpacing = 1.sp)
            Text(product.displayTitle(ar), modifier = Modifier.fillMaxWidth().semantics {
                heading()
                if (BuildConfig.DEBUG) contentDescription = "product-detail:${product.handle}"
            },
                style = MaterialTheme.typography.headlineSmall.copy(lineBreak = LineBreak.Paragraph,
                    platformStyle = PlatformTextStyle(includeFontPadding = true)),
                fontWeight = FontWeight.Bold)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(Modifier.weight(1f)) {
                    if (price != null) Text(productMoney(price, product.currency, ar),
                        style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                    if (price != null && was != null && was > price) Text(productMoney(was, product.currency, ar),
                        color = colors.onSurfaceVariant, textDecoration = TextDecoration.LineThrough)
                }
                Surface(shape = RoundedCornerShape(50),
                    color = if (ready) colors.tertiary.copy(alpha = .12f) else colors.surfaceVariant) {
                    Row(Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (ready) Surface(Modifier.size(6.dp), shape = RoundedCornerShape(50), color = colors.tertiary) {}
                        Text(if (ready) l("In stock", "متوفّر") else l("Out of stock", "نفد المخزون"),
                            color = colors.onSurface, style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            HorizontalDivider(color = colors.outlineVariant)
            Column(optionsModifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((name, values) in VariantPicker.visibleOptions(detail.variants)) {
                    Text(name, fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (value in values) {
                            val next = VariantPicker.select(detail.variants, selected, name, value)
                            FilterChip(selected = selected?.options?.get(name) == value, enabled = next != null,
                                onClick = { next?.let(changeVariant) }, label = { Text(value) })
                        }
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(l("Quantity", "الكمية"), Modifier.weight(1f), color = colors.onSurfaceVariant)
                    StorefrontQuantity(quantity, ar, canDecrease = ready && quantity > 1, canIncrease = ready && quantity < max,
                        decrease = { setQuantity(quantity - 1) }, increase = { setQuantity(quantity + 1) })
                }
            }
            if (openSpecs != null) TextButton(onClick = openSpecs) {
                Text(l("View all specifications", "عرض جميع المواصفات"))
            }
            Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp), color = colors.surfaceVariant,
                border = BorderStroke(1.dp, colors.outlineVariant)) {
                Row {
                    ProductAction(Modifier.weight(1f), if (saved) R.drawable.ic_store_heart_filled else R.drawable.ic_store_heart,
                        if (saved) l("Saved", "محفوظ") else l("Wishlist", "المفضّلة"), toggleSaved, selected = saved)
                    ProductAction(Modifier.weight(1f), R.drawable.ic_store_share, l("Share", "مشاركة"), share)
                    ProductAction(Modifier.weight(1f), R.drawable.ic_store_chat, l("Ask us", "اسألنا"), ::ask,
                        enabled = !openingWhatsApp)
                }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                listOf(
                    R.drawable.ic_store_warranty to l("Authentic products", "منتجات أصلية"),
                    R.drawable.ic_store_bike to l("Fast delivery", "توصيل سريع"),
                    R.drawable.ic_store_returns to l("Easy returns", "سهولة الإرجاع"),
                ).forEach { (icon, label) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(painterResource(icon), null, Modifier.size(15.dp), tint = colors.primary)
                        Text(label, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                    }
                }
                TextButton(onClick = openNativeInquiry) { Text(l("Ask in Space Call chat", "اسألنا في محادثة Space Call")) }
            }
        }
    }
}

@Composable
private fun ProductAction(modifier: Modifier, icon: Int, label: String, click: () -> Unit,
    selected: Boolean? = null, enabled: Boolean = true) {
    val action = if (selected != null) Modifier.selectable(selected = selected, enabled = enabled, role = Role.Button, onClick = click)
        else Modifier.clickable(enabled = enabled, role = Role.Button, onClick = click)
    Column(modifier.heightIn(min = 48.dp).then(action).padding(horizontal = 4.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Icon(painterResource(icon), null, Modifier.size(16.dp),
            tint = if (selected == true) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
        Text(label, style = MaterialTheme.typography.labelSmall)
    }
}

@Composable
private fun ProductKeyFeatures(items: List<ProductHighlight>, ar: Boolean) {
    if (items.isEmpty()) return
    val colors = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        HorizontalDivider(color = colors.outlineVariant)
        Text(if (ar) "أبرز المميزات" else "Key features", Modifier.semantics { heading() },
            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        items.chunked(2).forEach { pair ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                pair.forEach { item ->
                    Surface(Modifier.weight(1f), shape = RoundedCornerShape(8.dp),
                        color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(if (ar) item.labelAr else item.label, color = colors.onSurfaceVariant,
                                style = MaterialTheme.typography.labelMedium)
                            Text(item.value, style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ProductInformationCard(handle: String, description: String, specs: Map<String, String>, ar: Boolean,
    specsOpen: Boolean, setSpecsOpen: (Boolean) -> Unit, specsRequester: BringIntoViewRequester) {
    if (description.isBlank() && specs.isEmpty()) return
    val colors = MaterialTheme.colorScheme
    Text(if (ar) "معلومات المنتج" else "Product information", Modifier.semantics { heading() },
        style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp), color = colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(horizontal = 16.dp)) {
            if (description.isNotBlank()) {
                ProductInfoSection("$handle-description", if (ar) "الوصف" else "Description", initiallyOpen = true) {
                    Text(description, color = colors.onSurfaceVariant, lineHeight = 24.sp)
                }
            }
            if (specs.isNotEmpty()) {
                if (description.isNotBlank()) HorizontalDivider(color = colors.outlineVariant)
                Box(Modifier.fillMaxWidth().bringIntoViewRequester(specsRequester)) {
                    ProductInfoSection(if (ar) "المواصفات التقنية" else "Specifications", specsOpen, setSpecsOpen) {
                        var query by rememberSaveable(handle) { mutableStateOf("") }
                        val filtered = specs.filter { (name, value) ->
                            name.contains(query.trim(), ignoreCase = true) || value.contains(query.trim(), ignoreCase = true)
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (specs.size >= 6) OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(),
                                label = { Text(if (ar) "ابحث في المواصفات" else "Search specifications") }, singleLine = true)
                            if (filtered.isEmpty()) Text(if (ar) "لا توجد مواصفات مطابقة" else "No matching specifications")
                            filtered.forEach { (name, value) ->
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Text(name, Modifier.weight(1f), color = colors.onSurfaceVariant)
                                    Text(value, Modifier.weight(1.25f), fontWeight = FontWeight.SemiBold)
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
private fun ProductInfoSection(key: String, label: String, initiallyOpen: Boolean, content: @Composable () -> Unit) {
    var expanded by rememberSaveable(key) { mutableStateOf(initiallyOpen) }
    ProductInfoSection(label, expanded, { expanded = it }, content)
}

@Composable
private fun ProductInfoSection(label: String, expanded: Boolean, change: (Boolean) -> Unit, content: @Composable () -> Unit) {
    Column {
        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp)
            .clickable(role = Role.Button, onClickLabel = label) { change(!expanded) },
            verticalAlignment = Alignment.CenterVertically) {
            Text(label, Modifier.weight(1f), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            Icon(painterResource(R.drawable.ic_store_chevron), null,
                Modifier.size(16.dp).rotate(if (expanded) -90f else 90f))
        }
        if (expanded) Box(Modifier.fillMaxWidth().padding(bottom = 14.dp)) { content() }
    }
}

internal fun productMoney(amount: BigDecimal, currency: String, ar: Boolean): String =
    runCatching { NumberFormat.getCurrencyInstance(if (ar) Locale.forLanguageTag("ar-LB") else Locale.US)
        .apply { this.currency = Currency.getInstance(currency) }.format(amount) }
        .getOrElse { amount.toPlainString() + " " + currency }
