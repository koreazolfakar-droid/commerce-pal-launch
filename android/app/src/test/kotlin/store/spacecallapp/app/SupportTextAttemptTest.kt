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
    @Test fun productAndVariantArePartOfRetryIdentity() {
        val product = UUID.randomUUID().toString()
        val variant = UUID.randomUUID().toString()
        val first = requireNotNull(SupportTextAttempt.prepare("question", productId = product, variantId = variant))
        assertSame(first, SupportTextAttempt.prepare("question", first, productId = product, variantId = variant))
        assertNotEquals(first.requestId, SupportTextAttempt.prepare("question", first, productId = product)?.requestId)
        assertNull(SupportTextAttempt.prepare("question", variantId = variant))
        assertNull(SupportTextAttempt.prepare("question", productId = "invalid"))
    }
    @Test fun replyContextIsPartOfTheRetryIdentity() {
        val firstId = UUID.randomUUID().toString()
        val secondId = UUID.randomUUID().toString()
        val pending = requireNotNull(SupportTextAttempt.prepare("reply", replyToId = firstId))
        assertEquals(firstId, pending.replyToId)
        assertSame(pending, SupportTextAttempt.prepare(" reply ", pending, firstId))
        assertNotEquals(pending.requestId, SupportTextAttempt.prepare("reply", pending, secondId)?.requestId)
        assertNotEquals(pending.requestId, SupportTextAttempt.prepare("reply", pending)?.requestId)
        assertNull(SupportTextAttempt.prepare("reply", replyToId = "1-1-1-1-1"))
    }
}
