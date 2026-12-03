package store.spacecallapp.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

/** The website wishlist is device-local too. Keep only public product handles. */
internal class NativeWishlist(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("space-call-wishlist", Context.MODE_PRIVATE)

    fun handles(): Set<String> = synchronized(lock) {
        prefs.getStringSet("handles", emptySet()).orEmpty().filter(CartRules::validHandle).toSet()
    }

    fun set(handle: String, saved: Boolean): Set<String> = synchronized(lock) {
        val current = handles()
        if (!CartRules.validHandle(handle)) return@synchronized current
        val next = if (saved) current + handle else current - handle
        if (next != current) prefs.edit { putStringSet("handles", next) }
        next
    }

    private companion object { val lock = Any() }
}

class AndroidWishlistActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        val catalog = NativeCatalog()
        val repository = PublicHomeRepository(catalog)
        val wishlist = NativeWishlist(this)
        val cart = NativeCartStore(this)
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            var bag by remember { mutableIntStateOf(cart.read().sumOf(CartLine::quantity)) }
            var handles by remember { mutableStateOf(wishlist.handles()) }
            LifecycleResumeEffect(Unit) {
                bag = cart.read().sumOf(CartLine::quantity)
                handles = wishlist.handles()
                onPauseOrDispose { }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    StorefrontScreenChrome(ar, dark, links, null, bag, showChat = true) { insets ->
                        WishlistScreen(ar, dark, catalog, repository, handles, cart,
                            Modifier.padding(insets), links::shop, onBagChange = {
                                bag = cart.read().sumOf(CartLine::quantity)
                            }, remove = { handles = wishlist.set(it, false) },
                            view = { startActivity(Intent(this, AndroidProductActivity::class.java).putExtra("productHandle", it)) })
                    }
                }
            }
        }
    }
}

private sealed interface WishlistProduct {
    data object Unavailable : WishlistProduct
    data object Failed : WishlistProduct
    data class Ready(val detail: AndroidProductDetail) : WishlistProduct
}

