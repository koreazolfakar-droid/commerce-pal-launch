package store.spacecallapp.app

internal enum class SupportDelivery {
    SENT, DELIVERED, READ;

    companion object {
        // PostgREST emits timestamptz as ISO-8601 strings. Null/malformed fields are not receipts.
        private val serverTime = Regex("""\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})""")
        fun fromServer(own: Boolean, deliveredAt: String?, readAt: String?): SupportDelivery? {
            if (!own) return null
            return when {
                readAt != null && serverTime.matches(readAt) -> READ
                deliveredAt != null && serverTime.matches(deliveredAt) -> DELIVERED
                else -> SENT // The message itself came from the authorized, persisted server history.
            }
        }
    }
}
