package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class AndroidAuthPolicyTest {
    @Test fun validatesConfiguredPublicWebClientId() {
        assertTrue(AndroidAuthPolicy.configured("123456789012-abcdef123.apps.googleusercontent.com"))
        assertFalse(AndroidAuthPolicy.configured(""))
        assertFalse(AndroidAuthPolicy.configured("https://example.net"))
        assertFalse(AndroidAuthPolicy.configured("123-a.apps.googleusercontent.com\n"))
    }

    @Test fun nonceIsRandomAndHashUsesLowercaseHex() {
        val raw = AndroidAuthPolicy.newNonce()
        assertTrue(raw.matches(Regex("[a-f0-9]{64}")))
        assertNotEquals(raw, AndroidAuthPolicy.newNonce())
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", AndroidAuthPolicy.hashNonce("abc"))
    }

    @Test fun normalizesLocalInternationalAndArabicPhoneDigits() {
        assertEquals("+96170123456", AndroidAuthPolicy.phone("70 123 456"))
        assertEquals("+9611234567", AndroidAuthPolicy.phone("٠١ ٢٣٤ ٥٦٧"))
        assertEquals("+96170123456", AndroidAuthPolicy.phone("961 70 123 456"))
        assertEquals("+15551234567", AndroidAuthPolicy.phone("+1 (555) 123-4567"))
        assertEquals("123456", AndroidAuthPolicy.asciiDigits("١٢٣ ٤٥٦"))
        assertNull(AndroidAuthPolicy.phone("+961"))
        assertNull(AndroidAuthPolicy.phone("+1234567890123456"))
    }

    @Test fun validatesBearerAndBoundsExpiry() {
        assertTrue(AndroidAuthPolicy.validBearer("header.payload.signature"))
        assertFalse(AndroidAuthPolicy.validBearer("one.two.three\r\nInjection"))
        assertFalse(AndroidAuthPolicy.validBearer("one..three"))
        assertNull(AndroidAuthPolicy.expiry(50L, 0L))
        assertEquals(3_600_050L, AndroidAuthPolicy.expiry(50L, 3600L))
        assertEquals(86_400_050L, AndroidAuthPolicy.expiry(50L, Long.MAX_VALUE))
        assertNull(AndroidAuthPolicy.expiry(Long.MAX_VALUE - 3, 120L))
    }
}
