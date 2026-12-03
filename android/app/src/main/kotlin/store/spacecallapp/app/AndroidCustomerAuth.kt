package store.spacecallapp.app

import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import java.io.IOException

internal class CustomerAppSession(
    val customerId: String,
    val displayIdentity: String,
    private val bearer: String,
    private val deadline: Long,
    val profileDefaults: CustomerProfile,
) {
    fun remaining() = (deadline - SystemClock.elapsedRealtime()).coerceAtLeast(0)
    fun accessToken(): String? = bearer.takeIf { remaining() > 0 }
}

/** This preview has no durable session store or refresh. No Google/Supabase token is written to disk. */
internal object AppCustomerSession {
    private val mutable = MutableStateFlow<CustomerAppSession?>(null)
    val state = mutable.asStateFlow()
    fun accept(session: CustomerAppSession) { if (session.accessToken() != null) mutable.value = session }
    fun clear(): CustomerAppSession? = mutable.getAndSetNull()
    fun invalidate(session: CustomerAppSession) { mutable.compareAndSet(session, null) }
    fun expire(session: CustomerAppSession) {
        if (session.remaining() == 0L) mutable.compareAndSet(session, null)
    }

    private fun MutableStateFlow<CustomerAppSession?>.getAndSetNull(): CustomerAppSession? {
        while (true) {
            val old = value
            if (compareAndSet(old, null)) return old
        }
    }
}

internal class AndroidCustomerAuth {
    fun signIn(googleToken: String, rawNonce: String): CustomerAppSession {
        require(AndroidAuthPolicy.validBearer(googleToken) && rawNonce.matches(Regex("[a-f0-9]{64}")))
        val started = SystemClock.elapsedRealtime()
        val loginBody = JSONObject().put("provider", "google").put("id_token", googleToken).put("nonce", rawNonce)
        val grant = request("/token?grant_type=id_token", "POST", loginBody)
        return verifyGrant(grant, started)
    }

    fun sendPhoneCode(phone: String) {
        require(AndroidAuthPolicy.phone(phone) == phone)
        val settings = request("/settings", "GET")
        if (settings.optJSONObject("external")?.optBoolean("phone") != true) {
            throw StoreApiError("phone_disabled")
        }
        request("/otp", "POST", JSONObject().put("phone", phone).put("create_user", true).put("channel", "sms"))
    }

    fun verifyPhoneCode(phone: String, code: String): CustomerAppSession {
        require(AndroidAuthPolicy.phone(phone) == phone && code.matches(Regex("[0-9]{6}")))
        val started = SystemClock.elapsedRealtime()
        val body = JSONObject().put("phone", phone).put("token", code).put("type", "sms")
        return verifyGrant(request("/verify", "POST", body), started)
    }

    private fun verifyGrant(grant: JSONObject, started: Long): CustomerAppSession {
        val token = grant.optString("access_token")
        val expected = grant.optJSONObject("user")?.optString("id").orEmpty()
        val deadline = AndroidAuthPolicy.expiry(started, grant.optLong("expires_in")) ?: throw rejected()
        if (!AndroidAuthPolicy.validBearer(token) || !NativeCatalog.validCategoryId(expected)) throw rejected()

        // Do not trust account claims parsed from the Google credential or from a locally decoded JWT.
        val customer = request("/user", "GET", bearer = token)
        if (customer.optString("id") != expected || customer.optBoolean("is_anonymous", false)
            || customer.optString("role") != "authenticated" || deadline <= SystemClock.elapsedRealtime()) throw rejected()
        fun field(row: JSONObject?, key: String, limit: Int): String =
            row?.takeUnless { it.isNull(key) }?.optString(key).orEmpty().trim().take(limit)
        val metadata = customer.optJSONObject("user_metadata")
        val fullName = field(metadata, "full_name", 120).ifBlank { field(metadata, "name", 120) }
        val email = field(customer, "email", 254)
        val phone = field(customer, "phone", 32)
        return CustomerAppSession(expected, email.ifBlank { phone }, token, deadline, CustomerProfile(fullName, phone, email))
    }

    fun signOut(session: CustomerAppSession): Boolean {
        val token = session.accessToken() ?: return true
        return try {
            request("/logout?scope=local", "POST", bearer = token)
            true
        } catch (_: Exception) { false }
    }

    private fun request(path: String, method: String, body: JSONObject? = null, bearer: String? = null): JSONObject {
        val response = CustomerStoreApi.request("/auth/v1$path", method, body, bearer)
        return if (path.startsWith("/logout")) JSONObject() else JSONObject(response)
    }

    private fun rejected() = IOException("Customer authentication was not confirmed")
}
