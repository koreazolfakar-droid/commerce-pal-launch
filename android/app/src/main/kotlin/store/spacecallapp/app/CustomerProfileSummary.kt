package store.spacecallapp.app

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

internal class CustomerProfileSummary private constructor(
    val fields: CustomerProfileFields, private val owner: String, private val version: String,
) {
    companion object {
        private const val TABLE = "store_customer_profiles"
        private const val SELECT = "user_id,full_name,phone,email,updated_at"
        private val versionFormat = Regex("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,6})?(?:Z|[+-]\\d{2}:\\d{2})")

        private fun scope(session: CustomerAppSession): String {
            val id = session.customerId
            if (AppCustomerSession.state.value !== session || !NativeCatalog.validCategoryId(id)) {
                throw StoreApiError("invalid_session")
            }
            return id
        }

        fun load(session: CustomerAppSession): CustomerProfileSummary? {
            val id = scope(session)
            val rows = CustomerStoreApi.rows(TABLE, session, mapOf(
                "select" to SELECT,
                "user_id" to "eq.$id",
                "limit" to "2",
            ))
            return decode(rows, id)
        }

        /** Existing row: optimistic, owner-filtered patch. Missing row: insert only, never overwrite. */
        fun save(session: CustomerAppSession, previous: CustomerProfileSummary?,
            draft: CustomerProfileFields): CustomerProfileSummary {
            val id = scope(session)
            if (previous != null && previous.owner != id) throw StoreApiError("invalid_session")
            val fields = draft.changesFrom(previous?.fields ?: CustomerProfileFields())
            if (fields.isEmpty()) return previous ?: throw StoreApiError("empty_profile")
            val bearer = session.accessToken() ?: throw StoreApiError("invalid_session")
            val payload = JSONObject().apply {
                fields.forEach { (key, value) -> put(key, value ?: JSONObject.NULL) }
                if (previous == null) put("user_id", id)
            }
            val path = Uri.parse("/rest/v1/$TABLE").buildUpon().appendQueryParameter("select", SELECT).apply {
                if (previous != null) {
                    appendQueryParameter("user_id", "eq.$id")
                    appendQueryParameter("updated_at", "eq.${previous.version}")
                } else {
                    appendQueryParameter("on_conflict", "user_id")
                }
            }.build().toString()
            val result = CustomerStoreApi.request(path, if (previous == null) "POST" else "PATCH", payload, bearer,
                prefer = if (previous == null) "resolution=ignore-duplicates,return=representation" else "return=representation")
            return decode(JSONArray(result), id) ?: throw StoreApiError("profile_changed")
        }

        private fun decode(rows: JSONArray, id: String): CustomerProfileSummary? {
            if (rows.length() == 0) return null
            val row = rows.optJSONObject(0)
            if (rows.length() != 1 || row == null || row.optString("user_id") != id) {
                throw StoreApiError("invalid_profile_response")
            }
            val version = row.optString("updated_at")
            if (!versionFormat.matches(version)) throw StoreApiError("invalid_profile_response")
            fun read(key: String) = (row.opt(key) as? String)?.trim().orEmpty()
            return CustomerProfileSummary(CustomerProfileFields(read("full_name"), read("phone"), read("email")), id, version)
        }
    }
}
