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
    Shop("/shop", "Shop", "المتجر"),
    Search("/search", "Search", "البحث"),
    Bag("/cart", "Cart", "السلة"),
    Account("/account", "My account", "حسابي");

    fun title(ar: Boolean) = if (ar) arabic else english
}

internal data class StoreNavRow(
    val route: String, val label: HomeCopy, val visible: Boolean,
    val sort: Int, val icon: String,
)

internal data class ResolvedStoreNav(val tab: StoreNavTab, val title: String, val icon: String = "") {
    // Compact the standard English tab without changing custom merchandising labels.
    val tabLabel: String
        get() = if (tab == StoreNavTab.Account && title.equals("My account", ignoreCase = true))
            "Account" else title
}

internal data class StoreBottomNavConfig(
    val rows: List<StoreNavRow> = emptyList(),
    val brandColor: String = "",
) {
    fun resolve(arabic: Boolean): List<ResolvedStoreNav> {
        val byRoute = rows.sortedBy { it.sort }.groupBy { it.route }
        return StoreNavTab.entries.mapNotNull { tab ->
            val row = byRoute[tab.route]?.firstOrNull { it.visible }
            if (row == null && byRoute.containsKey(tab.route) && tab !in nativeDestinations)
                return@mapNotNull null
            val title = row?.label?.locale(arabic)?.trim()?.take(72).orEmpty()
            ResolvedStoreNav(tab, title.ifBlank { tab.title(arabic) }, row?.icon.orEmpty())
        }
    }

    companion object {
        private val nativeDestinations = setOf(StoreNavTab.Shop, StoreNavTab.Account)

        fun parse(snapshot: JSONObject): StoreBottomNavConfig {
            val settings = snapshot.optJSONObject("settings")
            val brandColor = StorefrontBrand.normalize(settings?.opt("brand_color")).orEmpty()
            val rows = snapshot.optJSONArray("navigation") ?: return StoreBottomNavConfig(brandColor = brandColor)
            return StoreBottomNavConfig((0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                fun text(k: String) = if (row.isNull(k)) "" else row.optString(k).trim()
                val route = text("href")
                if (text("area") != "bottom" || StoreNavTab.entries.none { it.route == route }) return@mapNotNull null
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
