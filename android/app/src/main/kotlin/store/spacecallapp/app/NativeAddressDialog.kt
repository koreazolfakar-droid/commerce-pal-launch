package store.spacecallapp.app

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

internal enum class AddressStep { LOCATION, TYPE, DETAILS }

internal data class AddressTypeFields(val building: Boolean, val floorAndUnit: Boolean)
internal fun addressTypeFields(type: String) = AddressTypeFields(
    type in NativeAddressDraft.TYPES && type != "other",
    type in setOf("apartment", "office", "hotel"),
)

internal fun addressDigits(raw: String): String = raw.map {
    when (it) {
        in '٠'..'٩' -> '0' + (it - '٠')
        in '۰'..'۹' -> '0' + (it - '۰')
        else -> it
    }
}.joinToString("")

internal fun addressCoordinates(latitude: String, longitude: String): DeliveryPoint? {
    fun number(raw: String): Double? {
        val value = addressDigits(raw.trim()).replace('٫', '.').replace('−', '-')
        return value.takeIf { it.matches(Regex("[+-]?(?:[0-9]+(?:[.][0-9]+)?|[.][0-9]+)")) }?.toDoubleOrNull()
    }
    return DeliveryPoint(number(latitude) ?: return null, number(longitude) ?: return null)
        .takeIf(DeliveryPoint::valid)
}

private data class AddressTypeLabel(val title: String, val subtitle: String)
private val labelsEn = listOf(
    AddressTypeLabel("Apartment", "Multi-unit residential building"),
    AddressTypeLabel("House/Villa", "Single or multi-family home"),
    AddressTypeLabel("Compound", "Gated community of homes"),
    AddressTypeLabel("Office", "Workplace with entry restrictions"),
    AddressTypeLabel("Hotel", "Lodging, motel or resort"),
    AddressTypeLabel("Other", "Medical facility, Mall, School..."),
)
private val labelsAr = listOf(
    AddressTypeLabel("شقة", "مبنى سكني متعدد الوحدات"),
    AddressTypeLabel("منزل / فيلا", "منزل مستقل أو عائلي"),
    AddressTypeLabel("مجمع سكني", "مجمع أو مجتمع مسوّر"),
    AddressTypeLabel("مكتب", "مكان عمل أو شركة"),
    AddressTypeLabel("فندق", "فندق أو منتجع"),
    AddressTypeLabel("أخرى", "مستشفى، مدرسة، مركز تجاري..."),
)

