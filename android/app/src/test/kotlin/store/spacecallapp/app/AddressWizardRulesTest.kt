package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class AddressWizardRulesTest {
    @Test fun lebaneseArabicAndPersianDigitsWorkForLocationAndPhone() {
        val expected = DeliveryPoint(33.89, 35.5)
        assertEquals(expected, addressCoordinates(" ٣٣٫٨٩ ", "۳۵٫۵"))
        assertEquals(expected, addressCoordinates("33.89", "35.5"))
        assertEquals(DeliveryPoint(-33.89, -35.5), addressCoordinates("−٣٣٫٨٩", "-۳۵٫۵"))
        assertEquals("+961 70 123 456", addressDigits("+٩٦١ ٧٠ ١٢٣ ٤٥٦"))
    }

    @Test fun locationRejectsInvalidIncompleteAndOutOfRangeCoordinates() {
        for ((lat, lon) in listOf("" to "35.5", "٣٣٫" to "35.5", "90.01" to "35.5",
            "33.89" to "180.01", "NaN" to "0", "1e2" to "0", "33,89" to "35.5", "0" to "Infinity")) {
            assertNull(addressCoordinates(lat, lon))
        }
        assertEquals(DeliveryPoint(-90.0, 180.0), addressCoordinates("-90", "180"))
    }

    @Test fun typeFiltersFieldsLikeTheWebsite() {
        assertEquals(listOf(AddressTypeFields(true, true), AddressTypeFields(true, false),
            AddressTypeFields(true, false), AddressTypeFields(true, true), AddressTypeFields(true, true),
            AddressTypeFields(false, false)), NativeAddressDraft.TYPES.map(::addressTypeFields))
        assertEquals(AddressTypeFields(false, false), addressTypeFields("unknown"))
    }
}
