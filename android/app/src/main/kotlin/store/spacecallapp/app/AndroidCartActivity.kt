package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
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
        val store = NativeCartStore(this)
        val catalog = NativeCatalog()
        val images = PublicHomeRepository(catalog)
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
            var checkout by rememberSaveable { mutableStateOf(false) }
            BackHandler(checkout) { checkout = false }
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
                    if (checkout && lines.isNotEmpty()) {
                        CheckoutPreviewScreen(subtotal, lines.sumOf { it.quantity }, catalog, arabic,
                            { checkout = false }, retry)
                    } else CartContent(lines, lookups, subtotal, images, arabic, { finish() }, retry,
                        { checkout = true },
                        { id, quantity, max -> lines = store.change(id, quantity, max) },
                        { handle -> startActivity(Intent(this, AndroidProductActivity::class.java)
                            .putExtra("productHandle", handle)) })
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
    images: HomeRepository, ar: Boolean, back: () -> Unit, retry: () -> Unit, checkout: () -> Unit,
    change: (String, Int, Int) -> Unit, open: (String) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    Scaffold(containerColor = MaterialTheme.colorScheme.background, topBar = {
        TopAppBar(title = { Text(l("Shopping bag", "سلة التسوق"), fontWeight = FontWeight.Bold) },
            navigationIcon = { TextButton(onClick = back) { Text(l("Back", "رجوع")) } })
    }) { insets ->
        LazyColumn(Modifier.fillMaxSize().padding(insets), contentPadding = PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (lines.isEmpty()) item {
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.fillMaxWidth().padding(horizontal = 22.dp, vertical = 42.dp),
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(l("Your bag is empty", "سلتك فارغة حالياً"), style = MaterialTheme.typography.titleLarge)
                        Button(onClick = back) { Text(l("Continue shopping", "متابعة التسوق")) }
                    }
                }
            }
            if (lines.isNotEmpty() && lookups == null) item {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(20.dp))
                    Text(l("Checking prices and stock…", "عم نتحقّق من السعر والمخزون…"))
                }
            }
            if (lookups?.values?.any { it == CartLookup.Failed } == true) item {
                TextButton(onClick = retry) { Text(l("Could not check some items. Try again", "تعذّر التحقق من بعض المنتجات. جرّب من جديد")) }
            }
            items(lines, key = { it.variantId }) { line ->
                val lookup = lookups?.get(line.handle)
                val detail = (lookup as? CartLookup.Ready)?.detail
                val variant = detail?.variants?.firstOrNull { it.id == line.variantId }
                val product = detail?.product
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            ShopPhoto(variant?.image?.ifBlank { product?.photos?.firstOrNull().orEmpty() }
                                ?: product?.photos?.firstOrNull(), images, Modifier.size(70.dp))
                            Column(Modifier.weight(1f)) {
                                if (product != null) TextButton(onClick = { open(line.handle) }, contentPadding = PaddingValues(0.dp)) {
                                    Text(product.displayTitle(ar), fontWeight = FontWeight.Bold)
                                } else Text(l("Saved item", "منتج محفوظ"))
                                variant?.options?.values?.joinToString(" • ")?.takeIf { it.isNotBlank() }?.let { Text(it) }
                                if (variant != null && product != null) Text(productMoney(variant.price, product.currency, ar))
                                if (lookup == CartLookup.Missing || (detail != null && (variant == null || !variant.available))) {
                                    Text(l("This option is unavailable.", "هيدا الخيار مش متوفّر."), color = MaterialTheme.colorScheme.error)
                                } else if (variant != null && line.quantity > variant.maxQuantity) {
                                    Text(l("Stock changed. Adjust quantity.", "المخزون تغيّر. عدّل الكمية."),
                                        color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val max = variant?.maxQuantity ?: 0
                            TextButton(onClick = { change(line.variantId, line.quantity - 1, max) },
                                enabled = line.quantity > 1 && max > 0) { Text("−") }
                            Text(line.quantity.toString())
                            TextButton(onClick = { change(line.variantId, line.quantity + 1, max) },
                                enabled = line.quantity < max) { Text("+") }
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = { change(line.variantId, 0, 0) }) { Text(l("Remove", "حذف")) }
                        }
                    }
                }
            }
            if (lines.isNotEmpty()) item {
                Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(l("Order summary", "ملخص الطلب"), style = MaterialTheme.typography.titleLarge)
                        if (subtotal != null) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(l("Items subtotal", "مجموع المنتجات"))
                            Text(productMoney(subtotal.amount, subtotal.currency, ar), fontWeight = FontWeight.Bold)
                        }
                        Button(onClick = checkout, enabled = subtotal != null, modifier = Modifier.fillMaxWidth()) {
                            Text(l("Continue to checkout", "المتابعة لإتمام الطلب"))
                        }
                    }
                }
            }
        }
    }
}
