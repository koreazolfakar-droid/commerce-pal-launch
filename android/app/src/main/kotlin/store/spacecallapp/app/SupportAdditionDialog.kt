package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun SupportAdditionDialog(session: CustomerAppSession, product: SupportProductSnapshot, ar: Boolean,
    onDismiss: () -> Unit, onSubmitted: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var quote by remember { mutableStateOf<AdditionQuote?>(null) }
    var orders by remember { mutableStateOf<List<AdditionOrder>?>(null) }
    var selected by remember { mutableStateOf<AdditionOrder?>(null) }
    var qty by remember { mutableIntStateOf(1) }
    var revision by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var attempt by remember { mutableStateOf<AdditionAttempt?>(null) }
    val scope = rememberCoroutineScope()
    val activeSession by AppCustomerSession.state.collectAsStateWithLifecycle()
    LaunchedEffect(session, revision) {
        error = false
        try {
            val pair = withContext(Dispatchers.IO) {
                val live = SupportAdditionApi.liveQuote(product)
                live to SupportAdditionApi.orders(session).filter { it.currency == live.currency }
            }
            if (AppCustomerSession.state.value !== session) return@LaunchedEffect
            quote = pair.first; orders = pair.second
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            error = true
            if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(session)
        }
    }
    val live = quote
    val order = selected
    AlertDialog(onDismissRequest = { if (!busy && attempt == null) onDismiss() },
        title = { Text(l("Add item to order", "إضافة إلى طلبية")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(l("Choose a new or confirmed unpaid order. Your total changes only after staff approval.",
                    "اختر طلبية جديدة أو مؤكدة غير مدفوعة. لن يتغير الحساب إلا بعد موافقة الدعم."))
                if (live == null || orders == null) {
                    if (error) TextButton(onClick = { revision++ }) { Text(l("Could not verify. Retry", "تعذر التحقق. إعادة المحاولة")) }
                    else CircularProgressIndicator(Modifier.size(24.dp))
                } else {
                    Text(l("Current price", "السعر الحالي") + ": " + productMoney(live.price, live.currency, ar))
                    if (orders.orEmpty().isEmpty()) Text(l("No eligible unpaid orders.", "لا توجد طلبيات مؤهلة غير مدفوعة."))
                    for (item in orders.orEmpty()) {
                        OutlinedButton(onClick = { selected = item; error = false }, enabled = !busy && attempt == null,
                            modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                            RadioButton(selected = selected?.id == item.id, onClick = null)
                            Text("#" + item.number + " · " + productMoney(item.total,item.currency,ar),
                                Modifier.padding(start = 8.dp))
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(l("Quantity", "الكمية"), Modifier.weight(1f))
                        TextButton(enabled = qty > 1 && !busy && attempt == null, onClick = { qty-- }) { Text("−") }
                        Text(qty.toString())
                        TextButton(enabled = qty < live.maxQuantity && !busy && attempt == null, onClick = { qty++ }) { Text("+") }
                    }
                    if (order != null) Text(l("Estimated updated total", "المجموع المتوقع") + ": " +
                        productMoney(order.total.add(live.price.multiply(java.math.BigDecimal(qty))), live.currency, ar))
                    if (error && attempt != null) Text(l("Request not confirmed. Retry the same request or check the conversation before requesting again.",
                        "لم يتأكد الطلب. أعد محاولة الطلب نفسه أو تحقق من المحادثة قبل طلب إضافة أخرى."), color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            Button(enabled = !busy && live != null && order != null && activeSession === session, onClick = {
                if (busy || live == null || order == null || AppCustomerSession.state.value !== session) return@Button
                val pending = attempt ?: AdditionAttempt(order, live, qty).also { attempt = it }
                busy = true; error = false
                scope.launch {
                    try {
                        withContext(Dispatchers.IO) { SupportAdditionApi.submit(session, pending) }
                        if (AppCustomerSession.state.value === session) onSubmitted()
                    } catch (e: CancellationException) { throw e }
                    catch (e: Exception) {
                        error = true
                        if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(session)
                    } finally { busy = false }
                }
            }) { Text(if (busy) l("Sending…", "جارٍ الإرسال…") else if (attempt != null) l("Retry request", "إعادة الطلب") else l("Request approval", "طلب موافقة الدعم")) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text(if (attempt != null) l("Check conversation", "تحقق من المحادثة") else l("Cancel", "إلغاء")) } })
}

@Composable
internal fun SupportAdditionStatusCard(item: SupportAdditionStatus, ar: Boolean) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    Surface(Modifier.fillMaxWidth().padding(vertical = 4.dp), shape = RoundedCornerShape(12.dp),
        color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
        Column(Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(l("Order", "طلبية") + " #" + item.number, style = MaterialTheme.typography.labelMedium)
            Text(item.title + " × " + item.quantity, style = MaterialTheme.typography.bodySmall)
            Text(when (item.status) { "approved" -> l("Approved", "تمت الموافقة"); "rejected" -> l("Rejected", "مرفوض"); else -> l("Pending approval", "بانتظار الموافقة") },
                color = when (item.status) { "approved" -> MaterialTheme.colorScheme.tertiary; "rejected" -> MaterialTheme.colorScheme.error; else -> MaterialTheme.colorScheme.primary })
            item.newTotal?.let { Text(l("New total", "المجموع الجديد") + ": " + productMoney(it, item.currency, ar)) }
        }
    }
}
