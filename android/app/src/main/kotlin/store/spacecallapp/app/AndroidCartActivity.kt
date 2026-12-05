package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

private sealed interface CartLookup {
    data object Missing : CartLookup
    data object Failed : CartLookup
    data class Ready(val detail: AndroidProductDetail) : CartLookup
}

class AndroidCartActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val arabic = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        val store = NativeCartStore(this)
        val catalog = NativeCatalog()
        val images = PublicHomeRepository(catalog)
        val orderModel = ViewModelProvider(this)[CheckoutOrderModel::class.java]
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            var lines by remember { mutableStateOf(store.read()) }
            var refresh by rememberSaveable { mutableIntStateOf(0) }
            var checkout by rememberSaveable { mutableStateOf(intent.getBooleanExtra("openCheckout", false)) }
            val submission by orderModel.submission.collectAsStateWithLifecycle()
            fun leaveCheckout() {
                if (submission == CheckoutSubmission.Sending) return
                if (submission is CheckoutSubmission.Confirmed) lines = store.read()
                if ((submission as? CheckoutSubmission.Failed)?.canRetry != true) orderModel.reset()
                checkout = false
            }
            BackHandler(checkout) { leaveCheckout() }
            LifecycleResumeEffect(Unit) {
                lines = store.read()
                refresh++
                onPauseOrDispose { }
            }
            val handles = lines.map { it.handle }.distinct()
            val lookups by produceState<Map<String, CartLookup>?>(null, handles, refresh) {
                value = null
                value = coroutineScope {
                    val permit = Semaphore(4)
                    handles.map { handle -> async(Dispatchers.IO) {
                        handle to permit.withPermit {
                            try {
                                AndroidProductDetail.load(catalog, handle)?.let { CartLookup.Ready(it) } ?: CartLookup.Missing
                            } catch (e: CancellationException) { throw e }
                            catch (_: Exception) { CartLookup.Failed }
                        }
                    } }.awaitAll().toMap()
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (arabic) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(arabic, dark) {
                    val subtotal = checkedCartSubtotal(lines, lookups)
                    val retry = { refresh++; Unit }
                    val checkingOut = checkout
                    StorefrontScreenChrome(arabic, dark, links, if (checkingOut) null else 2,
                        lines.sumOf { it.quantity }, onCart = ::leaveCheckout) { storefrontInsets ->
                        val content = Modifier.padding(storefrontInsets)
                        when {
                            checkingOut && lines.isEmpty() && submission !is CheckoutSubmission.Confirmed &&
                                (submission as? CheckoutSubmission.Failed)?.canRetry != true -> {
                                EmptyCheckout(arabic, ::leaveCheckout, links::shop, content)
                            }
                            checkingOut -> {
                                val items = lines.mapNotNull { line ->
                                    val detail = (lookups?.get(line.handle) as? CartLookup.Ready)?.detail
                                        ?: return@mapNotNull null
                                    CheckoutItem(detail.id, line.variantId, line.quantity)
                                }
                                CheckoutScreen(subtotal, items, lines, catalog, orderModel, arabic, ::leaveCheckout, retry,
                                    signIn = links::account, seeOrders = links::orders, modifier = content)
                            }
                            else -> CartContent(lines, lookups, subtotal, images, arabic, links::shop, links::location, retry,
                                { checkout = true }, { id, quantity, max -> lines = store.change(id, quantity, max) },
                                { handle -> startActivity(Intent(this, AndroidProductActivity::class.java)
                                    .putExtra("productHandle", handle)) }, content)
                        }
                    }
                }
            }
        }
    }
}

