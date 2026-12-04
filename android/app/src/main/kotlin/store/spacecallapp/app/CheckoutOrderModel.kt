package store.spacecallapp.app

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal data class CheckoutRequest(
    val customer: CheckoutCustomer, val items: List<CheckoutItem>, val bag: List<CartLine>,
    val payment: CheckoutPayment, val quote: CheckoutSummary, val notes: String, val location: DeliveryPoint?,
)

internal sealed interface CheckoutSubmission {
    data object Idle : CheckoutSubmission
    data object Sending : CheckoutSubmission
    data class Failed(val code: String, val canRetry: Boolean = false) : CheckoutSubmission
    data class Confirmed(val order: CreatedOrder, val cartSynced: Boolean) : CheckoutSubmission
}

internal class CheckoutOrderModel(application: Application) : AndroidViewModel(application) {
    private val orders = CheckoutOrders(application)
    private val cart = NativeCartStore(application)
    private val _submission = MutableStateFlow<CheckoutSubmission>(CheckoutSubmission.Idle)
    val submission = _submission.asStateFlow()
    private var pending: Pair<String, CheckoutRequest>? = null

    fun submit(session: CustomerAppSession, request: CheckoutRequest) {
        if (pending != null || _submission.value is CheckoutSubmission.Confirmed) return
        pending = session.customerId to request
        submitPending(session)
    }

    fun retry(session: CustomerAppSession) {
        if (_submission.value is CheckoutSubmission.Failed) submitPending(session)
    }

    fun reset() {
        if (_submission.value == CheckoutSubmission.Sending) return
        pending = null
        _submission.value = CheckoutSubmission.Idle
    }

    private fun submitPending(session: CustomerAppSession) {
        val request = pending?.takeIf { it.first == session.customerId }?.second ?: return
        _submission.value = CheckoutSubmission.Sending
        viewModelScope.launch {
            try {
                val confirmation = withContext(Dispatchers.IO) {
                    val receipt = orders.submit(session, request.customer, request.items, request.payment,
                        request.quote, request.notes, request.location)
                    val synced = cart.completePurchase(request.bag)
                    if (synced) orders.clearAttempt(receipt)
                    CheckoutSubmission.Confirmed(receipt.order, synced)
                }
                pending = null
                _submission.value = confirmation
            } catch (exception: CancellationException) {
                throw exception
            } catch (exception: Exception) {
                val code = (exception as? StoreApiError)?.code ?: "order_failed"
                if (code == "invalid_session") AppCustomerSession.invalidate(session)
                val ambiguous = code !in rejected
                if (!ambiguous) pending = null
                _submission.value = CheckoutSubmission.Failed(code, canRetry = ambiguous)
            }
        }
    }

    private companion object {
        val rejected = setOf("authentication_required", "invalid_session", "insufficient_stock", "pricing_changed",
            "product_or_variant_unavailable", "mixed_currency_order", "idempotency_key_conflict",
            "invalid_delivery_fee_config", "checkout_retry_unavailable", "invalid_customer", "invalid_items",
            "invalid_item", "invalid_item_identifier", "invalid_quantity", "duplicate_variant",
            "invalid_expected_subtotal", "invalid_expected_delivery_fee", "invalid_notes", "invalid_reference",
            "invalid_payment_method", "invalid_delivery_location", "customer_name_required",
            "customer_phone_required", "customer_city_required", "customer_address_required")
    }
}
