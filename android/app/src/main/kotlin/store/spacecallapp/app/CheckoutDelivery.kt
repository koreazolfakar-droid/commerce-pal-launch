package store.spacecallapp.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import android.os.CancellationSignal
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import kotlin.coroutines.resume

internal data class CheckoutAddress(
    val id: String, val title: String, val city: String, val detail: String,
    val phone: String, val location: DeliveryPoint?, val isDefault: Boolean = false,
) {
    companion object {
        private const val FIELDS = "id,nickname,area_street,formatted_address,building_name,building_number," +
            "floor,unit,door_details,delivery_instructions,phone,latitude,longitude,is_default,user_id"

        fun load(session: CustomerAppSession): List<CheckoutAddress> {
            val rows = CustomerStoreApi.rows("store_customer_addresses", session, mapOf(
                "select" to FIELDS, "user_id" to "eq.${session.customerId}", "is_draft" to "eq.false",
                "order" to "is_default.desc,updated_at.desc",
            ))
            return (0 until rows.length()).mapNotNull { index ->
                rows.optJSONObject(index)?.takeIf { it.optString("user_id") == session.customerId }?.checkoutAddress()
            }
        }

        private fun JSONObject.checkoutAddress(): CheckoutAddress? {
            fun field(key: String) = if (isNull(key)) "" else optString(key).trim()
            val id = field("id").takeIf(CartRules::validId) ?: return null
            val street = field("area_street")
            val formatted = field("formatted_address")
            val building = listOf(field("building_name"), field("building_number")).filter(String::isNotBlank).joinToString(" ")
            val detail = listOf(formatted.ifBlank { street }, building,
                field("floor").takeIf(String::isNotBlank)?.let { "Floor: $it" }.orEmpty(),
                field("unit").takeIf(String::isNotBlank)?.let { "Unit: $it" }.orEmpty(),
                field("door_details"), field("delivery_instructions"),
            ).filter(String::isNotBlank).joinToString(", ")
            val title = field("nickname").ifBlank { street.ifBlank { formatted.ifBlank { building } } }
            val point = DeliveryPoint(optDouble("latitude"), optDouble("longitude")).takeIf(DeliveryPoint::valid)
            return CheckoutAddress(id, title, street, detail, field("phone"), point, optBoolean("is_default"))
        }
    }
}

internal object CheckoutLocation {
    val permissions = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

    fun granted(context: Context) = permissions.any {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

    suspend fun locate(context: Context): DeliveryPoint? {
        val manager = context.getSystemService(LocationManager::class.java) ?: return null
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        if (!granted(context)) return null
        val providers = if (fine) listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            else listOf(LocationManager.NETWORK_PROVIDER)
        for (provider in providers) {
            if (provider !in manager.allProviders || !manager.isProviderEnabled(provider)) continue
            val result = withTimeoutOrNull(8_000L) {
                suspendCancellableCoroutine { continuation ->
                    val cancellation = CancellationSignal()
                    continuation.invokeOnCancellation { cancellation.cancel() }
                    try {
                        LocationManagerCompat.getCurrentLocation(
                            manager, provider, cancellation, ContextCompat.getMainExecutor(context),
                        ) { location ->
                            val point = location?.let { DeliveryPoint(it.latitude, it.longitude, it.accuracy.toDouble()) }
                            continuation.resume(point?.takeIf(DeliveryPoint::valid))
                        }
                    } catch (_: SecurityException) {
                        continuation.resume(null)
                    } catch (_: IllegalArgumentException) {
                        continuation.resume(null)
                    }
                }
            }
            if (result != null) return result
        }
        return null
    }
}