@Composable
private fun WishlistScreen(ar: Boolean, dark: Boolean, catalog: NativeCatalog, repository: HomeRepository,
    handles: Set<String>, cart: NativeCartStore, modifier: Modifier, shop: () -> Unit,
    onBagChange: () -> Unit, remove: (String) -> Unit, view: (String) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var attempt by remember { mutableIntStateOf(0) }
    val products by produceState<Map<String, WishlistProduct>>(emptyMap(), handles, attempt) {
        val retained = value.filter { (handle, status) -> handle in handles && status != WishlistProduct.Failed }
        value = retained
        val limit = Semaphore(4)
        value = retained + coroutineScope {
            handles.filterNot(retained::containsKey).map { handle ->
                async(Dispatchers.IO) {
                    handle to limit.withPermit {
                        try {
                            AndroidProductDetail.load(catalog, handle)?.let(WishlistProduct::Ready)
                                ?: WishlistProduct.Unavailable
                        } catch (e: CancellationException) { throw e }
                        catch (_: Exception) { WishlistProduct.Failed }
                    }
                }
            }.awaitAll().toMap()
        }
    }
    val colors = MaterialTheme.colorScheme
    var dense by rememberSaveable { mutableStateOf(false) }
    BoxWithConstraints(modifier.fillMaxSize()) {
        val columns = when {
            maxWidth >= 840.dp -> if (dense) 5 else 4
            maxWidth >= 620.dp -> if (dense) 4 else 3
            dense && maxWidth >= 375.dp -> 3
            else -> 2
        }
        LazyVerticalGrid(GridCells.Fixed(columns), Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 32.dp, end = 16.dp, bottom = 80.dp),
            horizontalArrangement = Arrangement.spacedBy(if (dense) 8.dp else 12.dp),
            verticalArrangement = Arrangement.spacedBy(if (dense) 16.dp else 20.dp)) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column {
                Text(l("Your wishlist", "قائمتك المفضلة"), Modifier.semantics { heading() },
                    fontSize = 24.sp, lineHeight = 32.sp, letterSpacing = (-0.6).sp, fontWeight = FontWeight.SemiBold)
                Text(l("${handles.size} Saved products", "${handles.size} منتجات محفوظة"), Modifier.padding(top = 4.dp),
                    color = colors.onSurfaceVariant, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = 0.sp)
            }
        }
        if (handles.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
            Surface(
                Modifier.fillMaxWidth().padding(top = 20.dp),
                shape = RoundedCornerShape(16.dp), color = colors.surfaceVariant,
                border = BorderStroke(1.dp, colors.outline),
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 56.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Icon(painterResource(R.drawable.ic_store_heart), contentDescription = null,
                        modifier = Modifier.size(48.dp), tint = colors.onSurfaceVariant.copy(alpha = .30f))
                    Text(l("Your wishlist is empty", "قائمتك المفضلة فارغة"),
                        Modifier.padding(top = 16.dp).semantics { heading() },
                        fontSize = 18.sp, lineHeight = 28.sp, letterSpacing = 0.sp,
                        fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                    Text(l("Save items you love and find them here.", "احفظ المنتجات التي تعجبك لتجدها هنا."),
                        color = colors.onSurfaceVariant, fontSize = 14.sp, lineHeight = 20.sp,
                        letterSpacing = 0.sp, textAlign = TextAlign.Center)
                    Button(onClick = shop, modifier = Modifier.padding(top = 4.dp),
                        shape = RoundedCornerShape(12.dp), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
                        Text(l("Browse products", "تصفّح المنتجات"), fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold, letterSpacing = 0.sp, textAlign = TextAlign.Center)
                    }
                }
            }
        } else item(span = { GridItemSpan(maxLineSpan) }) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically) {
                FilterChip(selected = !dense, onClick = { dense = false },
                    label = { Text(l("Grid view", "عرض مريح")) })
                Spacer(Modifier.width(8.dp))
                FilterChip(selected = dense, onClick = { dense = true },
                    label = { Text(l("Compact view", "عرض مدمج")) })
            }
        }
        if (products.values.any { it == WishlistProduct.Failed }) item(span = { GridItemSpan(maxLineSpan) }) {
            TextButton(onClick = { attempt++ }) {
                Text(l("Could not load some products. Try again.", "تعذّر تحميل بعض المنتجات. أعد المحاولة."))
            }
        }
        items(handles.toList(), key = { it }) { handle ->
            when (val product = products[handle]) {
                is WishlistProduct.Ready -> SavedProductCard(product.detail, ar, dark, dense, repository, catalog,
                    cart, onBagChange, onRefresh = {
                        // A fresh variant quote is checked by the normal product and bag screens.
                        view(handle)
                    }, remove = { remove(handle) }, open = { view(handle) })
                null -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(Modifier.fillMaxWidth().aspectRatio(1f).background(colors.surfaceVariant, RoundedCornerShape(12.dp)))
                    Box(Modifier.fillMaxWidth(.7f).height(14.dp).background(colors.surfaceVariant, RoundedCornerShape(6.dp)))
                    Box(Modifier.fillMaxWidth(.9f).height(12.dp).background(colors.surfaceVariant, RoundedCornerShape(6.dp)))
                }
                else -> OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(if (product == WishlistProduct.Unavailable) l("Product unavailable", "المنتج غير متوفّر")
                            else l("Could not load product", "تعذّر تحميل المنتج"),
                            style = MaterialTheme.typography.bodyMedium)
                        TextButton(onClick = { remove(handle) }) { Text(l("Remove", "إزالة")) }
                    }
                }
            }
        }
        }
    }
}

