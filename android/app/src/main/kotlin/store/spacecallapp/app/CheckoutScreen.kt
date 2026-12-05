package store.spacecallapp.app

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextDirection
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import kotlinx.coroutines.delay
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private sealed interface DeliverySetting {
    data object Loading : DeliverySetting
    data object Unavailable : DeliverySetting
    data class Loaded(val rawValue: String?) : DeliverySetting
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CheckoutScreen(
    subtotal: CartSubtotal?, items: List<CheckoutItem>, lines: List<CartLine>, catalog: NativeCatalog,
    model: CheckoutOrderModel, ar: Boolean, back: () -> Unit, refreshCart: () -> Unit,
    signIn: () -> Unit, seeOrders: () -> Unit, modifier: Modifier = Modifier,
) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val submission by model.submission.collectAsStateWithLifecycle()
    val session by AppCustomerSession.state.collectAsStateWithLifecycle()
    val account = session?.takeIf { it.accessToken() != null }
    LaunchedEffect(session) {
        session?.let { delay(it.remaining()); AppCustomerSession.expire(it) }
    }
    val sending = submission == CheckoutSubmission.Sending
    val failure = submission as? CheckoutSubmission.Failed
    val formLocked = sending || failure?.canRetry == true
    val quantity = lines.sumOf { it.quantity }
    var retry by remember { mutableIntStateOf(0) }
    fun recheck() { refreshCart(); retry++ }
    val setting by produceState<DeliverySetting>(DeliverySetting.Loading, catalog, retry) {
        value = DeliverySetting.Loading
        value = withContext(Dispatchers.IO) {
            try {
                val settings = catalog.publicCms().optJSONObject("settings")
                if (settings == null) DeliverySetting.Unavailable else {
                    val raw = settings.opt("delivery_fee")
                    DeliverySetting.Loaded(when (raw) {
                        null -> null
                        org.json.JSONObject.NULL -> null
                        is String, is Number -> raw.toString()
                        else -> ""
                    })
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { DeliverySetting.Unavailable }
        }
    }
    val summary = (setting as? DeliverySetting.Loaded)?.let {
        CheckoutRules.summary(subtotal, it.rawValue)
    }

    // Intentionally not rememberSaveable: no names, phone numbers or addresses in saved state.
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var landmark by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var payment by remember { mutableStateOf(CheckoutPayment.Cash) }
    var location by remember(account?.customerId) { mutableStateOf<DeliveryPoint?>(null) }
    var locating by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var choosingAddress by remember(account?.customerId) { mutableStateOf(false) }
    var selectedAddress by remember(account?.customerId) { mutableStateOf<CheckoutAddress?>(null) }
    var addressRetry by remember { mutableIntStateOf(0) }
    var formOwner by remember { mutableStateOf(account?.customerId) }
    LaunchedEffect(account?.customerId) {
        val customer = account?.customerId
        if (formOwner != null && customer != null && formOwner != customer) {
            name = ""
            phone = ""
            city = ""
            address = ""
            landmark = ""
            notes = ""
            message = ""
            payment = CheckoutPayment.Cash
            model.reset()
        }
        if (customer != null) formOwner = customer
    }

    fun locate() {
        if (locating) return
        locating = true
        message = ""
        scope.launch {
            try {
                location = CheckoutLocation.locate(context)
                if (location == null) message = l("Your location could not be determined.", "تعذّر تحديد موقعك.")
            } finally {
                locating = false
            }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (CheckoutLocation.granted(context)) locate()
        else message = l("Location access was denied. You can enter your address manually.",
            "تم رفض إذن الموقع. يمكنك إدخال عنوانك يدويًا.")
    }

    LaunchedEffect(failure) {
        if (failure?.code in setOf("pricing_changed", "insufficient_stock", "product_or_variant_unavailable")) recheck()
    }

    if (choosingAddress && account != null) {
        val addresses by produceState<Result<List<CheckoutAddress>>?>(null, account, addressRetry) {
            value = null
            value = try { Result.success(withContext(Dispatchers.IO) { CheckoutAddress.load(account) }) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Result.failure(e) }
        }
        AlertDialog(onDismissRequest = { choosingAddress = false },
            title = { Text(l("Saved addresses", "العناوين المحفوظة")) },
            text = {
                Column(Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState())) {
                    when {
                        addresses == null -> CircularProgressIndicator(Modifier.size(24.dp))
                        addresses?.isFailure == true -> {
                            Text(l("Could not load your addresses.", "تعذّر تحميل عناوينك."))
                            TextButton(onClick = { addressRetry++ }) { Text(l("Try again", "أعد المحاولة")) }
                        }
                        addresses?.getOrNull().isNullOrEmpty() -> Text(l("You have no saved addresses.", "لا توجد عناوين محفوظة."))
                        else -> addresses?.getOrNull()?.forEach { saved ->
                            TextButton(modifier = Modifier.fillMaxWidth(), onClick = {
                                selectedAddress = saved
                                city = saved.city.ifBlank { city }.take(80)
                                address = saved.detail.take(380)
                                phone = saved.phone.ifBlank { phone }.take(30)
                                location = saved.location
                                choosingAddress = false
                            }) {
                                Column(Modifier.fillMaxWidth()) {
                                    Text(saved.title, fontWeight = FontWeight.Bold)
                                    Text(saved.detail, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { choosingAddress = false }) { Text(l("Close", "إغلاق")) } })
    }

    val confirmation = submission as? CheckoutSubmission.Confirmed
    if (confirmation != null) {
        Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Surface(shape = RoundedCornerShape(16.dp), color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
                Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Surface(Modifier.size(56.dp), shape = CircleShape, color = colors.tertiary.copy(alpha = .12f)) {
                        Box(contentAlignment = Alignment.Center) { Text("✓", color = colors.tertiary, fontSize = 32.sp) }
                    }
                    Text(l("Your order was saved successfully", "تم حفظ طلبك بنجاح"), fontWeight = FontWeight.ExtraBold,
                        style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                    Text("#${confirmation.order.publicNumber}", color = colors.onSurfaceVariant, fontWeight = FontWeight.SemiBold)
                    HorizontalDivider()
                    CheckoutTotalRow(l("Final total", "الإجمالي النهائي"),
                        productMoney(confirmation.order.amount, confirmation.order.currency, ar), true)
                    if (!confirmation.cartSynced) Text(l("The order was received. Check your bag before ordering again.",
                        "تم استلام الطلب. راجع سلتك قبل الطلب مرة أخرى."))
                    Button(onClick = seeOrders, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        shape = RoundedCornerShape(8.dp)) { Text(l("Track my order", "تتبّع طلبي")) }
                    TextButton(onClick = back) { Text(l("Back to bag", "العودة إلى السلة")) }
                }
            }
        }
        return
    }

    val waitingForRetry = failure?.canRetry == true
    val canPay = payment != CheckoutPayment.Whish || BuildConfig.WHISH_ACCOUNT.isNotBlank()
    val scroll = rememberScrollState()
    val remoteMessage = failure?.let { checkoutFailure(it.code, ar) }.orEmpty()
    Column(modifier.fillMaxSize().imePadding()) {
    Column(
        Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll)
            .padding(start = 12.dp, end = 12.dp, top = 20.dp, bottom = 24.dp),
    ) {
        TextButton(onClick = back, enabled = !sending) { Text(l("Back to bag", "العودة إلى السلة")) }
        FlowRow(verticalArrangement = Arrangement.spacedBy(4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(l("Checkout", "إتمام الطلب"), style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Black, fontSize = 28.sp, letterSpacing = (-.98).sp)
            Surface(shape = RoundedCornerShape(50), color = colors.primary.copy(alpha = .07f),
                border = BorderStroke(1.dp, colors.primary.copy(alpha = .20f))) {
                Text(l(if (quantity == 1) "1 product" else "$quantity products", "$quantity منتج"),
                    Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall, color = colors.primary)
            }
        }
        Text(l("Add delivery and payment details to confirm your order.", "أضف بيانات التوصيل والدفع لتأكيد طلبك."),
            color = colors.onSurfaceVariant, fontSize = 14.sp)
        Spacer(Modifier.height(16.dp))
        Surface(shape = RoundedCornerShape(8.dp), color = colors.surface,
            border = BorderStroke(1.dp, colors.outlineVariant)) {
            Column {
                Surface(color = colors.surfaceVariant.copy(alpha = .5f)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Surface(Modifier.size(36.dp), shape = RoundedCornerShape(6.dp), color = colors.background,
                                border = BorderStroke(1.dp, colors.tertiary.copy(alpha = .15f))) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(painterResource(R.drawable.ic_store_chat), null, Modifier.size(18.dp), tint = colors.tertiary)
                                }
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Surface(shape = CircleShape, color = colors.tertiary.copy(alpha = .08f)) {
                                    Text(l("STEP 2 OF 3", "الخطوة 2 من 3"), Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                        fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, color = colors.tertiary)
                                }
                                Text(l("Delivery & checkout", "بيانات التوصيل وإتمام الطلب"), fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                                Text(l("Enter your delivery details and choose how to pay.", "أدخل تفاصيل التوصيل واختر طريقة الدفع."),
                                    color = colors.onSurfaceVariant, fontSize = 11.sp, lineHeight = 20.sp)
                            }
                        }
                        Surface(shape = RoundedCornerShape(12.dp), color = colors.background,
                            border = BorderStroke(1.dp, colors.tertiary.copy(alpha = .15f))) {
                            Row(Modifier.fillMaxWidth().padding(10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("✓", color = colors.tertiary, fontWeight = FontWeight.Bold)
                                Text(l("Your order is saved securely before confirmation is shown.", "يُحفظ طلبك بأمان قبل عرض التأكيد."),
                                    fontSize = 11.sp, color = colors.onSurfaceVariant, lineHeight = 16.sp)
                            }
                        }
                    }
                }
                HorizontalDivider(color = colors.outlineVariant)
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                        Text(l("Delivery details", "بيانات التوصيل"), fontWeight = FontWeight.ExtraBold)
                        if (summary != null && !waitingForRetry) {
                            Surface(shape = CircleShape, color = colors.surfaceVariant) {
                                Text(productMoney(summary.total, summary.currency, ar), Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                    fontSize = 10.sp, color = colors.onSurfaceVariant, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                        TextButton(enabled = !formLocked, onClick = {
                            if (account == null) signIn() else choosingAddress = true
                        }) { Text(l("Saved addresses", "العناوين المحفوظة")) }
                    }
                    selectedAddress?.let { saved ->
                        Surface(shape = RoundedCornerShape(16.dp), color = colors.primary.copy(alpha = .035f),
                            border = BorderStroke(1.dp, colors.primary.copy(alpha = .20f))) {
                            Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Surface(Modifier.size(36.dp), shape = CircleShape, color = colors.primary.copy(alpha = .10f)) {
                                    Box(contentAlignment = Alignment.Center) { Icon(painterResource(R.drawable.ic_store_pin), null,
                                        Modifier.size(16.dp), tint = colors.primary) }
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(l("Saved address", "العنوان المحفوظ"), fontSize = 10.sp, color = colors.onSurfaceVariant)
                                    Text(saved.title, fontWeight = FontWeight.ExtraBold)
                                    Text(saved.detail, fontSize = 12.sp, color = colors.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                                TextButton(onClick = { choosingAddress = true }, enabled = !formLocked) { Text(l("Change", "تغيير")) }
                            }
                        }
                    }
                    CheckoutField(l("Full name *", "الاسم الكامل *"), l("e.g. Hussein Ali", "مثال: حسين علي"), name, 80,
                        enabled = !formLocked, update = { name = it }, icon = R.drawable.ic_store_user)
                    CheckoutField(l("Phone number *", "رقم الهاتف *"), "+961 71 000 000", phone, 30,
                        enabled = !formLocked, update = { phone = it }, type = KeyboardType.Phone)
                    CheckoutField(l("Area / city *", "المنطقة / المدينة *"), l("e.g. Saida", "مثال: صيدا"), city, 80,
                        enabled = !formLocked, update = { city = it }, icon = R.drawable.ic_store_pin)
                    CheckoutField(l("Full delivery address *", "العنوان بالتفصيل *"),
                        l("District, street, building and floor", "الحي، الشارع، المبنى والطابق"), address, 380,
                        enabled = !formLocked, update = { address = it }, multiline = true, icon = R.drawable.ic_store_pin)
                    CheckoutField(l("Nearby landmark (optional)", "أقرب نقطة دالة (اختياري)"),
                        l("e.g. Near the main square", "مثال: قرب الساحة الرئيسية"), landmark, 100,
                        enabled = !formLocked, update = { landmark = it }, icon = R.drawable.ic_store_pin)
                    Surface(shape = RoundedCornerShape(12.dp), color = colors.surfaceVariant.copy(alpha = .5f),
                        border = BorderStroke(1.dp, colors.outlineVariant)) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(painterResource(R.drawable.ic_store_pin), null, Modifier.size(16.dp), tint = colors.primary)
                                Text(l("Share delivery location (optional)", "مشاركة موقع التوصيل (اختياري)"), fontWeight = FontWeight.ExtraBold)
                            }
                            Text(l("Attach your location to help the courier find you.", "أرفق موقعك لمساعدة مندوب التوصيل في الوصول إليك."),
                                color = colors.onSurfaceVariant, fontSize = 12.sp)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                OutlinedButton(enabled = !formLocked && !locating, onClick = {
                                    if (CheckoutLocation.granted(context)) locate() else permission.launch(CheckoutLocation.permissions)
                                }, shape = RoundedCornerShape(6.dp)) { Text(l("Use my current location", "استخدم موقعي الحالي"), fontSize = 12.sp) }
                                if (locating) CircularProgressIndicator(Modifier.size(20.dp))
                                if (location != null) TextButton(enabled = !formLocked, onClick = { location = null }) {
                                    Text(l("Remove location", "إزالة الموقع"))
                                }
                            }
                            if (location != null) Text(l("Location attached to this order", "تم إرفاق الموقع بهذا الطلب"), color = colors.tertiary)
                        }
                    }
                    Text(l("Payment method", "طريقة الدفع"), fontWeight = FontWeight.ExtraBold)
                    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        CheckoutPaymentOption(l("Cash on delivery", "الدفع عند الاستلام"),
                            l("Pay in cash when you receive your order.", "ادفع نقدًا عند استلام طلبك."),
                            payment == CheckoutPayment.Cash, !formLocked) { payment = CheckoutPayment.Cash }
                        CheckoutPaymentOption("Whish Money",
                            l("Transfer the order total to the store account.", "حوّل قيمة الطلب إلى حساب المتجر."),
                            payment == CheckoutPayment.Whish, !formLocked) { payment = CheckoutPayment.Whish }
                    }
                    if (payment == CheckoutPayment.Whish) {
                        if (BuildConfig.WHISH_ACCOUNT.isBlank()) {
                            Text(l("Whish Money account is not configured yet.", "حساب Whish Money غير مضبوط بعد."),
                                color = colors.error)
                        } else {
                            SelectionContainer {
                                Text("Whish Money · ${BuildConfig.WHISH_ACCOUNT_NAME}\n${BuildConfig.WHISH_ACCOUNT}")
                            }
                        }
                    }
                    CheckoutField(l("Order notes (optional)", "ملاحظات الطلب (اختياري)"),
                        l("Preferred colour, delivery time, or any request", "لون مفضل، وقت التوصيل، أو أي ملاحظة"),
                        notes, 300, enabled = !formLocked, update = { notes = it }, multiline = true, icon = R.drawable.ic_store_receipt)
                    HorizontalDivider(color = colors.outlineVariant)
                    if (summary != null) {
                        CheckoutTotalRow(l("Items subtotal", "مجموع المنتجات"), productMoney(summary.subtotal, summary.currency, ar))
                        CheckoutTotalRow(l("Delivery fee", "رسوم التوصيل"), productMoney(summary.delivery, summary.currency, ar))
                        CheckoutTotalRow(l("Order total", "الإجمالي"), productMoney(summary.total, summary.currency, ar), true)
                    } else if (setting == DeliverySetting.Loading) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                            Text(l("Checking delivery fee…", "جارٍ التحقق من رسوم التوصيل…"))
                        }
                    } else {
                        Text(l("The total could not be verified. Check your bag and try again.",
                            "تعذّر التحقق من الإجمالي. راجع السلة وحاول من جديد."), color = colors.error)
                        TextButton(onClick = { recheck() }) { Text(l("Try again", "إعادة المحاولة")) }
                    }
                    Text(l("Your delivery details are used only to process your order.",
                        "تُستخدم بيانات التوصيل فقط لمعالجة طلبك."), fontSize = 11.sp, lineHeight = 18.sp,
                        color = colors.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
    // Keep the mobile checkout action in reach above the storefront navigation.
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val roomy = maxWidth >= 390.dp
        val actionTotal = summary?.takeUnless { waitingForRetry }?.let {
            productMoney(it.total, it.currency, ar)
        }
        Surface(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
            shape = RoundedCornerShape(8.dp), color = colors.background, shadowElevation = 2.dp,
            border = BorderStroke(1.dp, colors.tertiary.copy(alpha = .20f)),
        ) {
            Column(Modifier.fillMaxWidth().padding(4.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (message.isNotBlank() || remoteMessage.isNotBlank()) {
                    Text(message.ifBlank { remoteMessage }, color = colors.error, fontSize = 12.sp,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                }
                Button(onClick = {
                    message = ""
                    if (account == null) {
                        signIn()
                    } else if (waitingForRetry) {
                        model.retry(account)
                    } else if (summary != null) {
                        val fullAddress = if (landmark.isBlank()) address else "$address\n${l("Landmark", "نقطة دالة")}: ${landmark.trim()}"
                        val customer = CheckoutCustomer(name, phone, city, fullAddress)
                        if (!customer.valid()) {
                            message = l("Check your name, phone number, area and address.",
                                "تحقّق من الاسم ورقم الهاتف والمنطقة والعنوان.")
                        } else {
                            model.submit(account, CheckoutRequest(customer, items, lines, payment, summary, notes, location))
                        }
                    }
                }, enabled = !sending && !locating && (waitingForRetry || (summary != null && items.size == lines.size && canPay)),
                    modifier = Modifier.fillMaxWidth().heightIn(min = if (roomy) 56.dp else 52.dp)
                        .semantics {
                            if (!roomy && actionTotal != null) {
                                stateDescription = l("Order total: $actionTotal", "الإجمالي: $actionTotal")
                            }
                        },
                    shape = RoundedCornerShape(8.dp),
                    contentPadding = PaddingValues(horizontal = if (roomy) 16.dp else 14.dp, vertical = 10.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = colors.tertiary, contentColor = colors.onTertiary)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (sending) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = colors.onTertiary)
                        else Icon(painterResource(if (account == null) R.drawable.ic_store_user else R.drawable.ic_store_chat), null, Modifier.size(18.dp))
                        Text(when {
                            sending -> l("Confirming order…", "جارٍ تأكيد الطلب…")
                            waitingForRetry -> l("Retry order confirmation", "إعادة محاولة تأكيد الطلب")
                            account == null -> l("Sign in to confirm order", "سجّل الدخول لتأكيد الطلب")
                            else -> l("Confirm order", "تأكيد الطلب")
                        }, modifier = Modifier.weight(1f), fontWeight = FontWeight.ExtraBold, fontSize = 13.sp)
                        if (roomy && actionTotal != null) {
                            Surface(shape = CircleShape, color = colors.onTertiary.copy(alpha = .15f),
                                contentColor = colors.onTertiary) {
                                Text(actionTotal, Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                                    fontSize = 12.sp, fontWeight = FontWeight.Black)
                            }
                        }
                    }
                }
            }
        }
    }
    }
}

private fun checkoutFailure(code: String, ar: Boolean): String {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    return when (code) {
        "authentication_required", "invalid_session" -> l("Sign in again to confirm your order.", "سجّل الدخول مجددًا لتأكيد طلبك.")
        "pricing_changed" -> l("Prices or delivery fees changed. Review the updated totals.", "تغيّر السعر أو رسوم التوصيل. راجع الإجمالي المحدّث.")
        "insufficient_stock", "product_or_variant_unavailable" -> l("Stock changed. Review the items in your bag.",
            "تغيّر المخزون. راجع المنتجات في سلّتك.")
        "rate_limited" -> l("Too many attempts. Wait a moment and try again.", "محاولات كثيرة. انتظر قليلًا وحاول مجددًا.")
        "idempotency_key_conflict" -> l("Review your recent orders before trying again.", "راجع طلباتك الأخيرة قبل المحاولة مجددًا.")
        else -> l("The order could not be confirmed. Check your connection and try again.", "تعذّر تأكيد الطلب. تحقّق من الاتصال وحاول مجددًا.")
    }
}

@Composable
private fun CheckoutField(label: String, placeholder: String, value: String, limit: Int, enabled: Boolean,
    update: (String) -> Unit, multiline: Boolean = false, type: KeyboardType = KeyboardType.Text, icon: Int? = null) {
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(6.dp)
    var focused by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            icon?.let { Icon(painterResource(it), null, Modifier.size(16.dp), tint = colors.onSurfaceVariant) }
            Text(label.removeSuffix(" *"), fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            if (label.endsWith(" *")) Text("*", color = colors.error, fontWeight = FontWeight.Bold)
        }
        val style = MaterialTheme.typography.bodyMedium.copy(color = colors.onBackground,
            textDirection = if (type == KeyboardType.Phone) TextDirection.Ltr else TextDirection.Content)
        BasicTextField(value, { update(it.take(limit)) }, Modifier.fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }.semantics { contentDescription = label }, enabled = enabled,
            textStyle = style, cursorBrush = SolidColor(colors.primary), singleLine = !multiline,
            minLines = if (multiline) 2 else 1, maxLines = if (multiline) 4 else 1,
            keyboardOptions = KeyboardOptions(keyboardType = type),
            decorationBox = { input ->
                Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).background(colors.background, shape)
                    .border(if (focused) 2.dp else 1.dp, if (focused) colors.primary else colors.outline.copy(alpha = .8f), shape).padding(horizontal = 12.dp, vertical = 10.dp),
                    contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(placeholder, style = style, color = colors.onSurfaceVariant)
                    input()
                }
            })
    }
}

