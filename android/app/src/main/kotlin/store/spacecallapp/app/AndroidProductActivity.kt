package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.math.BigDecimal
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

internal data class AndroidProductDetail(val id: String, val product: NativeProduct, val variants: List<ProductVariant>) {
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
            return AndroidProductDetail(productId, product, variants)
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
                    StorefrontScreenChrome(arabic, dark, links, 0, cartCount) { insets ->
                        ProductDetailScreen(state, images, arabic, { attempt++ },
                            add = { product, variant, quantity ->
                                cart.add(product, variant, quantity).also {
                                    cartCount = cart.read().sumOf(CartLine::quantity)
                                }
                            },
                            inCart = { variant -> cart.read().any { it.variantId == variant.id && it.quantity >= variant.maxQuantity } },
                            openCart = links::cart, saved = saved,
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

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun ProductDetailScreen(state: DetailState, images: HomeRepository, ar: Boolean,
    retry: () -> Unit, add: (String, ProductVariant, Int) -> Boolean, inCart: (ProductVariant) -> Boolean,
    openCart: () -> Unit, saved: Boolean, toggleSaved: () -> Unit, modifier: Modifier = Modifier, share: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)) {
        when (state) {
            DetailState.Loading -> { CircularProgressIndicator(); Text(l("Loading product…", "عم نحمّل المنتج…")) }
            DetailState.Missing -> Text(l("This product is unavailable.", "المنتج غير متوفّر."))
            DetailState.Failure -> {
                Text(l("Could not load the product.", "تعذّر تحميل المنتج."))
                OutlinedButton(onClick = retry) { Text(l("Try again", "جرّب من جديد")) }
            }
            is DetailState.Ready -> {
                val detail = state.detail
                val product = detail.product
                var id by rememberSaveable(product.handle) { mutableStateOf(VariantPicker.primary(detail.variants)?.id) }
                var photo by rememberSaveable(product.handle) { mutableStateOf<String?>(null) }
                val selected = detail.variants.firstOrNull { it.id == id } ?: VariantPicker.primary(detail.variants)
                val photos = (listOfNotNull(selected?.image?.takeIf(String::isNotBlank)) + product.photos).distinct()
                ShopPhoto(photo ?: photos.firstOrNull(), images, Modifier.fillMaxWidth().aspectRatio(1f))
                if (photos.size > 1) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    photos.take(6).forEachIndexed { i, url ->
                        FilterChip(selected = (photo ?: photos.first()) == url,
                            onClick = { photo = url }, label = { Text((i + 1).toString()) })
                    }
                }
                Text(product.displayTitle(ar), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                val price = selected?.price ?: product.price
                val was = if (selected != null) selected.compare else product.compare
                if (price != null) Text(productMoney(price, product.currency, ar), color = MaterialTheme.colorScheme.primary,
                    style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                if (price != null && was != null && was > price) Text(productMoney(was, product.currency, ar),
                    textDecoration = androidx.compose.ui.text.style.TextDecoration.LineThrough)
                Text(if (selected?.available == true) l("In stock", "متوفّر") else l("Out of stock", "نفد المخزون"))
                val options = linkedMapOf<String, MutableSet<String>>()
                detail.variants.forEach { v -> v.options.forEach { (k, value) -> options.getOrPut(k) { linkedSetOf() }.add(value) } }
                for ((name, values) in options) {
                    Text(name, fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (value in values) {
                            val next = VariantPicker.select(detail.variants, selected, name, value)
                            FilterChip(selected = selected?.options?.get(name) == value, enabled = next != null,
                                onClick = { if (next != null) { id = next.id; photo = null } },
                                label = { Text(value) })
                        }
                    }
                }
                var quantity by rememberSaveable(product.handle, selected?.id) { mutableIntStateOf(1) }
                var added by rememberSaveable(product.handle, selected?.id) { mutableStateOf<Boolean?>(null) }
                val max = selected?.maxQuantity ?: 0
                if (selected != null && max > 0) {
                    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        Text(l("Quantity", "الكمية"))
                        TextButton(onClick = { quantity-- }, enabled = quantity > 1) { Text("−") }
                        Text(quantity.coerceIn(1, max).toString())
                        TextButton(onClick = { quantity++ }, enabled = quantity < max) { Text("+") }
                    }
                    Button(onClick = { added = add(product.handle, selected, quantity.coerceIn(1, max)) },
                        modifier = Modifier.fillMaxWidth()) { Text(l("Add to cart", "أضف إلى السلة")) }
                    OutlinedButton(onClick = {
                        if (inCart(selected) || add(product.handle, selected, quantity.coerceIn(1, max))) openCart()
                        else added = false
                    }, modifier = Modifier.fillMaxWidth()) { Text(l("Buy now", "اشترِ الآن")) }
                    if (added != null) Text(if (added == true) l("Added to your bag", "انضاف إلى سلّتك")
                        else l("Could not add more of this option.", "ما أمكن إضافة كمية أكبر لهيدا الخيار."))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = toggleSaved) {
                        Text(if (saved) l("Remove from wishlist", "إزالة من المفضّلة") else l("Wishlist", "المفضّلة"))
                    }
                    TextButton(onClick = share) { Text(l("Share", "مشاركة")) }
                    TextButton(onClick = openCart) { Text(l("View bag", "عرض السلة")) }
                }
                val description = product.displayDescription(ar)
                if (description.isNotBlank()) {
                    Text(l("Product details", "تفاصيل المنتج"), style = MaterialTheme.typography.titleLarge)
                    Text(description)
                }
            }
        }
    }
}

internal fun productMoney(amount: BigDecimal, currency: String, ar: Boolean): String =
    runCatching { NumberFormat.getCurrencyInstance(if (ar) Locale.forLanguageTag("ar-LB") else Locale.US)
        .apply { this.currency = Currency.getInstance(currency) }.format(amount) }
        .getOrElse { amount.toPlainString() + " " + currency }
