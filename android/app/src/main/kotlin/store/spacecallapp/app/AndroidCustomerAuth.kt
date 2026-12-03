package store.spacecallapp.app

import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject

internal class CustomerAppSession(
    val customerId: String,
    val displayEmail: String,
    private val bearer: String,
    private val deadline: Long,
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

    fun exchangeBrowserCode(code: String, verifier: String): CustomerAppSession {
        require(GoogleBrowserReply.validCode(code) && GoogleBrowserReply.validState(verifier))
        val started = SystemClock.elapsedRealtime()
        val body = JSONObject().put("auth_code", code).put("code_verifier", verifier)
        return verifyGrant(request("/token?grant_type=pkce", "POST", body), started)
    }

    private fun verifyGrant(grant: JSONObject, started: Long): CustomerAppSession {
        val token = grant.optString("access_token")
        val expected = grant.optJSONObject("user")?.optString("id").orEmpty()
        val deadline = AndroidAuthPolicy.expiry(started, grant.optLong("expires_in")) ?: throw rejected()
        if (!AndroidAuthPolicy.validBearer(token) || !NativeCatalog.validCategoryId(expected) ||
            deadline <= SystemClock.elapsedRealtime()) throw rejected()

        // Do not trust account claims parsed from the Google credential or from a locally decoded JWT.
        val customer = try {
            request("/user", "GET", bearer = token)
        } catch (failure: StoreApiError) {
            if (failure.code == "invalid_session") throw rejected()
            throw failure
        }
        if (!AndroidAuthPolicy.confirmedCustomer(expected, customer.optString("id"),
                customer.optBoolean("is_anonymous", false), customer.optString("role"),
                deadline, SystemClock.elapsedRealtime())) throw rejected()
        val email = if (customer.isNull("email")) "" else customer.optString("email").take(254)
        return CustomerAppSession(expected, email, token, deadline)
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

    private fun rejected() = StoreApiError("customer_session_rejected")
}
