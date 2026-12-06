package store.spacecallapp.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalDensity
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
private data class OrderPreview(val title: String, val quantity: Int, val image: String)
private data class CustomerOrder(
    val id: String, val number: String, val status: String, val total: BigDecimal, val currency: String,
    val date: String, val city: String, val address: String, val history: List<OrderStatusEvent>,
    val completed: String, val payment: String, val paymentStatus: String,
    val subtotal: BigDecimal?, val shipping: BigDecimal?, val discount: BigDecimal?,
    val previews: List<OrderPreview>, val itemCount: Int,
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
            val previews = optJSONArray("preview_items")
            val previewItems = (0 until (previews?.length() ?: 0)).mapNotNull { index ->
                previews?.optJSONObject(index)?.let { OrderPreview(it.optString("title"),
                    it.optInt("quantity"), it.optional("image_url")) }
            }
            return CustomerOrder(id, number, optString("status"), total, currency,
                optString("created_at"), optional("city"), optional("delivery_address"), history,
                optional("completed_at"), optional("payment_method"), optional("payment_status"),
                NativeCatalog.money(this, "subtotal"), NativeCatalog.money(this, "shipping_total"),
                NativeCatalog.money(this, "discount_total"), previewItems, optInt("item_count"))
        }

        private fun JSONObject.optional(key: String) = if (isNull(key)) "" else optString(key)
    }
}

