package store.spacecallapp.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.math.BigDecimal

private data class OrderStatusEvent(val status: String, val date: String)
private data class CustomerOrder(
    val id: String, val number: String, val status: String, val total: BigDecimal, val currency: String,
    val date: String, val city: String, val address: String, val history: List<OrderStatusEvent>,
) {
    val past get() = status in setOf("delivered", "done", "cancelled")

    companion object {
        fun load(session: CustomerAppSession): List<CustomerOrder> {
            val response = CustomerStoreApi.function("customer-orders", session,
                JSONObject().put("action", "list").put("limit", 30))
            val orders = response.optJSONArray("orders") ?: throw StoreApiError("invalid_order_response")
            return (0 until orders.length()).mapNotNull { orders.optJSONObject(it)?.asOrder() }
        }

        private fun JSONObject.asOrder(): CustomerOrder? {
            val id = optString("order_id").takeIf(CartRules::validId) ?: return null
            val number = optString("public_order_number").takeIf { it.matches(Regex("[0-9]{5}-[0-9]{5}")) }
                ?: optLong("order_number").toString()
            val currency = optString("currency").takeIf { it.matches(Regex("[A-Z]{3}")) } ?: return null
            val total = NativeCatalog.money(this, "total") ?: return null
            val events = optJSONArray("status_history")
            val history = (0 until (events?.length() ?: 0)).mapNotNull { index ->
                events?.optJSONObject(index)?.let { OrderStatusEvent(it.optString("status"), it.optString("created_at")) }
            }
            return CustomerOrder(id, number, optString("status"), total, currency,
                optString("created_at"), optional("city"), optional("delivery_address"), history)
        }

        private fun JSONObject.optional(key: String) = if (isNull(key)) "" else optString(key)
    }
}

private data class OrderLine(val title: String, val variant: String, val quantity: Int, val amount: BigDecimal) {
    companion object {
        fun load(session: CustomerAppSession, order: CustomerOrder): List<OrderLine> {
            val response = CustomerStoreApi.function("customer-orders", session,
                JSONObject().put("action", "items").put("order_id", order.id))
            val rows = response.optJSONArray("items") ?: throw StoreApiError("invalid_order_response")
            return (0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                val amount = NativeCatalog.money(row, "line_total") ?: return@mapNotNull null
                val variant = if (row.isNull("variant_title")) "" else row.optString("variant_title")
                OrderLine(row.optString("title"), variant, row.optInt("quantity"), amount)
            }
        }
    }
}

private enum class OrdersFilter { All, Active, Delivered, Cancelled }

class AndroidOrdersActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        val cart = NativeCartStore(this)
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    var cartCount by remember { mutableIntStateOf(cart.read().sumOf(CartLine::quantity)) }
                    LifecycleResumeEffect(Unit) {
                        cartCount = cart.read().sumOf(CartLine::quantity)
                        onPauseOrDispose { }
                    }
                    StorefrontScreenChrome(ar, dark, links, 3, cartCount, showSearch = false) { insets ->
                        CustomerOrdersScreen(ar, links::account, Modifier.padding(insets))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CustomerOrdersScreen(ar: Boolean, signIn: () -> Unit, modifier: Modifier = Modifier) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val session by AppCustomerSession.state.collectAsStateWithLifecycle()
    val account = session?.takeIf { it.accessToken() != null }
    var refresh by remember { mutableIntStateOf(0) }
    var selectedId by rememberSaveable(account?.customerId) { mutableStateOf<String?>(null) }
    var filter by rememberSaveable { mutableStateOf(OrdersFilter.All) }
    LifecycleResumeEffect(Unit) {
        refresh++
        onPauseOrDispose { }
    }
    LaunchedEffect(session) {
        session?.let { delay(it.remaining()); AppCustomerSession.expire(it) }
    }
    val orders by key(account?.customerId) {
        produceState<Result<List<CustomerOrder>>?>(null, account, refresh) {
            value = null
            if (account != null) value = loadOrders(account) { CustomerOrder.load(account) }
        }
    }
    val chosen = orders?.getOrNull()?.firstOrNull { it.id == selectedId }
    val orderLines by key(account?.customerId, chosen?.id) {
        produceState<Result<List<OrderLine>>?>(null, account, chosen, refresh) {
            value = null
            if (account != null && chosen != null) value = loadOrders(account) { OrderLine.load(account, chosen) }
        }
    }
    BackHandler(selectedId != null) { selectedId = null }
    LazyColumn(modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = if (account == null) 40.dp else 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        when {
            account == null -> item { OrdersSignIn(ar, signIn) }
            orders == null -> item { CircularProgressIndicator(Modifier.size(24.dp)) }
            orders?.isFailure == true -> item {
                Text(l("Could not load your orders.", "تعذّر تحميل طلباتك."))
                TextButton(onClick = { refresh++ }) { Text(l("Try again", "أعد المحاولة")) }
            }
            chosen != null -> {
                item {
                    TextButton(onClick = { selectedId = null }) { Text(l("Back to orders", "العودة إلى الطلبات")) }
                    Text("#${chosen.number}", fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                    OrderPanel {
                        Text(statusTitle(chosen.status, ar), style = MaterialTheme.typography.titleLarge)
                        Text(orderMoney(chosen.total, chosen.currency), fontWeight = FontWeight.Bold)
                        listOf(chosen.city, chosen.address).filter(String::isNotBlank).forEach { Text(it) }
                        if (chosen.history.isNotEmpty()) {
                            HorizontalDivider()
                            Text(l("Order progress", "تقدّم الطلب"), fontWeight = FontWeight.Bold)
                            chosen.history.forEach { event ->
                                Text(statusTitle(event.status, ar) + " · " + orderDate(event.date, ar))
                            }
                        }
                    }
                }
                when {
                    orderLines == null -> item { CircularProgressIndicator(Modifier.size(24.dp)) }
                    orderLines?.isFailure == true -> item {
                        Text(l("Could not load order items.", "تعذّر تحميل منتجات الطلب."))
                        TextButton(onClick = { refresh++ }) { Text(l("Try again", "أعد المحاولة")) }
                    }
                    else -> items(orderLines?.getOrNull().orEmpty()) { line ->
                        OrderPanel {
                            Text(line.title, fontWeight = FontWeight.Bold)
                            if (line.variant.isNotBlank()) Text(line.variant)
                            Text("${line.quantity} × · ${orderMoney(line.amount, chosen.currency)}")
                        }
                    }
                }
            }
            else -> {
                val all = orders?.getOrNull().orEmpty()
                val visible = when (filter) {
                    OrdersFilter.All -> all
                    OrdersFilter.Active -> all.filterNot(CustomerOrder::past)
                    OrdersFilter.Delivered -> all.filter { it.status in setOf("delivered", "done") }
                    OrdersFilter.Cancelled -> all.filter { it.status == "cancelled" }
                }
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically) {
                        Text(l("My orders", "طلباتي"), fontSize = 24.sp, fontWeight = FontWeight.SemiBold)
                        TextButton(onClick = { refresh++ }) { Text(l("Refresh", "تحديث")) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        val labels = listOf(l("All", "الكل"), l("Active", "الحالية"),
                            l("Delivered", "المسلّمة"), l("Cancelled", "الملغاة"))
                        OrdersFilter.entries.forEachIndexed { index, option ->
                            FilterChip(selected = filter == option, onClick = { filter = option },
                                label = { Text(labels[index]) })
                        }
                    }
                }
                if (visible.isEmpty()) item {
                    OrderPanel { Text(l("No orders to show.", "لا توجد طلبات لعرضها.")) }
                }
                items(visible, key = CustomerOrder::id) { order ->
                    OrderPanel(onClick = { selectedId = order.id }) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("#${order.number}", fontWeight = FontWeight.ExtraBold)
                            Text(statusTitle(order.status, ar), color = MaterialTheme.colorScheme.primary)
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(orderDate(order.date, ar))
                            Text(orderMoney(order.total, order.currency), fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun OrdersSignIn(ar: Boolean, signIn: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val title = if (ar) "سجّل الدخول لعرض طلباتك" else "Sign in to view your orders"
    Surface(Modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp), color = colors.surfaceVariant,
        border = BorderStroke(1.dp, colors.outline)) {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 56.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(painterResource(R.drawable.ic_store_receipt), null, Modifier.size(48.dp),
                tint = colors.onSurfaceVariant.copy(alpha = .3f))
            Text(title, fontSize = 20.sp, lineHeight = 28.sp, fontWeight = FontWeight.SemiBold,
                letterSpacing = (-.5).sp, textAlign = TextAlign.Center)
            Text(if (ar) "اطّلع على طلباتك السابقة وحالتها وتفاصيلها." else "See your past orders, their status, and details.",
                fontSize = 14.sp, lineHeight = 20.sp, color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
            Button(onClick = signIn, shape = RoundedCornerShape(12.dp)) {
                Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

private suspend fun <T> loadOrders(session: CustomerAppSession, load: () -> T): Result<T> = try {
    Result.success(withContext(Dispatchers.IO) { load() })
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(session)
    Result.failure(e)
}

@Composable
private fun OrderPanel(onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    val color = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(14.dp)
    val border = BorderStroke(1.dp, color.outline)
    val body: @Composable () -> Unit = {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
    if (onClick == null) Surface(Modifier.fillMaxWidth(), shape, color.surface, border = border, content = body)
    else Surface(onClick, Modifier.fillMaxWidth(), shape = shape, color = color.surface, border = border, content = body)
}

private fun statusTitle(status: String, ar: Boolean): String {
    val labels = when (status) {
        "new" -> "Received" to "تم استلام الطلب"
        "confirmed" -> "Confirmed" to "تم التأكيد"
        "processing" -> "Preparing" to "قيد التحضير"
        "ready" -> "Ready" to "جاهز"
        "out_for_delivery" -> "On the way" to "في الطريق"
        "delivered", "done" -> "Delivered" to "تم التوصيل"
        "cancelled" -> "Cancelled" to "ملغي"
        else -> return status.replace('_', ' ')
    }
    return if (ar) labels.second else labels.first
}

private fun orderMoney(amount: BigDecimal, currency: String) = productMoney(amount, currency, ar = false)

private fun orderDate(value: String, ar: Boolean): String {
    val parser = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.ROOT)
    parser.timeZone = java.util.TimeZone.getTimeZone("UTC")
    val date = runCatching { parser.parse(value) }.getOrNull() ?: return value
    val locale = if (ar) java.util.Locale.forLanguageTag("ar-LB") else java.util.Locale.UK
    return java.text.SimpleDateFormat("d MMM yyyy, HH:mm", locale).format(date)
}
