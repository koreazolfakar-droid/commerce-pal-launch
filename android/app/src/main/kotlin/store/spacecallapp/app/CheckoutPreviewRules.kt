package store.spacecallapp.app

import java.math.BigDecimal

internal data class CheckoutPreviewSummary(
    val subtotal: BigDecimal, val delivery: BigDecimal, val total: BigDecimal, val currency: String,
)

internal object CheckoutPreviewRules {
    private val format = Regex("[0-9]{1,8}(?:\\.[0-9]{1,2})?")
    fun summary(subtotal: CartSubtotal?, configuredFee: String?): CheckoutPreviewSummary? {
        subtotal ?: return null
        // Match the storefront's default only after a successful CMS response without the setting.
        val raw = configuredFee?.trim() ?: "2"
        if (!format.matches(raw)) return null
        val fee = raw.toBigDecimal().setScale(2)
        return CheckoutPreviewSummary(subtotal.amount, fee, subtotal.amount + fee, subtotal.currency)
    }
}
