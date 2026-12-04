package store.spacecallapp.app

import org.junit.Assert.*
import org.junit.Test

class SupportDeliveryTest {
    private val time = "2026-12-04T17:31:13.123456+00:00"

    @Test fun onlyCustomerMessagesShowDeliveryStatus() {
        assertNull(SupportDelivery.fromServer(false, time, time))
        assertEquals(SupportDelivery.SENT, SupportDelivery.fromServer(true, null, null))
    }

    @Test fun usesReadThenDeliveredThenPersisted() {
        assertEquals(SupportDelivery.READ, SupportDelivery.fromServer(true, time, time))
        assertEquals(SupportDelivery.READ, SupportDelivery.fromServer(true, null, "2026-12-04T17:32:13Z"))
        assertEquals(SupportDelivery.DELIVERED, SupportDelivery.fromServer(true, time, null))
        assertEquals(SupportDelivery.DELIVERED, SupportDelivery.fromServer(true, time, "null"))
        assertEquals(SupportDelivery.SENT, SupportDelivery.fromServer(true, "", "unknown"))
    }
}
