package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.style.LineBreak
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
                    StorefrontScreenChrome(arabic, dark, links, if (checkingOut) null else StoreNavTab.Bag,
                        lines.sumOf { it.quantity }, showSearch = false, onCart = ::leaveCheckout) { storefrontInsets ->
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
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Text(l("Shopping bag", "سلة التسوق"), Modifier.semantics { heading() },
                    style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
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
                    style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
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
                val options = variant?.options?.values.orEmpty().map(String::trim)
                    .filter { VariantPicker.visibleOption(it) && !it.equals("Default", ignoreCase = true) }
                    .distinct().joinToString(" · ")
                OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp),
                    colors = CardDefaults.outlinedCardColors(containerColor = colors.surface)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top,
                            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            val photo = Modifier.size(72.dp)
                            ShopPhoto(variant?.image?.ifBlank { product?.photos?.firstOrNull().orEmpty() }
                                ?: product?.photos?.firstOrNull(), images, photo,
                                shape = RoundedCornerShape(10.dp), artwork = Modifier.padding(6.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                if (product != null) {
                                    CartItemTitle(product.displayTitle(ar), ar) { open(line.handle) }
                                } else {
                                    Text(l("Saved item", "منتج محفوظ"), style = MaterialTheme.typography.bodyMedium)
                                }
                                if (options.isNotEmpty()) {
                                    Text(options, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                                }
                                if (variant != null && product != null) {
                                    Text(productMoney(variant.price, product.currency, ar),
                                        color = colors.primary, style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold)
                                }
                                if (lookup == CartLookup.Missing || (detail != null && max == 0)) {
                                    Text(l("This option is unavailable.", "هيدا الخيار مش متوفّر."),
                                        color = colors.error, style = MaterialTheme.typography.bodySmall)
                                } else if (variant != null && line.quantity > max) {
                                    Text(l("Stock changed. Adjust quantity.", "المخزون تغيّر. عدّل الكمية."),
                                        color = colors.error, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                        HorizontalDivider(color = colors.outlineVariant)
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween) {
                            StorefrontQuantity(line.quantity, ar, canDecrease = line.quantity > 1 && max > 0,
                                canIncrease = line.quantity < max,
                                decrease = { change(line.variantId, line.quantity - 1, max) },
                                increase = { change(line.variantId, line.quantity + 1, max) })
                            TextButton(onClick = { change(line.variantId, 0, 0) }, modifier = Modifier.heightIn(min = 48.dp),
                                colors = ButtonDefaults.textButtonColors(contentColor = colors.onSurfaceVariant)) {
                                Text(l("Remove", "حذف"), style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                }
            }
            if (lines.isNotEmpty()) item {
                TextButton(onClick = shop) { Text(l("Continue shopping", "متابعة التسوّق")) }
            }
        }
        if (lines.isNotEmpty()) {
            StorefrontActionPanel {
                if (subtotal != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(l("Items subtotal", "مجموع المنتجات"), Modifier.weight(1f), color = colors.onSurfaceVariant)
                        Text(productMoney(subtotal.amount, subtotal.currency, ar),
                            style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
                    }
                }
                Button(onClick = checkout, enabled = subtotal != null,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = MaterialTheme.shapes.medium) {
                    Text(l("Continue to checkout", "المتابعة لإتمام الطلب"), fontWeight = FontWeight.Bold)
                    Spacer(Modifier.width(8.dp))
                    Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(16.dp))
                }
            }
        }
    }
}


@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
private fun CartItemTitle(title: String, ar: Boolean, open: () -> Unit) {
    // Draw with font ascender/descender padding, not inside a fixed button label.
    // The title can keep growing at accessibility font scales while the list scrolls.
    var layoutTag by remember(title) { mutableStateOf("cart-title-pending") }
    val evidence = if (BuildConfig.DEBUG) {
        Modifier.semantics { testTagsAsResourceId = true }.testTag(layoutTag)
    } else Modifier
    Text(title, Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(
        onClickLabel = if (ar) "افتح المنتج" else "Open product", role = Role.Button, onClick = open)
        .then(evidence).padding(start = 2.dp, end = 2.dp, top = 2.dp, bottom = 2.dp),
        color = MaterialTheme.colorScheme.onSurface,
        style = MaterialTheme.typography.titleSmall.copy(fontSize = 14.sp, lineHeight = 21.sp,
            lineBreak = LineBreak.Paragraph, platformStyle = PlatformTextStyle(includeFontPadding = true)),
        fontWeight = FontWeight.Bold,
        onTextLayout = { if (BuildConfig.DEBUG) {
            layoutTag = if (it.hasVisualOverflow) "cart-title-overflow" else "cart-title-fits-${it.lineCount}"
        } })
}


@Composable
private fun EmptyCart(ar: Boolean, shop: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(horizontal = 24.dp, vertical = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Surface(Modifier.size(80.dp), shape = CircleShape, color = colors.primaryContainer) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(painterResource(R.drawable.ic_store_bag), null, Modifier.size(32.dp), tint = colors.onPrimaryContainer)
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
