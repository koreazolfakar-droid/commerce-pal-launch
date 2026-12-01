package store.spacecallapp.business
import org.junit.Assert.*
import org.junit.Test
class InboxTest {
    private val rows = listOf(Conversation("1","Alice","123","a@example.invalid","Phone","",true), Conversation("2","Bob","","","Thanks","",false))
    @Test fun needsReplyAndSearch() { assertEquals("1", filterInbox(rows,"123",true).single().id); assertEquals(1, filterInbox(rows,"",true).size) }
    @Test fun replyValidation() { assertFalse(validReply(" ")); assertFalse(validReply("a".repeat(2001))); assertTrue(validReply("مرحبا")) }
}
