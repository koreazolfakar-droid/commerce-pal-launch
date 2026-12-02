package store.spacecallapp.app

import android.os.SystemClock
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URL
import javax.net.ssl.HttpsURLConnection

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
        val token = grant.optString("access_token")
        val expected = grant.optJSONObject("user")?.optString("id").orEmpty()
        val deadline = AndroidAuthPolicy.expiry(started, grant.optLong("expires_in")) ?: throw rejected()
        if (!AndroidAuthPolicy.validBearer(token) || !NativeCatalog.validCategoryId(expected)) throw rejected()

        // Do not trust account claims parsed from the Google credential or from a locally decoded JWT.
        val customer = request("/user", "GET", bearer = token)
        if (customer.optString("id") != expected || customer.optBoolean("is_anonymous", false)
            || customer.optString("role") != "authenticated" || deadline <= SystemClock.elapsedRealtime()) throw rejected()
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
        val url = URL("https://" + NativeCatalog.HOST + "/auth/v1" + path)
        val connection = url.openConnection() as HttpsURLConnection
        connection.requestMethod = method
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 8_000
        connection.readTimeout = 10_000
        connection.setRequestProperty("apikey", BuildConfig.STOREFRONT_PUBLIC_KEY)
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("Cache-Control", "no-store")
        if (bearer != null) {
            if (!AndroidAuthPolicy.validBearer(bearer)) throw rejected()
            connection.setRequestProperty("Authorization", "Bearer " + bearer)
        }
        try {
            if (body != null) {
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                if (bytes.size > 18_000) throw rejected()
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            if (status !in 200..299) throw rejected()
            if (status == 204 || path.startsWith("/logout")) return JSONObject()
            connection.inputStream.use { input ->
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(4096)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    if (output.size() + count > 128_000) throw rejected()
                    output.write(buffer, 0, count)
                }
                return JSONObject(output.toString("UTF-8"))
            }
        } finally {
            connection.disconnect()
        }
    }

    private fun rejected() = IOException("Customer authentication was not confirmed")
}