@Composable
private fun SavedProductCard(detail: AndroidProductDetail, ar: Boolean, dark: Boolean, dense: Boolean,
    repository: HomeRepository, catalog: NativeCatalog, cart: NativeCartStore, onBagChange: () -> Unit,
    onRefresh: () -> Unit, remove: () -> Unit, open: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val product = detail.product
    val variant = VariantPicker.primary(detail.variants)
    val available = variant?.available ?: product.available
    val colors = MaterialTheme.colorScheme
    val scope = rememberCoroutineScope()
    val title = product.displayTitle(ar)
    val variantId = variant?.id
    fun quantity() = cart.read().firstOrNull { it.variantId == variantId }?.quantity ?: 0
    var units by remember(variantId) { mutableIntStateOf(quantity()) }
    var adding by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf("") }
    LifecycleResumeEffect(variantId) {
        units = quantity()
        onPauseOrDispose { }
    }

    fun add() {
        val selected = variant ?: return
        if (adding || !selected.available) return
        adding = true
        feedback = ""
        scope.launch {
            try {
                val updated = withContext(Dispatchers.IO) { AndroidProductDetail.load(catalog, product.handle) }
                val verified = updated?.variants?.firstOrNull { it.id == variantId }
                if (verified == null || verified.price.compareTo(selected.price) != 0 || !cart.add(product.handle, verified, 1)) {
                    feedback = l("Check price and stock", "تحقّق من السعر والتوفّر")
                }
                units = quantity()
                onBagChange()
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { feedback = l("Could not add. Try again.", "تعذّرت الإضافة. جرّب مجدداً.") }
            finally { adding = false }
        }
    }

    val stage = Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage)
    val price = variant?.price ?: product.price
    val compare = (if (variant == null) product.compare else variant.compare)?.takeIf { price != null && it > price }
    val discount = product.discountPercent()
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(1f)) {
            ShopPhoto(variant?.image?.takeIf(String::isNotBlank) ?: product.photos.firstOrNull(),
                repository, Modifier.matchParentSize().clickable(onClick = open), shape = RoundedCornerShape(12.dp),
                artwork = Modifier.padding(maxWidth * .07f), stageColor = stage)
            if (discount != null) Surface(Modifier.align(Alignment.TopStart).padding(6.dp),
                shape = RoundedCornerShape(6.dp), color = colors.error, contentColor = colors.onError) {
                Text("-$discount%", Modifier.padding(horizontal = 5.dp, vertical = 3.dp),
                    fontSize = 9.sp, fontWeight = FontWeight.Bold)
            }
            FilledTonalIconButton(onClick = remove, modifier = Modifier.align(Alignment.TopEnd).padding(2.dp).size(44.dp),
                colors = IconButtonDefaults.filledTonalIconButtonColors(containerColor = colors.surface,
                    contentColor = colors.primary)) {
                Icon(painterResource(R.drawable.ic_store_heart_filled), l("Remove $title from wishlist",
                    "إزالة $title من المفضّلة"), Modifier.size(17.dp))
            }
        }
        Text(product.brand.ifBlank { " " }, style = MaterialTheme.typography.labelSmall,
            color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (price != null) Text(productMoney(price, product.currency, ar), style = MaterialTheme.typography.bodyMedium.copy(
            textDirection = TextDirection.Ltr), fontWeight = FontWeight.Bold)
        if (compare != null) Text(productMoney(compare, product.currency, ar),
            color = colors.onSurfaceVariant, fontSize = 11.sp, textDecoration = TextDecoration.LineThrough)
        Text(title, Modifier.fillMaxWidth().clickable(onClick = open), fontWeight = FontWeight.SemiBold,
            fontSize = if (dense) 12.sp else 13.sp, lineHeight = 18.sp, minLines = 2, maxLines = 2,
            overflow = TextOverflow.Ellipsis)
        val summary = variant?.options?.values.orEmpty().filter(VariantPicker::visibleOption).joinToString(" • ")
        Text(summary.ifBlank { " " }, style = MaterialTheme.typography.labelSmall,
            color = colors.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        val stock = if (available) colors.tertiary else colors.error
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            Box(Modifier.size(6.dp).background(stock, CircleShape))
            Text(if (available) l("In stock", "متوفر") else l("Out of stock", "نفد المخزون"),
                color = stock, style = MaterialTheme.typography.labelSmall, maxLines = 1)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.End) {
            if (units > 0 && variant != null && variantId != null) {
                IconButton(onClick = {
                    cart.change(variantId, units - 1, variant.maxQuantity)
                    units = quantity()
                    onBagChange()
                }, enabled = !adding) {
                    Text("−", Modifier.semantics {
                        contentDescription = l("Decrease $title quantity", "تقليل كمية $title")
                    })
                }
                Text(units.toString(), style = MaterialTheme.typography.labelSmall)
            }
            IconButton(onClick = ::add, enabled = !adding && variant != null &&
                variant.available && units < variant.maxQuantity, modifier = Modifier.size(44.dp)) {
                if (adding) CircularProgressIndicator(Modifier.size(17.dp), strokeWidth = 2.dp)
                else Text("+", Modifier.semantics { contentDescription = l("Add $title to bag", "إضافة $title للسلة") },
                    fontSize = 22.sp, color = if (available && variant != null) colors.primary else colors.onSurfaceVariant)
            }
        }
        if (feedback.isNotBlank()) TextButton(onClick = onRefresh, contentPadding = PaddingValues(0.dp)) {
            Text(feedback, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 11.sp)
        }
    }
}