@Composable
internal fun NativeAddressDialog(session: CustomerAppSession, ar: Boolean, onDismiss: () -> Unit, onSaved: () -> Unit) {
    NativeAddressWizard(ar, onDismiss,
        save = { id, pending ->
            if (AppCustomerSession.state.value !== session) throw StoreApiError("invalid_session")
            withContext(Dispatchers.IO) { NativeAddressApi.saveNew(session, id, pending) }
        },
        onSaved = { if (AppCustomerSession.state.value === session) onSaved() },
        onInvalidSession = { AppCustomerSession.invalidate(session) })
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
internal fun NativeAddressWizard(ar: Boolean, onDismiss: () -> Unit,
    save: suspend (String, NativeAddressDraft) -> Unit, onSaved: () -> Unit,
    onInvalidSession: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var step by remember { mutableStateOf(AddressStep.LOCATION) }
    var nickname by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("") }
    var street by remember { mutableStateOf("") }
    var building by remember { mutableStateOf("") }
    var floor by remember { mutableStateOf("") }
    var unit by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var instructions by remember { mutableStateOf("") }
    var latitude by remember { mutableStateOf("") }
    var longitude by remember { mutableStateOf("") }
    var showCoordinates by remember { mutableStateOf(false) }
    var locating by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf<NativeAddressDraft?>(null) }
    val id = remember { UUID.randomUUID().toString() }
    fun locate() {
        if (locating || busy || submitted != null) return
        locating = true
        error = ""
        scope.launch {
            try {
                val found = CheckoutLocation.locate(context)
                if (found == null) {
                    showCoordinates = true
                    error = l("Location unavailable. Enter coordinates manually.", "تعذّر تحديد الموقع. أدخل الإحداثيات يدوياً.")
                } else {
                    latitude = found.latitude.toString()
                    longitude = found.longitude.toString()
                }
            } finally { locating = false }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (CheckoutLocation.granted(context)) locate() else {
            showCoordinates = true
            error = l("Location permission not granted.", "لم يتم منح إذن الموقع.")
        }
    }
    val coordinates = addressCoordinates(latitude, longitude)
    val fields = addressTypeFields(type)
    val draft = NativeAddressDraft(nickname, type, street, building.takeIf { fields.building }.orEmpty(),
        floor.takeIf { fields.floorAndUnit }.orEmpty(), unit.takeIf { fields.floorAndUnit }.orEmpty(),
        addressDigits(phone), instructions, coordinates)
    val editable = !busy && submitted == null
    val labels = if (ar) labelsAr else labelsEn
    fun back() {
        if (busy) return
        if (submitted != null || step == AddressStep.LOCATION) onDismiss()
        else {
            step = if (step == AddressStep.DETAILS) AddressStep.TYPE else AddressStep.LOCATION
            error = ""
        }
    }
    AlertDialog(onDismissRequest = ::back,
        modifier = Modifier.semantics { testTagsAsResourceId = true }, properties = DialogProperties(dismissOnClickOutside = false),
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text(when (step) {
                    AddressStep.LOCATION -> l("Confirm delivery location", "تأكيد موقع التوصيل")
                    AddressStep.TYPE -> l("Choose your address type", "اختر نوع العنوان")
                    AddressStep.DETAILS -> l("Complete your address details", "أكمل تفاصيل العنوان")
                }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.ExtraBold)
                Row(Modifier.fillMaxWidth().semantics {
                    contentDescription = l("Step ${step.ordinal + 1} of 3", "الخطوة ${step.ordinal + 1} من ٣")
                }, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    repeat(3) { index ->
                        Box(Modifier.weight(1f).height(4.dp).background(
                            if (index <= step.ordinal) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(8.dp)))
                    }
                }
            }
        },
        text = {
            key(step) {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    when (step) {
                        AddressStep.LOCATION -> {
                            Text(l("Set the location where you want your order delivered.", "حدّد الموقع الذي تريد توصيل طلبيتك إليه."))
                            OutlinedButton(enabled = editable && !locating, onClick = {
                                if (CheckoutLocation.granted(context)) locate() else permission.launch(CheckoutLocation.permissions)
                            }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = RoundedCornerShape(16.dp)) {
                                Icon(painterResource(R.drawable.ic_store_pin), null, Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(if (locating) l("Locating…", "جارٍ تحديد الموقع…") else l("Use current location", "استخدام موقعي الحالي"))
                            }
                            if (coordinates != null) Text(l("Delivery coordinates set", "تم تحديد إحداثيات التوصيل"), color = MaterialTheme.colorScheme.primary)
                            TextButton(onClick = { showCoordinates = !showCoordinates }, enabled = !locating) {
                                Text(if (showCoordinates) l("Hide coordinates", "إخفاء الإحداثيات")
                                     else l("Enter coordinates manually", "إدخال الإحداثيات يدوياً"))
                            }
                            if (showCoordinates) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                AddressField(latitude, { latitude = it.take(24); error = "" }, l("Latitude", "خط العرض"),
                                    editable && !locating, Modifier.weight(1f), fieldId = "address_latitude")
                                AddressField(longitude, { longitude = it.take(24); error = "" }, l("Longitude", "خط الطول"),
                                    editable && !locating, Modifier.weight(1f), fieldId = "address_longitude")
                            }
                        }
                        AddressStep.TYPE -> NativeAddressDraft.TYPES.forEachIndexed { index, value ->
                            val option = labels[index]
                            OutlinedCard(onClick = { type = value; step = AddressStep.DETAILS },
                                modifier = Modifier.fillMaxWidth(), enabled = editable, shape = RoundedCornerShape(16.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                                Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                                        Icon(painterResource(R.drawable.ic_store_home), null, Modifier.padding(12.dp).size(20.dp),
                                            tint = MaterialTheme.colorScheme.onPrimaryContainer)
                                    }
                                    Column(Modifier.weight(1f)) {
                                        Text(option.title, style = MaterialTheme.typography.titleSmall)
                                        Text(option.subtitle, style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(18.dp))
                                }
                            }
                        }
                        AddressStep.DETAILS -> {
                            val option = labels[NativeAddressDraft.TYPES.indexOf(type)]
                            OutlinedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(option.title, style = MaterialTheme.typography.titleSmall)
                                        Text(option.subtitle, style = MaterialTheme.typography.bodySmall)
                                    }
                                    TextButton(onClick = { step = AddressStep.TYPE }, enabled = editable) { Text(l("Change", "تغيير")) }
                                }
                            }
                            AddressField(nickname, { nickname = it.take(80) }, l("Address nickname", "اسم مختصر للعنوان"), editable, fieldId = "address_nickname")
                            AddressField(street, { street = it.take(240) }, l("Area / street", "المنطقة / الشارع"), editable, fieldId = "address_street")
                            if (fields.building) AddressField(building, { building = it.take(120) }, l("Building / compound", "اسم المبنى / المجمع"), editable)
                            if (fields.floorAndUnit) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                AddressField(floor, { floor = it.take(40) }, l("Floor", "الطابق"), editable, Modifier.weight(1f))
                                AddressField(unit, { unit = it.take(40) }, l("Unit / room", "الشقة / الغرفة"), editable, Modifier.weight(1f))
                            }
                            AddressField(phone, { phone = it.take(30) }, l("Phone number", "رقم الهاتف"), editable, keyboardType = KeyboardType.Phone, fieldId = "address_phone")
                            AddressField(instructions, { instructions = it.take(500) }, l("Delivery instructions (optional)", "تعليمات التوصيل (اختياري)"),
                                editable, singleLine = false)
                        }
                    }
                    if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            if (step == AddressStep.LOCATION) Button(
                enabled = coordinates != null && !locating, onClick = { step = AddressStep.TYPE; error = "" },
                modifier = Modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(16.dp)) {
                Text(l("Confirm location", "تأكيد الموقع"))
            }
            if (step == AddressStep.DETAILS) Button(enabled = !busy && (submitted?.valid() ?: draft.valid()), onClick = {
                if (busy) return@Button
                val pending = submitted ?: draft.also { submitted = it }
                busy = true; error = ""
                scope.launch {
                    try {
                        save(id, pending)
                        onSaved()
                    } catch (e: CancellationException) { throw e }
                    catch (e: Exception) {
                        if ((e as? StoreApiError)?.code == "invalid_session") onInvalidSession()
                        else error = l("Save not confirmed. Retry the same address. An existing website draft may need to be completed there.",
                            "لم يتأكد الحفظ. أعد محاولة العنوان نفسه. قد يلزم إكمال مسودة موجودة في الموقع.")
                    } finally { busy = false }
                }
            }, modifier = Modifier.heightIn(min = 48.dp), shape = RoundedCornerShape(16.dp)) {
                Text(if (busy) l("Saving…","جارٍ الحفظ…") else l("Save address", "حفظ العنوان"))
            }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = ::back) {
            Text(if (step == AddressStep.LOCATION || submitted != null) l("Cancel", "إلغاء") else l("Previous", "السابق"))
        } })
}

@Composable
private fun AddressField(value: String, change: (String) -> Unit, label: String, enabled: Boolean,
    modifier: Modifier = Modifier, keyboardType: KeyboardType = KeyboardType.Text, singleLine: Boolean = true,
    fieldId: String? = null) {
    OutlinedTextField(value = value, onValueChange = change, label = { Text(label) }, enabled = enabled,
        modifier = (fieldId?.let { modifier.testTag(it) } ?: modifier)
            .fillMaxWidth().semantics { contentDescription = label }, shape = RoundedCornerShape(16.dp), singleLine = singleLine,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType))
}
