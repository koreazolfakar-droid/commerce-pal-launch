package store.spacecallapp.app

import android.util.Patterns
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal data class CustomerProfile(val fullName: String, val phone: String, val email: String, val persisted: Boolean = false) {
    fun save(session: CustomerAppSession, previous: CustomerProfile): CustomerProfile {
        val payload = JSONObject()
        fun field(name: String, value: String, before: String) {
            val trimmed = value.trim()
            if (!previous.persisted || trimmed != before.trim()) {
                payload.put(name, trimmed.takeIf(String::isNotEmpty) ?: JSONObject.NULL)
            }
        }
        field("full_name", fullName, previous.fullName)
        field("phone", phone, previous.phone)
        field("email", email, previous.email)
        return if (payload.length() == 0) previous else parse(CustomerStoreApi.saveCustomerProfile(session, payload))
    }

    companion object {
        fun load(session: CustomerAppSession): CustomerProfile {
            val rows = CustomerStoreApi.rows("store_customer_profiles", session, mapOf(
                "select" to "user_id,full_name,phone,email", "user_id" to "eq.${session.customerId}", "limit" to "1",
            ))
            val row = rows.optJSONObject(0) ?: return session.profileDefaults
            if (row.optString("user_id") != session.customerId) throw StoreApiError("invalid_profile")
            return parse(row)
        }

        private fun parse(row: JSONObject): CustomerProfile {
            fun field(name: String) = if (row.isNull(name)) "" else row.optString(name)
            return CustomerProfile(field("full_name"), field("phone"), field("email"), persisted = true)
        }
    }
}

@Composable
internal fun CustomerProfileEditor(session: CustomerAppSession, ar: Boolean) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    val scope = rememberCoroutineScope()
    var retry by remember { mutableIntStateOf(0) }
    var original by remember { mutableStateOf<CustomerProfile?>(null) }
    var draft by remember { mutableStateOf<CustomerProfile?>(null) }
    var error by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    LaunchedEffect(session, retry) {
        error = false
        try {
            val profile = withContext(Dispatchers.IO) { CustomerProfile.load(session) }
            original = profile
            draft = profile
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            error = true
        }
    }
    val current = draft
    val previous = original
    if (current == null || previous == null) {
        if (error) {
            Text(l("Could not load your profile.", "تعذّر تحميل الملف الشخصي."))
            TextButton(onClick = { retry++ }) { Text(l("Try again", "حاول مجددًا")) }
        } else {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        return
    }
    val email = current.email.trim()
    val invalidEmail = email.isNotEmpty() && !Patterns.EMAIL_ADDRESS.matcher(email).matches()
    val shape = RoundedCornerShape(16.dp)
    OutlinedTextField(current.fullName, { draft = current.copy(fullName = it.take(120)); message = "" },
        Modifier.fillMaxWidth(), enabled = !saving, label = { Text(l("Full name", "الاسم الكامل")) },
        singleLine = true, shape = shape)
    OutlinedTextField(current.phone, { draft = current.copy(phone = it.take(32)); message = "" },
        Modifier.fillMaxWidth(), enabled = !saving, label = { Text(l("Phone number", "رقم الهاتف")) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), singleLine = true, shape = shape)
    OutlinedTextField(current.email, { draft = current.copy(email = it.take(254)); message = "" },
        Modifier.fillMaxWidth(), enabled = !saving, label = { Text(l("Email", "البريد الإلكتروني")) },
        isError = invalidEmail, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        singleLine = true, shape = shape)
    Button(enabled = !saving && !invalidEmail && current != previous, onClick = {
        if (saving) return@Button
        saving = true
        message = ""
        scope.launch {
            try {
                val saved = withContext(Dispatchers.IO) { current.save(session, previous) }
                original = saved
                draft = saved
                message = l("Profile saved.", "تم حفظ الملف الشخصي.")
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                message = l("Could not save your profile. Try again.", "تعذّر حفظ الملف الشخصي. حاول مجددًا.")
            } finally {
                saving = false
            }
        }
    }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp), shape = shape) {
        Text(l("Save profile", "حفظ الملف الشخصي"))
    }
    if (saving) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (message.isNotBlank()) Text(message, Modifier.semantics { liveRegion = LiveRegionMode.Polite })
}
