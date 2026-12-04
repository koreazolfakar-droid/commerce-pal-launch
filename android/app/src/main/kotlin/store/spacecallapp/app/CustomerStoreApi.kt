package store.spacecallapp.app

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal class StoreApiError(val code: String) : IOException("Space Call request failed")

/** Only fixed Supabase paths are used by callers. Never forward a customer token on redirect. */
internal object CustomerStoreApi {
    fun function(name: String, session: CustomerAppSession, body: JSONObject): JSONObject {
        val token = session.accessToken() ?: throw StoreApiError("authentication_required")
        val response = JSONObject(request("/functions/v1/$name", "POST", body, token))
        if (!response.optBoolean("ok")) throw StoreApiError(response.errorCode())
        return response
    }

    fun rows(path: String, session: CustomerAppSession, query: Map<String, String>): JSONArray {
        val token = session.accessToken() ?: throw StoreApiError("authentication_required")
        val uri = Uri.parse("/rest/v1/$path").buildUpon()
        query.forEach { (key, value) -> uri.appendQueryParameter(key, value) }
        return JSONArray(request(uri.toString(), "GET", bearer = token))
    }

    fun request(path: String, method: String, body: JSONObject? = null, bearer: String? = null,
        prefer: String? = null, onHttpStatus: ((Int) -> Unit)? = null): String {
        require(path.startsWith("/") && !path.startsWith("//"))
        val connection = URL("https://${NativeCatalog.HOST}$path").openConnection() as HttpsURLConnection
        connection.requestMethod = method
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 8_000
        connection.readTimeout = 15_000
        connection.setRequestProperty("apikey", BuildConfig.STOREFRONT_PUBLIC_KEY)
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("Cache-Control", "no-store")
        if (prefer != null) connection.setRequestProperty("Prefer", prefer)
        if (bearer != null) {
            if (!AndroidAuthPolicy.validBearer(bearer)) throw StoreApiError("invalid_session")
            connection.setRequestProperty("Authorization", "Bearer $bearer")
        }
        try {
            if (body != null) {
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                if (bytes.size > 64 * 1024) throw StoreApiError("payload_too_large")
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            onHttpStatus?.invoke(status)
            if (status in 200..299) {
                return if (status == 204) "" else read(connection.inputStream, 2 * 1024 * 1024)
            }
            val payload = runCatching { JSONObject(read(connection.errorStream, 8 * 1024)) }.getOrNull()
            if (path.startsWith("/auth/v1/")) {
                val code = AndroidAuthPolicy.authResponseCode(status, payload?.optString("code"),
                    connection.getHeaderField("x-sb-error-code"))
                throw StoreApiError(code)
            }
            val code = payload?.errorCode()?.takeUnless { it == "request_failed" }
            throw StoreApiError(code ?: when (status) {
                401 -> "invalid_session"
                429 -> "rate_limited"
                else -> "request_failed"
            })
        } finally {
            connection.disconnect()
        }
    }

    private fun JSONObject.errorCode() =
        optString("error").takeIf { it.matches(Regex("[a-z_]{1,80}")) } ?: "request_failed"

    private fun read(input: java.io.InputStream?, limit: Int): String {
        if (input == null) return ""
        return input.use {
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(4096)
            while (true) {
                val count = it.read(buffer)
                if (count < 0) break
                if (output.size() + count > limit) throw StoreApiError("response_too_large")
                output.write(buffer, 0, count)
            }
            output.toString("UTF-8")
        }
    }
}