private fun checkedCartSubtotal(lines: List<CartLine>, lookups: Map<String, CartLookup>?): CartSubtotal? {
    val totals = lines.mapNotNull { line ->
        val detail = (lookups?.get(line.handle) as? CartLookup.Ready)?.detail ?: return@mapNotNull null
        val variant = detail.variants.firstOrNull { it.id == line.variantId && it.available } ?: return@mapNotNull null
        CartAmount(variant.price, detail.product.currency, line.quantity, variant.maxQuantity)
    }
    return if (totals.size == lines.size) CartRules.subtotal(totals) else null
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CartContent(lines: List<CartLine>, lookups: Map<String, CartLookup>?, subtotal: CartSubtotal?,
    images: HomeRepository, ar: Boolean, shop: () -> Unit, location: () -> Unit, retry: () -> Unit, checkout: () -> Unit,
    change: (String, Int, Int) -> Unit, open: (String) -> Unit, modifier: Modifier = Modifier) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    Column(modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxWidth().weight(1f),
            contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 20.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Text(l("Shopping bag", "سلة التسوق"), Modifier.semantics { heading() },
                    fontSize = 28.sp, lineHeight = 35.sp, fontWeight = FontWeight.Black, letterSpacing = (-.98).sp)
            }
            if (lines.isEmpty()) item { EmptyCart(ar, shop) }
            if (lines.isNotEmpty()) item {
                OutlinedCard(onClick = location, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.outlinedCardColors(containerColor = colors.surface)) {
                    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Surface(Modifier.size(36.dp), shape = CircleShape, color = colors.primary.copy(alpha = .10f)) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(painterResource(R.drawable.ic_store_pin), null, Modifier.size(18.dp), tint = colors.primary)
                            }
                        }
                        Text(l("Delivery addresses", "عناوين التوصيل"), Modifier.weight(1f),
                            style = MaterialTheme.typography.titleSmall)
                        Icon(painterResource(R.drawable.ic_store_chevron), null, Modifier.size(16.dp), tint = colors.primary)
                    }
                }
                Text(l("Your items", "منتجاتك"), Modifier.padding(top = 16.dp).semantics { heading() },
                    style = MaterialTheme.typography.titleMedium)
            }
            if (lines.isNotEmpty() && lookups == null) item {
                StorefrontLoading(l("Checking prices and stock…", "عم نتحقّق من السعر والمخزون…"))
            }
            if (lookups?.values?.any { it == CartLookup.Failed } == true) item {
                StorefrontFeedback(R.drawable.ic_store_bag,
                    l("Could not check some items.", "تعذّر التحقق من بعض المنتجات."),
                    actionLabel = l("Try again", "أعد المحاولة"), action = retry)
            }
            items(lines, key = { it.variantId }) { line ->
                val lookup = lookups?.get(line.handle)
                val detail = (lookup as? CartLookup.Ready)?.detail
                val variant = detail?.variants?.firstOrNull { it.id == line.variantId }
                val product = detail?.product
                val max = variant?.takeIf { it.available }?.maxQuantity ?: 0
                OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.outlinedCardColors(containerColor = colors.surface)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            ShopPhoto(variant?.image?.ifBlank { product?.photos?.firstOrNull().orEmpty() }
                                ?: product?.photos?.firstOrNull(), images, Modifier.size(76.dp))
                            Column(Modifier.weight(1f)) {
                                if (product != null) {
                                    TextButton(onClick = { open(line.handle) }, contentPadding = PaddingValues(0.dp)) {
                                        Text(product.displayTitle(ar), fontWeight = FontWeight.Bold,
                                            maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    }
                                } else Text(l("Saved item", "منتج محفوظ"))
                                variant?.options?.values?.joinToString(" • ")?.takeIf { it.isNotBlank() }?.let {
                                    Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                                }
                                if (variant != null && product != null) {
                                    Text(productMoney(variant.price, product.currency, ar),
                                        color = colors.primary, fontWeight = FontWeight.Bold)
                                }
                                if (lookup == CartLookup.Missing || (detail != null && max == 0)) {
                                    Text(l("This option is unavailable.", "هيدا الخيار مش متوفّر."), color = colors.error)
                                } else if (variant != null && line.quantity > max) {
                                    Text(l("Stock changed. Adjust quantity.", "المخزون تغيّر. عدّل الكمية."), color = colors.error)
                                }
                            }
                        }
                        HorizontalDivider(color = colors.outlineVariant)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Surface(shape = RoundedCornerShape(10.dp), color = colors.surfaceVariant) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    IconButton(onClick = { change(line.variantId, line.quantity - 1, max) },
                                        enabled = line.quantity > 1 && max > 0,
                                        modifier = Modifier.semantics { contentDescription = l("Decrease quantity", "خفّض الكمية") }) {
                                        Text("−", style = MaterialTheme.typography.titleMedium)
                                    }
                                    Text(line.quantity.toString(), fontWeight = FontWeight.Bold)
                                    IconButton(onClick = { change(line.variantId, line.quantity + 1, max) },
                                        enabled = line.quantity < max,
                                        modifier = Modifier.semantics { contentDescription = l("Increase quantity", "زِد الكمية") }) {
                                        Text("+", style = MaterialTheme.typography.titleMedium)
                                    }
                                }
                            }
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = { change(line.variantId, 0, 0) }) { Text(l("Remove", "حذف")) }
                        }
                    }
                }
            }
            if (lines.isNotEmpty()) item {
                TextButton(onClick = shop) { Text(l("Continue shopping", "متابعة التسوّق")) }
            }
        }
        if (lines.isNotEmpty()) {
            Surface(color = colors.background, shadowElevation = 3.dp) {
                Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (subtotal != null) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(l("Items subtotal", "مجموع المنتجات"), Modifier.weight(1f), color = colors.onSurfaceVariant)
                            Text(productMoney(subtotal.amount, subtotal.currency, ar), fontWeight = FontWeight.ExtraBold)
                        }
                    }
                    Button(onClick = checkout, enabled = subtotal != null,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = RoundedCornerShape(12.dp)) {
                        Text(l("Continue to checkout", "المتابعة لإتمام الطلب"), fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}


@Composable
private fun EmptyCart(ar: Boolean, shop: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth().heightIn(min = 384.dp), shape = RoundedCornerShape(20.dp),
        color = colors.surface, border = BorderStroke(1.dp, colors.outline), shadowElevation = 1.dp) {
        Column(Modifier.padding(horizontal = 24.dp, vertical = 40.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Surface(Modifier.size(80.dp), shape = CircleShape, color = colors.surfaceVariant,
                border = BorderStroke(1.dp, colors.outline)) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(painterResource(R.drawable.ic_store_bag), null, Modifier.size(32.dp), tint = colors.onSurfaceVariant)
                }
            }
            Spacer(Modifier.height(24.dp))
            Text(l("Your bag is empty", "سلتك فارغة حالياً"), fontSize = 20.sp, lineHeight = 28.sp,
                fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            Text(l("Explore the latest phones and accessories, then add your favourites here.",
                "اكتشف أحدث الهواتف والإكسسوارات وأضف ما يناسبك إلى السلة."), textAlign = TextAlign.Center,
                color = colors.onSurfaceVariant, fontSize = 14.sp, lineHeight = 24.sp)
            Spacer(Modifier.height(28.dp))
            Button(onClick = shop, modifier = Modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(12.dp),
                contentPadding = PaddingValues(horizontal = 28.dp)) {
                Text(l("Start shopping", "ابدأ التسوّق"), fontSize = 14.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.width(8.dp))
                Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(16.dp))
            }
        }
    }
}
