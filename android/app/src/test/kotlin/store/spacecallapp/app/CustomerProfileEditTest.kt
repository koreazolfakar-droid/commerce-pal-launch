package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class CustomerProfileEditTest {
    @Test fun keepsUneditedValuesOutOfThePatch() {
        val previous = CustomerProfileFields("حسين", "+961 71 123 456", "contact@example.org")
        val next = previous.copy(fullName = "  حسين علي  ")
        assertEquals(mapOf("full_name" to "حسين علي"), next.changesFrom(previous))
        assertTrue(previous.copy(fullName = " حسين ").changesFrom(previous).isEmpty())
    }

    @Test fun supportsClearingOptionalContactValues() {
        val previous = CustomerProfileFields("Name", "12345", "contact@example.org")
        assertEquals(mapOf("phone" to null, "email" to null),
            previous.copy(phone = "", email = " ").changesFrom(previous))
    }

    @Test fun rejectsInvalidAndOverlongEdits() {
        fun invalid(fields: CustomerProfileFields) =
            runCatching { fields.changesFrom(CustomerProfileFields()) }.exceptionOrNull()
        assertNotNull(invalid(CustomerProfileFields(fullName = "a".repeat(121))))
        assertNotNull(invalid(CustomerProfileFields(phone = "call me")))
        assertNotNull(invalid(CustomerProfileFields(email = "person@example")))
        assertNotNull(invalid(CustomerProfileFields(email = "person@example.org\nnext@example.org")))
        assertNotNull(invalid(CustomerProfileFields(fullName = "Hello\nWorld")))
        assertNotNull(invalid(CustomerProfileFields(phone = "1".repeat(33))))
        assertNotNull(invalid(CustomerProfileFields(email = "a".repeat(195) + "@test.com")))
    }
}
