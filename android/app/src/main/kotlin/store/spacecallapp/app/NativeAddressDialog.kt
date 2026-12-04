package store.spacecallapp.app

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

@Composable
internal fun NativeAddressDialog(session: CustomerAppSession, ar: Boolean, onDismiss: () -> Unit, onSaved: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var nickname by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("apartment") }
    var street by remember { mutableStateOf("") }
    var building by remember { mutableStateOf("") }
    var floor by remember { mutableStateOf("") }
    var unit by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var instructions by remember { mutableStateOf("") }
    var point by remember { mutableStateOf<DeliveryPoint?>(null) }
    var latitude by remember { mutableStateOf("") }
    var longitude by remember { mutableStateOf("") }
    var locating by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf<NativeAddressDraft?>(null) }
    val id = remember { UUID.randomUUID().toString() }
    fun locate() {
        if (locating || busy || submitted != null) return
        locating = true
        scope.launch {
            try {
                val found = CheckoutLocation.locate(context)
                if (found == null) error = l("Location unavailable. Enter coordinates manually.", "تعذر تحديد الموقع. أدخل الإحداثيات يدوياً.")
                else { point = found; latitude = found.latitude.toString(); longitude = found.longitude.toString(); error = "" }
            } finally { locating = false }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (CheckoutLocation.granted(context)) locate() else error = l("Location permission not granted.", "لم يتم منح إذن الموقع.")
    }
    val lat = latitude.toDoubleOrNull()
    val lng = longitude.toDoubleOrNull()
    val coordinates = if (lat != null && lng != null) DeliveryPoint(lat, lng).takeIf(DeliveryPoint::valid) else null
    val draft = NativeAddressDraft(nickname,type,street,building,floor,unit,phone,instructions,coordinates)
    val editable = !busy && submitted == null
    val labels = listOf(l("Apartment","شقة"),l("House / villa","منزل / فيلا"),l("Compound","مجمع"),l("Office","مكتب"),l("Hotel","فندق"),l("Other","أخرى"))
    AlertDialog(onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(l("Add new address", "إضافة عنوان جديد")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                AddressField(nickname, { nickname = it.take(80) }, l("Address nickname", "اسم العنوان"), editable)
                Text(l("Address type", "نوع العنوان"))
                for ((index, value) in NativeAddressDraft.TYPES.withIndex()) {
                    OutlinedButton(onClick = { type = value }, enabled = editable, modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)) {
                        RadioButton(selected = type == value, onClick = null)
                        Text(labels[index], Modifier.padding(start = 8.dp))
                    }
                }
                AddressField(street, { street = it.take(300) }, l("Area / street", "المنطقة / الشارع"), editable)
                AddressField(building, { building = it.take(120) }, l("Building", "المبنى"), editable)
                AddressField(floor, { floor = it.take(40) }, l("Floor", "الطابق"), editable)
                AddressField(unit, { unit = it.take(40) }, l("Unit", "رقم الشقة"), editable)
                AddressField(phone, { phone = it.take(30) }, l("Phone", "الهاتف"), editable)
                AddressField(instructions, { instructions = it.take(500) }, l("Delivery instructions", "تعليمات التوصيل"), editable)
                OutlinedButton(enabled = editable && !locating, onClick = {
                    if (CheckoutLocation.granted(context)) locate() else permission.launch(CheckoutLocation.permissions)
                }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) { Text(l("Use current location", "استخدام موقعي الحالي")) }
                AddressField(latitude, { latitude = it.take(24) }, l("Latitude", "خط العرض"), editable)
                AddressField(longitude, { longitude = it.take(24) }, l("Longitude", "خط الطول"), editable)
                if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            Button(enabled = !busy && !locating && (submitted?.valid() ?: draft.valid()), onClick = {
                if (busy || AppCustomerSession.state.value !== session) return@Button
                val pending = submitted ?: draft.also { submitted = it }
                busy = true; error = ""
                scope.launch {
                    try {
                        withContext(Dispatchers.IO) { NativeAddressApi.saveNew(session, id, pending) }
                        if (AppCustomerSession.state.value === session) onSaved()
                    } catch (e: CancellationException) { throw e }
                    catch (e: Exception) {
                        if ((e as? StoreApiError)?.code == "invalid_session") AppCustomerSession.invalidate(session)
                        else error = l("Save not confirmed. Retry the same address. An existing website draft may need to be completed there.",
                            "لم يتأكد الحفظ. أعد محاولة العنوان نفسه. قد يلزم إكمال مسودة موجودة في الموقع.")
                    } finally { busy = false }
                }
            }) { Text(if (busy) l("Saving…","جارٍ الحفظ…") else l("Save address", "حفظ العنوان")) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text(l("Cancel", "إلغاء")) } })
}
@Composable
private fun AddressField(value: String, change: (String) -> Unit, label: String, enabled: Boolean) {
    OutlinedTextField(value = value, onValueChange = change, label = { Text(label) }, enabled = enabled,
        modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp))
}
