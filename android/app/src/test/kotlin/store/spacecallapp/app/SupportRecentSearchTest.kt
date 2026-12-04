package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Test

class SupportRecentSearchTest {
    private val messages = listOf(
        SupportChatMessage("one", true, "Delivery inquiry"),
        SupportChatMessage("two", false, "أهلاً بك"),
        SupportChatMessage("three", true, "Thanks", SupportChatQuote(false, "Order received"))
    )

    @Test fun filtersRecentTextAndQuotesWithoutReordering() {
        assertEquals(listOf("one"), SupportRecentSearch.filter(messages, " delivery ").map { it.id })
        assertEquals(listOf("two"), SupportRecentSearch.filter(messages, "أهلاً").map { it.id })
        assertEquals(listOf("three"), SupportRecentSearch.filter(messages, "ORDER").map { it.id })
        assertEquals(messages, SupportRecentSearch.filter(messages, " "))
        assertEquals(emptyList<SupportChatMessage>(), SupportRecentSearch.filter(messages, "missing"))
    }

    @Test fun suggestionsMatchBothWebsiteLocales() {
        assertEquals(3, SupportRecentSearch.suggestions(false).size)
        assertEquals("أحتاج مساعدة بطلبي", SupportRecentSearch.suggestions(true)[1])
    }
}
