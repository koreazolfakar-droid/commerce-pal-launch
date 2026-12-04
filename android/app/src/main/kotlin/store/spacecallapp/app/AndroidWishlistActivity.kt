package store.spacecallapp.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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
                    StorefrontScreenChrome(ar, dark, links, null, bag, showChat = true, showCategoryNav = true) { insets ->
                        WishlistScreen(ar, catalog, repository, handles, Modifier.padding(insets), links::shop,
                            remove = { handles = wishlist.set(it, false) },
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
    data class Ready(val product: NativeProduct) : WishlistProduct
}

@Composable
private fun WishlistScreen(ar: Boolean, catalog: NativeCatalog, repository: HomeRepository, handles: Set<String>,
    modifier: Modifier, shop: () -> Unit, remove: (String) -> Unit, view: (String) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var attempt by remember { mutableIntStateOf(0) }
    val products by produceState<Map<String, WishlistProduct>?>(null, handles, attempt) {
        value = null
        val limit = Semaphore(4)
        value = coroutineScope {
            handles.map { handle ->
                async(Dispatchers.IO) {
                    handle to limit.withPermit {
                        try {
                            catalog.productDetail(handle)?.let(NativeCatalog::parse)?.let(WishlistProduct::Ready)
                                ?: WishlistProduct.Unavailable
                        } catch (e: CancellationException) { throw e }
                        catch (_: Exception) { WishlistProduct.Failed }
                    }
                }
            }.awaitAll().toMap()
        }
    }
    val colors = MaterialTheme.colorScheme
    LazyVerticalGrid(GridCells.Adaptive(155.dp), modifier.fillMaxSize(), contentPadding = PaddingValues(start = 16.dp, top = 32.dp, end = 16.dp, bottom = 80.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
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
        } else if (products == null) item(span = { GridItemSpan(maxLineSpan) }) {
            CircularProgressIndicator(Modifier.size(24.dp))
        }
        if (products?.values?.any { it == WishlistProduct.Failed } == true) item(span = { GridItemSpan(maxLineSpan) }) {
            TextButton(onClick = { attempt++ }) { Text(l("Could not load some products. Try again.", "تعذّر تحميل بعض المنتجات. أعد المحاولة.")) }
        }
        items(handles.toList(), key = { it }) { handle ->
            val product = (products?.get(handle) as? WishlistProduct.Ready)?.product
            OutlinedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    if (product != null) {
                        ShopPhoto(product.photos.firstOrNull(), repository, Modifier.fillMaxWidth().aspectRatio(1f))
                        TextButton(onClick = { view(handle) }, contentPadding = PaddingValues(0.dp)) {
                            Text(product.displayTitle(ar), maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Bold)
                        }
                        product.price?.let { Text(productMoney(it, product.currency, ar), color = colors.primary) }
                    } else {
                        Text(l("Saved product", "منتج محفوظ"))
                        if (products?.get(handle) == WishlistProduct.Unavailable) Text(l("Unavailable", "غير متوفّر"))
                    }
                    TextButton(onClick = { remove(handle) }) { Text(l("Remove", "إزالة")) }
                }
            }
        }
    }
}
