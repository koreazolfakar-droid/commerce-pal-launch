package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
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

@Composable
internal fun CheckoutPreviewScreen(
    subtotal: CartSubtotal?, quantity: Int, catalog: NativeCatalog, ar: Boolean,
    back: () -> Unit, refreshCart: () -> Unit,
) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val colors = MaterialTheme.colorScheme
    var retry by remember { mutableIntStateOf(0) }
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
        CheckoutPreviewRules.summary(subtotal, it.rawValue)
    }

    // Intentionally not rememberSaveable: no names, phone numbers or addresses in saved state.
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var city by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var landmark by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var cash by remember { mutableStateOf(true) }

    Column(
        Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState())
            .padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 24.dp),
    ) {
        TextButton(onClick = back) { Text(l("Back to bag", "العودة إلى السلة")) }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(l("Checkout", "إتمام الطلب"), style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.ExtraBold, fontSize = 28.sp)
            Surface(shape = RoundedCornerShape(50), color = colors.primary.copy(alpha = .07f),
                border = BorderStroke(1.dp, colors.primary.copy(alpha = .20f))) {
                Text(l(if (quantity == 1) "1 product" else "$quantity products", "$quantity منتج"),
                    Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall, color = colors.primary)
            }
        }
        Text(l("Add delivery and payment details to confirm your order.", "أضف بيانات التوصيل والدفع لتأكيد طلبك."),
            color = colors.onSurfaceVariant)
        Spacer(Modifier.height(16.dp))
        Surface(shape = RoundedCornerShape(16.dp), color = colors.surface,
            border = BorderStroke(1.dp, colors.outlineVariant)) {
            Column {
                Surface(color = colors.surfaceVariant.copy(alpha = .5f)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(l("STEP 2 OF 3", "الخطوة 2 من 3"), style = MaterialTheme.typography.labelSmall, color = colors.primary)
                        Text(l("Delivery & checkout", "بيانات التوصيل وإتمام الطلب"),
                            fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
                        Text(l("Preview only. No order or payment will be sent.",
                            "نسخة تجريبية. لا يتم إرسال طلب أو دفعة."), color = colors.onSurfaceVariant)
                    }
                }
                HorizontalDivider(color = colors.outlineVariant)
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(l("Delivery details", "بيانات التوصيل"), fontWeight = FontWeight.ExtraBold)
                    CheckoutField(l("Full name *", "الاسم الكامل *"), l("e.g. Hussein Ali", "مثال: حسين علي"), name, 80, { name = it })
                    CheckoutField(l("Phone number *", "رقم الهاتف *"), "+961 71 000 000", phone, 30, { phone = it }, type = KeyboardType.Phone)
                    CheckoutField(l("Area / city *", "المنطقة / المدينة *"), l("e.g. Saida", "مثال: صيدا"), city, 80, { city = it })
                    CheckoutField(l("Full delivery address *", "العنوان بالتفصيل *"),
                        l("District, street, building and floor", "الحي، الشارع، المبنى والطابق"), address, 240, { address = it }, multiline = true)
                    CheckoutField(l("Nearby landmark (optional)", "أقرب نقطة دالة (اختياري)"),
                        l("e.g. Near the main square", "مثال: قرب الساحة الرئيسية"), landmark, 120, { landmark = it })
                    Text(l("Payment method", "طريقة الدفع"), fontWeight = FontWeight.ExtraBold)
                    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        CheckoutPaymentOption(l("Cash on delivery", "الدفع عند الاستلام"),
                            l("Pay in cash when you receive your order.", "ادفع نقدًا عند استلام طلبك."), cash) { cash = true }
                        CheckoutPaymentOption("Whish Money",
                            l("Store-account transfer is not enabled in this preview.",
                                "التحويل إلى حساب المتجر غير مفعّل في هذه النسخة التجريبية."), !cash) { cash = false }
                    }
                    CheckoutField(l("Order notes (optional)", "ملاحظات الطلب (اختياري)"),
                        l("Preferred colour, delivery time, or any request", "لون مفضل، وقت التوصيل، أو أي ملاحظة"),
                        notes, 300, { notes = it }, multiline = true)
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
                        TextButton(onClick = { refreshCart(); retry++ }) { Text(l("Try again", "إعادة المحاولة")) }
                    }
                    Button(onClick = {}, enabled = false, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                        shape = RoundedCornerShape(12.dp)) {
                        Text(l("Order submission disabled in preview", "إرسال الطلب غير مفعّل في النسخة التجريبية"))
                    }
                }
            }
        }
    }
}

@Composable
private fun CheckoutField(label: String, placeholder: String, value: String, limit: Int, update: (String) -> Unit,
    multiline: Boolean = false, type: KeyboardType = KeyboardType.Text) {
    OutlinedTextField(value, { update(it.take(limit)) }, Modifier.fillMaxWidth(), label = { Text(label) },
        placeholder = { Text(placeholder) }, singleLine = !multiline, minLines = if (multiline) 2 else 1,
        maxLines = if (multiline) 4 else 1, shape = RoundedCornerShape(12.dp),
        keyboardOptions = KeyboardOptions(keyboardType = type))
}

@Composable
private fun CheckoutPaymentOption(title: String, description: String, selected: Boolean, select: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = RoundedCornerShape(12.dp),
        color = if (selected) colors.primary.copy(alpha = .07f) else colors.background,
        border = BorderStroke(1.dp, if (selected) colors.primary.copy(alpha = .35f) else colors.outlineVariant)) {
        Row(Modifier.fillMaxWidth().selectable(selected, onClick = select, role = Role.RadioButton)
            .padding(horizontal = 12.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            RadioButton(selected, onClick = null)
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold)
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
