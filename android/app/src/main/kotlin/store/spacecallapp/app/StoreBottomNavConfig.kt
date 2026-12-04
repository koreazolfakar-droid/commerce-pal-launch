package store.spacecallapp.app

import android.os.SystemClock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal enum class StoreNavTab(val route: String, val english: String, val arabic: String) {
    Home("/", "Home", "الرئيسية"),
    Search("/search", "Search", "البحث"),
    Bag("/cart", "Bag", "السلة"),
    Orders("/my-orders", "My orders", "طلباتي");

    fun title(ar: Boolean) = if (ar) arabic else english
}

internal data class StoreNavRow(
    val route: String, val label: HomeCopy, val visible: Boolean,
    val sort: Int, val icon: String,
)

internal data class ResolvedStoreNav(val tab: StoreNavTab, val title: String, val icon: String = "")

internal data class StoreBottomNavConfig(
    val rows: List<StoreNavRow> = emptyList(),
    val brandColor: String = "",
) {
    fun resolve(arabic: Boolean): List<ResolvedStoreNav> {
        if (rows.none { destination(it.route) != null })
            return StoreNavTab.entries.map { ResolvedStoreNav(it, it.title(arabic)) }
        val eligible = rows.sortedBy { it.sort }.mapNotNull { row ->
            val tab = destination(row.route) ?: return@mapNotNull null
            val label = row.label.locale(arabic).trim().take(72)
            if (!row.visible || label.isBlank()) null else Triple(row, tab, label)
        }
        val explicitOrders = eligible.any { (row, _, _) -> row.route == "/my-orders" }
        return eligible.mapNotNull { (row, tab, label) ->
            if (row.route == "/categories") {
                if (explicitOrders) null else ResolvedStoreNav(tab, tab.title(arabic), "ClipboardList")
            } else ResolvedStoreNav(tab, label, row.icon)
        }.distinctBy { it.tab }.sortedBy { it.tab.ordinal }
    }

    companion object {
        private fun destination(route: String): StoreNavTab? = when (route) {
            "/categories" -> StoreNavTab.Orders
            else -> StoreNavTab.entries.find { it.route == route }
        }

        fun parse(snapshot: JSONObject): StoreBottomNavConfig {
            val settings = snapshot.optJSONObject("settings")
            val brandColor = StorefrontBrand.normalize(settings?.opt("brand_color")).orEmpty()
            val rows = snapshot.optJSONArray("navigation") ?: return StoreBottomNavConfig(brandColor = brandColor)
            return StoreBottomNavConfig((0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                fun text(k: String) = if (row.isNull(k)) "" else row.optString(k).trim()
                val route = text("href")
                if (text("area") != "bottom" || destination(route) == null) return@mapNotNull null
                StoreNavRow(route, HomeCopy(text("label"), text("label_en"), text("label_ar")),
                    row.optBoolean("is_visible", false), row.optInt("sort_order"), text("icon_value")
                        .takeIf { text("icon_type") == "lucide" }.orEmpty())
            }, brandColor = brandColor)
        }
    }
}

internal object StoreBottomNavState {
    private val current = MutableStateFlow(StoreBottomNavConfig())
    val config = current.asStateFlow()
    private val refreshLock = Mutex()
    @Volatile private var lastUpdated = -1L

    fun publish(snapshot: JSONObject) {
        current.value = StoreBottomNavConfig.parse(snapshot)
        lastUpdated = SystemClock.elapsedRealtime()
    }

    // Home already fetches CMS. A direct entry to another screen can load it without Home.
    suspend fun prime(): Unit = refreshLock.withLock {
        val now = SystemClock.elapsedRealtime()
        if (lastUpdated >= 0 && now - lastUpdated < 60_000) return@withLock
        try {
            val snapshot = withContext(Dispatchers.IO) { NativeCatalog().publicCms() }
            // If Home published while we fetched, keep the newer authoritative snapshot.
            if (lastUpdated < now) publish(snapshot)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Last known configuration remains in place; never redirect because CMS is offline.
        }
    }
}
