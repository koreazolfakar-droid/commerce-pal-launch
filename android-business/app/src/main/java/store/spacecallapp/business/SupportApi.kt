package store.spacecallapp.business

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import javax.net.ssl.HttpsURLConnection

internal class AccessDenied : Exception()
internal class SupportApi(private val session: StaffSession) {
    // Same public project settings as the storefront client. No service-role or refresh token.
    private val origin = "https://rtwyankpxtffqqrasyzw.supabase.co"
    private val publishable = "sb_publishable_iJlqEj16CQ7YKOqAjYWaGQ_LiszVYE0"
    private suspend fun rpc(name: String, body: JSONObject): String = withContext(Dispatchers.IO) {
        if (!session.valid()) throw AccessDenied()
        val conn = URL("$origin/rest/v1/rpc/$name").openConnection() as HttpsURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.requestMethod = "POST"
            conn.connectTimeout = 10000
            conn.readTimeout = 15000
            conn.doOutput = true
            conn.setRequestProperty("apikey", publishable)
            conn.setRequestProperty("Authorization", "Bearer " + session.token)
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Accept", "application/json")
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val status = conn.responseCode
            if (status == 401 || status == 403) throw AccessDenied()
            if (status !in 200..299) throw java.io.IOException("Request failed")
            conn.inputStream.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                var count = input.read(buffer)
                while (count >= 0) {
                    if (output.size() + count > 2_000_000) throw java.io.IOException("Response too large")
                    output.write(buffer, 0, count)
                    count = input.read(buffer)
                }
                output.toString("UTF-8")
            }
        } finally { conn.disconnect() }
    }
    suspend fun inbox(page: Int): Pair<List<Conversation>, Boolean> {
        val result = JSONArray(rpc("list_store_support_inbox", JSONObject().put("p_offset", page * 50)))
        val entries = (0 until minOf(50, result.length())).map { result.getJSONObject(it) }
        val ids = JSONArray(entries.map { it.getString("customer_id") })
        val profiles = if (entries.isEmpty()) JSONArray() else JSONArray(rpc("support_customer_profiles", JSONObject().put("p_customer_ids", ids)))
        val byId = (0 until profiles.length()).map { profiles.getJSONObject(it) }.associateBy { it.getString("customer_id") }
        return entries.map { row ->
            val id = row.getString("customer_id")
            val p = byId[id]
            Conversation(id, p?.optString("full_name")?.takeIf { it.isNotBlank() } ?: "Customer",
                p?.optString("phone").orEmpty(), p?.optString("email").orEmpty(), row.getString("body"),
                row.getString("created_at"), row.getString("sender") == "customer", p?.optInt("order_count") ?: 0,
                p?.optBoolean("phone_verified") ?: false)
        } to (result.length() > 50)
    }
    suspend fun thread(id: String, page: Int): List<Message> {
        val result = JSONArray(rpc("read_store_support_messages_v2", JSONObject().put("p_customer_id", id).put("p_offset", page * 50)))
        return (0 until result.length()).map { i ->
            val m = result.getJSONObject(i)
            val p = m.optJSONObject("product_context")
            val product = p?.let { Product(it.optString("title"), it.optString("currency") + " " + it.optString("price"), it.optString("variant", "")) }
            Message(m.getString("id"), m.getString("body"), m.getString("sender") == "support", m.getString("created_at"), product)
        }.reversed()
    }
    suspend fun send(id: String, body: String) {
        require(validReply(body))
        rpc("send_store_support_message", JSONObject().put("p_customer_id", id).put("p_sender", "support").put("p_body", body.trim()))
    }
}
