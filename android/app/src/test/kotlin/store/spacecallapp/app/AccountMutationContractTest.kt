package store.spacecallapp.app

import java.io.IOException
import java.math.BigDecimal
import org.junit.Assert.*
import org.junit.Test

class AccountMutationContractTest {
    private val customerId = "00000000-0000-0000-0000-000000000001"
    private val otherId = "00000000-0000-0000-0000-000000000002"
    private val addressId = "00000000-0000-0000-0000-000000000003"
    private val variantId = "00000000-0000-0000-0000-000000000004"
    private val orderId = "00000000-0000-0000-0000-000000000005"
    private val address = NativeAddressDraft("Test", "apartment", "Test street", "", "", "",
        "70000000", "", DeliveryPoint(33.6, 35.4))
    private val open = AddressSaveRecord(customerId, addressId, true, false)
    private val done = open.copy(draft = false)
    private val order = AdditionOrder(orderId, "TEST-ORDER", "USD", BigDecimal("45.00"), "confirmed")
    private val quote = AdditionQuote(variantId, "USD", BigDecimal("8.00"), 4)

    @Test fun addressCreateAndFinalizeRetryDoesNotCreateTwice() {
        var found: AddressSaveRecord? = null
        var writes = 0
        var finishes = 0
        fun save() = saveNewAddressDraft(customerId, addressId, address, { found }, {
            assertEquals(address.point, it)
            writes++
            open.also { found = it }
        }, {
            finishes++
            if (finishes == 1) throw IOException("isolated finalize timeout")
            done.also { found = it }
        })
        assertThrows(IOException::class.java) { save() }
        save()
        save()
        assertEquals(1, writes)
        assertEquals(2, finishes)
    }

    @Test fun wrongOwnerWrongAddressEditDraftAndUnknownStateAreNotMutated() {
        for (row in listOf(open.copy(ownerId = otherId), open.copy(id = otherId), open.copy(editing = true),
            open.copy(draft = null))) {
            assertThrows(StoreApiError::class.java) {
                saveNewAddressDraft(customerId, addressId, address, { row },
                    { error("Unexpected create") }, { error("Unexpected finalize") })
            }
        }
    }

    @Test fun finalizationMustReturnSameNonDraftRecord() {
        for (row in listOf(open, done.copy(ownerId = otherId), done.copy(id = otherId), done.copy(draft = null))) {
            assertThrows(StoreApiError::class.java) {
                saveNewAddressDraft(customerId, addressId, address, { null }, { open }, { row })
            }
        }
    }

    @Test fun additionRetryReusesExactFrozenPriceQuantityAndId() {
        val attempt = AdditionAttempt(order, quote, 2)
        val sent = mutableListOf<Map<String, Any>>()
        fun submit() = submitAdditionRequest(attempt) { fields ->
            sent.add(fields)
            if (sent.size == 1) throw IOException("isolated response timeout")
            AdditionAcknowledgement(attempt.id, "pending")
        }
        assertThrows(IOException::class.java) { submit() }
        submit()
        assertEquals(listOf(sent[0], sent[0]), sent)
        assertEquals(mapOf("p_id" to attempt.id, "p_order_id" to orderId, "p_variant_id" to variantId,
            "p_quantity" to 2, "p_expected_price" to BigDecimal("8.00"),
            "p_expected_total" to BigDecimal("45.00")), sent[1])
        assertEquals(BigDecimal("61.00"), attempt.estimatedTotal)
    }

    @Test fun invalidAdditionNeverReachesTransportAndBadAcknowledgementsFail() {
        for (attempt in listOf(AdditionAttempt(order, quote, 5), AdditionAttempt(order, quote.copy(currency = "EUR"), 1),
            AdditionAttempt(order.copy(status = "shipped"), quote, 1),
            AdditionAttempt(order, quote.copy(maxQuantity = 100), 21))) {
            assertEquals("invalid_addition", assertThrows(StoreApiError::class.java) {
                submitAdditionRequest(attempt) { error("Unexpected request") }
            }.code)
        }
        val valid = AdditionAttempt(order, quote, 1)
        for (ack in listOf(AdditionAcknowledgement(otherId, "pending"), AdditionAcknowledgement(valid.id, "unknown"))) {
            assertEquals("invalid_support_response", assertThrows(StoreApiError::class.java) {
                submitAdditionRequest(valid) { ack }
            }.code)
        }
    }
}