private data class OrderLine(val title: String, val variant: String, val quantity: Int, val amount: BigDecimal, val image: String, val unitPrice: BigDecimal?) {
    companion object {
        fun load(session: CustomerAppSession, order: CustomerOrder): List<OrderLine> {
            val response = CustomerStoreApi.function("customer-orders", session,
                JSONObject().put("action", "items").put("order_id", order.id))
            val rows = response.optJSONArray("items") ?: throw StoreApiError("invalid_order_response")
            return (0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                val amount = NativeCatalog.money(row, "line_total") ?: return@mapNotNull null
                val variant = if (row.isNull("variant_title")) "" else row.optString("variant_title")
                OrderLine(row.optString("title"), variant, row.optInt("quantity"), amount,
                    if (row.isNull("image_url")) "" else row.optString("image_url"), NativeCatalog.money(row, "unit_price"))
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
                    StorefrontScreenChrome(ar, dark, links, StoreNavTab.Account, cartCount, showSearch = false) { insets ->
                        CustomerOrdersScreen(ar, links::account, links::shop, Modifier.padding(insets))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun CustomerOrdersScreen(ar: Boolean, signIn: () -> Unit, browse: () -> Unit, modifier: Modifier = Modifier) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val session by AppCustomerSession.state.collectAsStateWithLifecycle()
    val account = session?.takeIf { it.accessToken() != null }
    // Private order data is retained only within this screen and the exact session.
    var orders by remember(account) { mutableStateOf<List<CustomerOrder>?>(null) }
    var loadFailed by remember(account) { mutableStateOf(false) }
    var refreshing by remember(account) { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    var resumed by remember { mutableStateOf(false) }
    var selectedId by remember(account) { mutableStateOf<String?>(null) }
    var filter by rememberSaveable { mutableStateOf(OrdersFilter.All) }
    val images = remember { PublicHomeRepository() }
    LifecycleResumeEffect(Unit) {
        resumed = true
        onPauseOrDispose { resumed = false }
    }
    LaunchedEffect(session) {
        session?.let { delay(it.remaining()); AppCustomerSession.expire(it) }
    }
    LaunchedEffect(account, resumed, refresh) {
        if (account == null || !resumed) return@LaunchedEffect
        try {
            do {
                refreshing = true
                val result = loadOrders(account) { CustomerOrder.load(account) }
                if (result.isSuccess) orders = result.getOrThrow()
                loadFailed = result.isFailure
                refreshing = false
                // Same foreground refresh cadence as the website. Keep the previous UI visible.
                delay(10_000)
            } while (account.accessToken() != null)
        } finally { refreshing = false }
    }
    val chosen = orders?.firstOrNull { it.id == selectedId }
    val orderLines by key(account, chosen?.id) {
        produceState<Result<List<OrderLine>>?>(null, account, chosen?.id, chosen?.itemCount, chosen?.total, chosen?.previews, refresh) {
            if (account != null && chosen != null) value = loadOrders(account) { OrderLine.load(account, chosen) }
        }
    }
    BackHandler(selectedId != null) { selectedId = null }
    val colors = MaterialTheme.colorScheme
    LazyColumn(modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = StorefrontLayout.gutter, end = StorefrontLayout.gutter, top = if (account == null) 40.dp else 28.dp, bottom = StorefrontLayout.sectionGap),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        when {
            account == null -> item { OrdersSignIn(ar, signIn) }
            orders == null && !loadFailed -> item { StorefrontLoading(l("Loading your orders…", "جارٍ تحميل طلباتك…")) }
            orders == null -> item {
                StorefrontFeedback(R.drawable.ic_store_orders, l("Could not load your orders.", "تعذّر تحميل طلباتك."),
                    actionLabel = l("Try again", "أعد المحاولة")) { refresh++ }
            }
            else -> {
                if (loadFailed) item {
                    Text(l("Showing last loaded orders. Refresh failed.", "نعرض آخر الطلبات المحمّلة. تعذّر التحديث."),
                        color = colors.error, fontSize = 12.sp)
                }
                if (chosen != null) {
                    item {
                        TextButton(onClick = { selectedId = null }) { Text(l("Back to orders", "العودة إلى الطلبات")) }
                        OrderPanel {
                            OrderHeader(chosen, ar, detailed = true)
                            Spacer(Modifier.height(12.dp))
                            OrderProgress(chosen, ar, detailed = true)
                        }
                    }
                    item {
                        OrderPanel {
                            Text(l("Delivery & payment", "معلومات التوصيل والدفع"), fontWeight = FontWeight.SemiBold)
                            OrderInfo(R.drawable.ic_store_pin, l("Delivery", "التوصيل"),
                                chosen.city.ifBlank { l("Saved address", "العنوان المحفوظ") }, chosen.address)
                            OrderInfo(R.drawable.ic_store_payment, l("Payment", "الدفع"),
                                paymentLabel(chosen.payment, ar), chosen.paymentStatus.replace('_', ' '))
                        }
                    }
                    item {
                        OrderPanel {
                            Text(l("Your order", "طلبك"), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            Text(l("${chosen.itemCount} items", "${chosen.itemCount} عناصر"), color = colors.onSurfaceVariant, fontSize = 12.sp)
                            when {
                                orderLines == null -> LinearProgressIndicator(Modifier.fillMaxWidth())
                                orderLines?.isFailure == true -> {
                                    Text(l("Could not load order items.", "تعذّر تحميل منتجات الطلب."), color = colors.error)
                                    TextButton(onClick = { refresh++ }) { Text(l("Try again", "أعد المحاولة")) }
                                }
                                else -> orderLines?.getOrNull().orEmpty().forEach { line ->
                                    HorizontalDivider(color = colors.outlineVariant)
                                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                        OrderPhoto(line.image, images, 64)
                                        Column(Modifier.weight(1f)) {
                                            Text(line.title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                                            if (line.variant.isNotBlank() && !line.variant.equals("Default Title", true))
                                                Text(line.variant, color = colors.onSurfaceVariant, fontSize = 12.sp)
                                            Text("×${line.quantity}" + (line.unitPrice?.let { " · " + orderMoney(it, chosen.currency) } ?: ""),
                                                color = colors.primary, style = MaterialTheme.typography.bodyMedium)
                                            Text(orderMoney(line.amount, chosen.currency), fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    item {
                        OrderPanel {
                            Text(l("Order summary", "ملخص الدفع"), fontWeight = FontWeight.SemiBold)
                            chosen.subtotal?.let { OrderPrice(l("Subtotal", "المجموع الفرعي"), it, chosen.currency) }
                            chosen.shipping?.let { OrderPrice(l("Delivery", "رسوم التوصيل"), it, chosen.currency) }
                            chosen.discount?.takeIf { it.signum() > 0 }?.let { OrderPrice(l("Discount", "الخصم"), it.negate(), chosen.currency) }
                            HorizontalDivider()
                            OrderPrice(l("Total", "الإجمالي"), chosen.total, chosen.currency, true)
                        }
                    }
                } else {
                    val all = orders.orEmpty()
                    val active = all.filterNot(CustomerOrder::past)
                    val past = all.filter(CustomerOrder::past)
                    val groups = when (filter) {
                        OrdersFilter.All -> listOf(l("Active orders", "الطلبات الحالية") to active, l("Past orders", "الطلبات السابقة") to past)
                        OrdersFilter.Active -> listOf(l("Active orders", "الطلبات الحالية") to active)
                        OrdersFilter.Delivered -> listOf(l("Delivered orders", "الطلبات المستلمة") to all.filter { it.status in setOf("delivered", "done") })
                        OrdersFilter.Cancelled -> listOf(l("Cancelled orders", "الطلبات الملغاة") to all.filter { it.status == "cancelled" })
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(l("My orders", "طلباتي"), Modifier.semantics { heading() },
                                    style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.ExtraBold)
                            }
                            TextButton(onClick = { refresh++ }, enabled = !refreshing) { Text(l("Refresh", "تحديث")) }
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(StorefrontLayout.inlineGap)) {
                            val labels = listOf(l("All", "الكل"), l("Active", "الحالية"), l("Delivered", "المسلّمة"), l("Cancelled", "الملغاة"))
                            OrdersFilter.entries.forEachIndexed { index, option ->
                                FilterChip(selected = filter == option, onClick = { filter = option },
                                    modifier = Modifier.heightIn(min = StorefrontLayout.minTouch),
                                    label = { Text(labels[index]) }, shape = CircleShape)
                            }
                        }
                    }
                    if (groups.all { it.second.isEmpty() }) item {
                        val empty = if (all.isEmpty()) l("You haven't placed any orders yet.", "ما عندك طلبات بعد.")
                            else l("No orders with this status", "لا توجد طلبات بهذه الحالة")
                        StorefrontFeedback(R.drawable.ic_store_orders, empty,
                            actionLabel = if (all.isEmpty()) l("Browse products", "تصفّح المنتجات") else "",
                            action = browse.takeIf { all.isEmpty() })
                    }
                    groups.filter { it.second.isNotEmpty() }.forEach { (label, group) ->
                        item {
                            Text(label, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold)
                        }
                        items(group, key = CustomerOrder::id) { order ->
                            OrderPanel(onClick = { selectedId = order.id }) {
                                OrderHeader(order, ar)
                                Spacer(Modifier.height(8.dp))
                                OrderProgress(order, ar, detailed = false)
                                Spacer(Modifier.height(8.dp))
                                order.previews.forEach { preview ->
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                        OrderPhoto(preview.image, images, 44)
                                        Text(preview.title, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text("×${preview.quantity}", color = colors.primary, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                                    }
                                }
                                if (order.previews.isEmpty()) Text(l("Tap to view order items", "اضغط لعرض عناصر الطلب"), color = colors.onSurfaceVariant)
                                val other = (order.itemCount - order.previews.size).coerceAtLeast(0)
                                if (other > 0) Text(l("+$other other items", "+$other عناصر أخرى"), color = colors.onSurfaceVariant, fontSize = 12.sp)
                                HorizontalDivider()
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(order.city.takeIf(String::isNotBlank)?.let { l("Delivery · ", "التوصيل · ") + it } ?: paymentLabel(order.payment, ar),
                                        Modifier.weight(1f), color = colors.onSurfaceVariant, fontSize = 12.sp, maxLines = 2)
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(l("Total", "المجموع"), color = colors.onSurfaceVariant, fontSize = 12.sp)
                                        Text(orderMoney(order.total, order.currency), fontSize = 16.sp, fontWeight = FontWeight.Bold)
                                    }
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
private fun OrderPhoto(url: String, images: HomeRepository, size: Int) {
    val colors = MaterialTheme.colorScheme
    Box(Modifier.size(size.dp), contentAlignment = Alignment.Center) {
        if (url.isBlank()) Surface(Modifier.fillMaxSize(), shape = RoundedCornerShape(12.dp), color = colors.surfaceVariant) {
            Box(contentAlignment = Alignment.Center) {
                Icon(painterResource(R.drawable.ic_header_category_package), null, Modifier.size(22.dp), tint = colors.onSurfaceVariant)
            }
        } else ShopPhoto(url, images, Modifier.fillMaxSize(), artwork = Modifier.padding(4.dp))
    }
}

@Composable
private fun OrderInfo(icon: Int, label: String, title: String, detail: String) {
    val colors = MaterialTheme.colorScheme
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(Modifier.size(36.dp), shape = CircleShape, color = colors.surfaceVariant) {
            Box(contentAlignment = Alignment.Center) { Icon(painterResource(icon), null, Modifier.size(16.dp), tint = colors.onSurfaceVariant) }
        }
        Column(Modifier.weight(1f)) {
            Text(label, fontSize = 12.sp, color = colors.onSurfaceVariant)
            Text(title, fontWeight = FontWeight.SemiBold)
            if (detail.isNotBlank()) Text(detail, fontSize = 12.sp, color = colors.onSurfaceVariant)
        }
    }
}

@Composable
private fun OrderPrice(label: String, value: BigDecimal, currency: String, strong: Boolean = false) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val color = if (strong) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
        val weight = if (strong) FontWeight.Bold else FontWeight.Normal
        if (useStackedOrderLayout(maxWidth.value, LocalDensity.current.fontScale)) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(label, color = color, fontWeight = weight)
                Text(orderMoney(value, currency), color = color, fontWeight = weight)
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(StorefrontLayout.inlineGap)) {
                Text(label, Modifier.weight(1f), color = color, fontWeight = weight)
                Text(orderMoney(value, currency), color = color, fontWeight = weight)
            }
        }
    }
}

private fun paymentLabel(payment: String, ar: Boolean) = when (payment) {
    "cash_on_delivery" -> if (ar) "الدفع عند الاستلام" else "Cash on delivery"
    "whish_money" -> "Whish Money"
    "" -> if (ar) "غير محدد" else "Not specified"
    else -> payment.replace('_', ' ')
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OrderHeader(order: CustomerOrder, ar: Boolean, detailed: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Column {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text((if (ar) "طلب" else "Order") + " #${order.number}", fontWeight = FontWeight.Bold,
                style = if (detailed) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium)
            val tone = orderTone(order.status)
            Surface(shape = CircleShape, color = tone.copy(alpha = .12f)) {
                Text(statusTitle(order.status, ar), Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                    color = tone, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Text(orderDate(order.date, ar), fontSize = 12.sp, color = colors.onSurfaceVariant)
    }
}

@Composable
private fun orderTone(status: String): Color {
    val colors = MaterialTheme.colorScheme
    val dark = colors.background.red < .3f
    return when (status) {
        "delivered", "done" -> colors.tertiary
        "cancelled" -> colors.error
        "processing" -> if (dark) Color(0xFFFCD34D) else Color(0xFF92400E)
        "out_for_delivery" -> if (dark) Color(0xFFC4B5FD) else Color(0xFF6D28D9)
        else -> colors.primary
    }
}

@Composable
private fun OrderProgress(order: CustomerOrder, ar: Boolean, detailed: Boolean) {
    val colors = MaterialTheme.colorScheme
    val current = orderStageIndex(order.status)
    if (order.status == "cancelled") {
        Surface(shape = RoundedCornerShape(12.dp), color = colors.error.copy(alpha = .10f)) {
            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(if (ar) "تم إلغاء الطلب" else "Order cancelled", color = colors.error, fontWeight = FontWeight.SemiBold)
                order.history.firstOrNull { it.status == "cancelled" }?.let { Text(orderTime(it.date, ar), color = colors.error, style = MaterialTheme.typography.bodyMedium) }
            }
        }
        return
    }
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val dot = if (detailed) 32.dp else 12.dp
    val labels = if (ar) listOf("تم الاستلام", "قيد التحضير", "جاهز", "في الطريق", "تم التوصيل")
        else listOf("Received", "Preparing", "Ready", "On the way", "Delivered")
    val icons = listOf(R.drawable.ic_store_receipt, R.drawable.ic_header_category_package,
        R.drawable.ic_header_category_package, R.drawable.ic_store_bike, R.drawable.ic_store_bag)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        if (detailed && useStackedOrderLayout(maxWidth.value, LocalDensity.current.fontScale)) {
            Column(verticalArrangement = Arrangement.spacedBy(StorefrontLayout.inlineGap)) {
                labels.forEachIndexed { i, label ->
                    val complete = current > i || current == 4
                    val active = current == i && !complete
                    val state = when {
                        complete -> if (ar) "مكتمل" else "Complete"
                        active -> if (ar) "المرحلة الحالية" else "Current stage"
                        else -> if (ar) "بانتظار التحديث" else "Pending"
                    }
                    val tone = if (complete) colors.tertiary else if (active) orderTone(order.status) else colors.onSurfaceVariant
                    val time = orderStageTime(order, i, ar)
                    Row(horizontalArrangement = Arrangement.spacedBy(StorefrontLayout.inlineGap)) {
                        Icon(painterResource(icons[i]), null, Modifier.size(22.dp), tint = tone)
                        Column(Modifier.weight(1f)) {
                            Text(label, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
                            Text(listOfNotNull(state, time.takeIf(String::isNotBlank)).joinToString(" · "),
                                style = MaterialTheme.typography.bodyMedium, color = tone)
                        }
                    }
                }
            }
            return@BoxWithConstraints
        }
        Canvas(Modifier.fillMaxWidth().height(dot)) {
            val start = size.width * .1f
            val end = size.width * .9f
            val origin = if (rtl) end else start
            val target = origin + (if (rtl) -1 else 1) * (end - start) * current.coerceAtLeast(0) / 4
            drawLine(colors.outlineVariant, Offset(start, center.y), Offset(end, center.y), strokeWidth = 2.dp.toPx())
            if (current >= 0) drawLine(colors.tertiary, Offset(origin, center.y), Offset(target, center.y), strokeWidth = 2.dp.toPx())
        }
        Row(Modifier.fillMaxWidth()) {
            labels.forEachIndexed { i, label ->
                val complete = current > i || current == 4
                val active = current == i && !complete
                val tone = if (complete) colors.tertiary else if (active) orderTone(order.status) else colors.outlineVariant
                Column(Modifier.weight(1f).semantics {
                    contentDescription = label + if (complete) (if (ar) "، مكتمل" else ", complete")
                        else if (active) (if (ar) "، المرحلة الحالية" else ", current stage") else ""
                }, horizontalAlignment = Alignment.CenterHorizontally) {
                    Surface(Modifier.size(dot), shape = CircleShape, color = if (complete || active) tone else colors.surfaceVariant,
                        border = BorderStroke(1.dp, tone)) {
                        Box(contentAlignment = Alignment.Center) {
                            if (complete) Text("✓", color = colors.onTertiary, fontSize = if (detailed) 16.sp else 9.sp, lineHeight = 12.sp)
                            else if (detailed) Icon(painterResource(icons[i]), null, Modifier.size(16.dp),
                                tint = if (active) (if (order.status == "processing" || order.status == "out_for_delivery") (if (colors.background.red < .3f) Color.Black else Color.White) else colors.onPrimary) else colors.onSurfaceVariant)
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(label, textAlign = TextAlign.Center, fontSize = if (detailed) 10.sp else 9.sp,
                        lineHeight = 12.sp, fontWeight = FontWeight.SemiBold,
                        color = if (complete || active) tone else colors.onSurfaceVariant)
                    if (detailed) {
                        Text(orderStageTime(order, i, ar).ifBlank { "—" }, fontSize = 11.sp, color = colors.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

private fun orderStageTime(order: CustomerOrder, stage: Int, ar: Boolean): String {
    val date = order.history.firstOrNull { orderStageIndex(it.status) == stage }?.date
        ?: when (stage) { 0 -> order.date; 4 -> order.completed; else -> "" }
    return orderTime(date, ar)
}

private fun orderTime(value: String, ar: Boolean): String {
    if (value.isBlank()) return ""
    val parser = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.ROOT)
    parser.timeZone = java.util.TimeZone.getTimeZone("UTC")
    val date = runCatching { parser.parse(value) }.getOrNull() ?: return ""
    return java.text.SimpleDateFormat("HH:mm", if (ar) java.util.Locale.forLanguageTag("ar-LB") else java.util.Locale.UK).format(date)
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
                style = MaterialTheme.typography.bodyLarge, color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
            StorefrontPrimaryAction(title, signIn)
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
    val shape = RoundedCornerShape(16.dp)
    val border = BorderStroke(1.dp, color.outline)
    val body: @Composable () -> Unit = {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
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
