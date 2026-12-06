package store.spacecallapp.business

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal object BusinessAvailability {
    // A missing, redirected, malformed or disabled capability must fail closed.
    suspend fun ready(): Boolean = withContext(Dispatchers.IO) {
        val conn = URL("https://www.spacecallapp.store/.well-known/space-call-business.json").openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.useCaches = false
            conn.connectTimeout = 8000
            conn.readTimeout = 8000
            conn.setRequestProperty("Cache-Control", "no-cache")
            conn.setRequestProperty("Accept", "application/json")
            if (conn.responseCode != 200 || !conn.contentType.orEmpty().startsWith("application/json", true)) return@withContext false
            val bytes = conn.inputStream.use { input ->
                val buffer = ByteArray(4097)
                var total = 0
                while (total < buffer.size) {
                    val count = input.read(buffer, total, buffer.size - total)
                    if (count <= 0) break
                    total += count
                }
                if (total > 4096) return@withContext false
                buffer.copyOf(total)
            }
            val value = JSONObject(String(bytes, Charsets.UTF_8))
            value.optBoolean("enabled", false) && value.optInt("protocol", -1) == 1 &&
                value.optString("connectPath") == "/dashboard/business-connect"
        } catch (_: java.io.IOException) { false }
        catch (_: org.json.JSONException) { false }
        finally { conn.disconnect() }
    }
}
