package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class SupportChatReadStateTest {
    private val history = SupportChatHistory(listOf(SupportChatMessage("one", true, "Hello")), false)

    @Test fun networkFailureKeepsLastGoodHistoryUntilRecovery() {
        val ready = SupportChatReadState().loaded(history)
        val stale = ready.failed("request_failed")
        assertSame(history, stale.history)
        assertTrue(stale.failed)
        assertEquals(15_000L, stale.nextDelayMs)
        val recovered = stale.loaded(SupportChatHistory(emptyList(), false))
        assertTrue(recovered.history!!.messages.isEmpty())
        assertFalse(recovered.failed)
        assertEquals(5_000L, recovered.nextDelayMs)
    }

    @Test fun invalidatedSessionClearsMessagesAndStopsReading() {
        val rejected = SupportChatReadState().loaded(history).failed("invalid_session")
        assertNull(rejected.history)
        assertNull(rejected.nextDelayMs)
    }

    @Test fun rateLimitedGetsLongerBackoffAndInitialFailureRemainsVisible() {
        val limited = SupportChatReadState().failed("rate_limited")
        assertNull(limited.history)
        assertTrue(limited.failed)
        assertEquals(60_000L, limited.nextDelayMs)
    }
}
