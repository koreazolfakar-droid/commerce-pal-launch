package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.math.BigDecimal

/** A server-validated historical product snapshot, not a current stock or price quote. */
internal data class SupportProductSnapshot(val handle: String, val title: String, val arabicTitle: String,
    val image: String?, val price: BigDecimal, val currency: String, val variant: String, val available: Boolean, val productId: String? = null, val variantId: String? = null) {
    companion object {
        fun parse(row: JSONObject?): SupportProductSnapshot? {
            if (row == null) return null
            val handle = row.optString("handle")
            val title = (row.opt("title") as? String)?.trim()?.take(240).orEmpty()
            val price = row.opt("price")?.toString()?.toBigDecimalOrNull() ?: return null
            val currency = row.optString("currency")
            if (!NativeProduct.safeHandle(handle) || title.isBlank() || price.signum() < 0 ||
                price > BigDecimal("1000000000") || price.scale() !in -9..8 || !currency.matches(Regex("[A-Z]{3}"))) return null
            val variant = (row.opt("variant") as? String)?.trim()?.take(120).orEmpty()
                .takeUnless { it.matches(Regex("default( title)?", RegexOption.IGNORE_CASE)) }.orEmpty()
            return SupportProductSnapshot(handle, title, (row.opt("title_ar") as? String)?.take(240).orEmpty(),
                (row.opt("image") as? String)?.takeIf(NativeCatalog::allowedPhoto),
                price, currency, variant, row.optBoolean("available"),
                row.optString("product_id").takeIf(NativeCatalog::validCategoryId),
                row.optString("variant_id").takeIf(NativeCatalog::validCategoryId))
        }
    }
}

@Composable
internal fun SupportSnapshotCard(product: SupportProductSnapshot, ar: Boolean, images: HomeRepository, open: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(Modifier.fillMaxWidth().padding(bottom = 6.dp), shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, colors.outline), color = colors.surface) {
        Column(Modifier.padding(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ShopPhoto(product.image, images, Modifier.size(48.dp), shape = RoundedCornerShape(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(if (ar) product.arabicTitle.ifBlank { product.title } else product.title,
                        style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold,
                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(productMoney(product.price, product.currency, ar), fontWeight = FontWeight.SemiBold,
                        style = MaterialTheme.typography.bodySmall)
                    if (product.variant.isNotBlank()) Text(product.variant, style = MaterialTheme.typography.bodySmall)
                    Text(if (product.available) { if (ar) "متوفر" else "Available" }
                        else { if (ar) "غير متوفر" else "Unavailable" }, style = MaterialTheme.typography.labelSmall,
                        color = if (product.available) colors.tertiary else colors.error)
                }
            }
            HorizontalDivider(Modifier.padding(top = 4.dp), color = colors.outline)
            Text(if (ar) "وقت الإرسال" else "At time of sending", style = MaterialTheme.typography.labelSmall)
            TextButton(onClick = open) { Text(if (ar) "عرض المنتج" else "View product") }
        }
    }
}
