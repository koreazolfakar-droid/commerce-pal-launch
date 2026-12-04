package store.spacecallapp.app

/** Search is intentionally scoped to the authenticated, already loaded history. */
internal object SupportRecentSearch {
    fun filter(messages: List<SupportChatMessage>, term: String): List<SupportChatMessage> {
        val query = term.trim().take(100)
        if (query.isEmpty()) return messages
        return messages.filter { it.text.contains(query, ignoreCase = true) ||
            it.quote?.text?.contains(query, ignoreCase = true) == true ||
            it.product?.title?.contains(query, ignoreCase = true) == true ||
            it.product?.arabicTitle?.contains(query, ignoreCase = true) == true }
    }

    fun suggestions(ar: Boolean): List<String> = if (ar)
        listOf("أريد الاستفسار عن منتج", "أحتاج مساعدة بطلبي", "استفسار عن التوصيل")
    else listOf("Product inquiry", "Help with my order", "Delivery inquiry")
}
