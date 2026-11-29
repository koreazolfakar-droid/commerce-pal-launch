package store.spacecallapp.business

import org.junit.Assert.*
import org.junit.Test

class InboxTest {
    @Test fun filterNeedsReply() { assertEquals(2, filterInbox(demoInbox(), "", true).size) }
    @Test fun searchCustomerAndProduct() {
        assertEquals("demo-1", filterInbox(demoInbox(), "a56", false).single().id)
        assertEquals("demo-2", filterInbox(demoInbox(), "demo2@example.invalid", false).single().id)
    }
    @Test fun replyChangesStatus() {
        val updated = addReply(demoInbox().first(), " Yes ")
        assertFalse(updated.needsReply)
        assertEquals("Yes", updated.messages.last().text)
    }
    @Test(expected = IllegalArgumentException::class) fun blankReplyRejected() { addReply(demoInbox().first(), "  ") }
    @Test(expected = IllegalArgumentException::class) fun longReplyRejected() { addReply(demoInbox().first(), "a".repeat(2001)) }
}
