package store.spacecallapp.app

import org.junit.Assert.assertEquals
import org.junit.Test

class OrderProgressRulesTest {
    @Test fun stagesFollowCustomerWebsite() {
        listOf("new" to 0, "confirmed" to 0, "processing" to 1, "ready" to 2,
            "out_for_delivery" to 3, "delivered" to 4, "done" to 4).forEach { (status, index) ->
            assertEquals(status, index, orderStageIndex(status))
        }
    }
    @Test fun trackingAndPricesStackWhenSpaceIsConstrained() {
        assertEquals(false, useStackedOrderLayout(360f, 1f))
        assertEquals(true, useStackedOrderLayout(359f, 1f))
        assertEquals(true, useStackedOrderLayout(400f, 1.3f))
        assertEquals(false, useStackedOrderLayout(400f, 1.24f))
    }
    @Test fun cancelledAndUnknownNeverAppearDelivered() {
        assertEquals(-1, orderStageIndex("cancelled"))
        assertEquals(-1, orderStageIndex("unrecognized"))
    }
}
