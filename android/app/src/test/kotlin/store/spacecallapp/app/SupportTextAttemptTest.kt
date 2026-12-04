package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class SupportTextAttemptTest {
    @Test fun trimsBoundsAndRejectsUnsafeInput() {
        assertNull(SupportTextAttempt.prepare(" \t\n"))
        assertNull(SupportTextAttempt.prepare("a".repeat(2001)))
        assertNull(SupportTextAttempt.prepare("a\u0000b"))
        assertEquals("مرحبا", SupportTextAttempt.prepare(" مرحبا ")?.body)
        assertEquals(2000, SupportTextAttempt.prepare("a".repeat(2000))?.body?.length)
    }

    @Test fun preservesSameIdAfterUnconfirmedSendButChangesForNewText() {
        val first = requireNotNull(SupportTextAttempt.prepare("hello"))
        assertEquals(first.requestId, UUID.fromString(first.requestId).toString())
        assertSame(first, SupportTextAttempt.prepare(" hello ", first))
        assertNotEquals(first.requestId, SupportTextAttempt.prepare("new text", first)?.requestId)
        assertNotEquals(first.requestId, SupportTextAttempt.prepare("hello")?.requestId)
    }
}
