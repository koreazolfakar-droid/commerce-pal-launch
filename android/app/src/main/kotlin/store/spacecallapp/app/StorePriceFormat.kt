package store.spacecallapp.app

import java.math.BigDecimal
import java.text.NumberFormat
import java.util.Currency
import java.util.Locale

internal object StorePriceFormat {
    @JvmStatic
    fun display(amount: BigDecimal, currency: String, arabic: Boolean): String =
        runCatching {
            val unit = Currency.getInstance(currency)
            NumberFormat.getCurrencyInstance(if (arabic) Locale.forLanguageTag("ar-LB") else Locale.US)
                .apply {
                    this.currency = unit
                    unit.defaultFractionDigits.takeIf { it >= 0 }?.let {
                        minimumFractionDigits = it
                        maximumFractionDigits = it
                    }
                }.format(amount)
        }.getOrElse { amount.toPlainString() + " " + currency }
}
