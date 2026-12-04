package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class SupportConversationStatusTest {
    @Test fun openClosedRatedAndBlockedStates() {
        val open = SupportConversationStatus(false, null, null, null)
        assertTrue(open.canSend)
        assertTrue(open.allows(SupportConversationAction.CLOSE, null))
        assertFalse(open.allows(SupportConversationAction.RATE, 5))
        val closed = SupportConversationStatus(false, "closure", "support", null)
        assertFalse(closed.canSend)
        assertTrue(closed.allows(SupportConversationAction.RATE, 5))
        assertFalse(closed.allows(SupportConversationAction.RATE, 0))
        assertTrue(closed.allows(SupportConversationAction.REOPEN, null))
        assertFalse(closed.copy(rating = 4).allows(SupportConversationAction.RATE, 5))
        assertFalse(closed.copy(blocked = true).allows(SupportConversationAction.REOPEN, null))
        assertFalse(open.copy(blocked = true).canSend)
    }
}