@Composable
private fun CheckoutPaymentOption(title: String, description: String, selected: Boolean,
    enabled: Boolean, select: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(6.dp),
        color = if (selected) colors.primary.copy(alpha = .07f) else colors.background,
        border = BorderStroke(1.dp, if (selected) colors.primary.copy(alpha = .35f) else colors.outlineVariant)) {
        Row(Modifier.fillMaxWidth().selectable(selected, enabled = enabled, onClick = select, role = Role.RadioButton)
            .padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            RadioButton(selected, onClick = null)
            Column(Modifier.weight(1f)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(painterResource(R.drawable.ic_store_payment), null, Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                    Text(title, fontWeight = FontWeight.Bold)
                }
                Text(description, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun CheckoutTotalRow(label: String, amount: String, total: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, fontWeight = if (total) FontWeight.ExtraBold else FontWeight.Medium)
        Text(amount, fontWeight = FontWeight.ExtraBold,
            color = if (total) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
    }
}


@Composable
internal fun EmptyCheckout(ar: Boolean, back: () -> Unit, shop: () -> Unit, modifier: Modifier = Modifier) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp)) {
        TextButton(onClick = back, contentPadding = PaddingValues(horizontal = 8.dp)) {
            Text(l("Back to bag", "العودة إلى السلة"))
        }
        Text(l("Checkout", "إتمام الطلب"), fontSize = 28.sp, lineHeight = 36.sp, fontWeight = FontWeight.Black,
            letterSpacing = (-.98).sp)
        Text(l("Add delivery and payment details to confirm your order.", "أضف بيانات التوصيل والدفع لتأكيد طلبك."),
            color = colors.onSurfaceVariant, fontSize = 14.sp)
        Spacer(Modifier.height(16.dp))
        Surface(Modifier.fillMaxWidth().heightIn(min = 352.dp), color = colors.surface,
            shape = RoundedCornerShape(20.dp), border = BorderStroke(1.dp, colors.outline), shadowElevation = 1.dp) {
            Column(Modifier.padding(horizontal = 24.dp, vertical = 36.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center) {
                Surface(Modifier.size(64.dp), shape = CircleShape, color = colors.surfaceVariant,
                    border = BorderStroke(1.dp, colors.outline)) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_store_bag), null, Modifier.size(28.dp), tint = colors.onSurfaceVariant)
                    }
                }
                Spacer(Modifier.height(20.dp))
                Text(l("There is nothing to check out", "لا توجد منتجات لإتمام الطلب"),
                    fontWeight = FontWeight.Bold, fontSize = 18.sp, textAlign = TextAlign.Center)
                Spacer(Modifier.height(8.dp))
                Text(l("Add products to your bag first, then continue to checkout.", "أضف منتجات إلى السلة أولاً ثم تابع إلى إتمام الطلب."),
                    fontSize = 14.sp, lineHeight = 24.sp, color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
                Spacer(Modifier.height(24.dp))
                Button(onClick = shop, shape = RoundedCornerShape(12.dp)) { Text(l("Start shopping", "ابدأ التسوّق")) }
            }
        }
    }
}
