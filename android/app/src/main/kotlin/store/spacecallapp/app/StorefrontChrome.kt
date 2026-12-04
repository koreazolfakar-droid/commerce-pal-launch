package store.spacecallapp.app

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.util.Locale

internal data class HomeCopy(val legacy: String, val en: String, val ar: String) {
    fun locale(arabic: Boolean): String {
        val chosen = if (arabic) ar else en
        return chosen.ifBlank {
            if (legacy.any { it in '\u0600'..'\u06ff' || it in '\u0750'..'\u077f' || it in '\u08a0'..'\u08ff' } == arabic) legacy else ""
        }
    }
}

internal data class HomeAction(val mode: String, val value: String) {
    companion object {
        fun from(type: String, value: String): HomeAction? {
            if (type == "product") return if (NativeProduct.safeHandle(value)) HomeAction("product", value) else null
            if (type != "url" || value.isBlank() || value.startsWith("//")) return null
            val uri = runCatching { URI(value) }.getOrNull() ?: return null
            if (uri.isAbsolute && (uri.scheme != "https" || uri.host != "www.spacecallapp.store"
                    || uri.port != -1 || uri.userInfo != null)) return null
            if (uri.rawQuery != null || uri.rawFragment != null) return null
            val path = uri.rawPath ?: return null
            return when {
                path == "/shop" -> HomeAction("shop", "")
                path == "/search" -> HomeAction("search", "")
                path.startsWith("/category/") -> safe("categorySlug", path.removePrefix("/category/"))
                path.startsWith("/product/") -> safe("product", path.removePrefix("/product/"))
                else -> null
            }
        }

        private fun safe(mode: String, value: String) =
            if (NativeProduct.safeHandle(value)) HomeAction(mode, value) else null
    }
}

internal data class HomeCategory(val id: String, val slug: String, val name: String,
    val arabic: String, val image: String) {
    fun title(ar: Boolean) = if (ar) arabic.ifBlank { name } else name
}

internal data class HomeBrandShowcase(val brand: HomeCategory, val title: String, val description: String)

internal data class HomeCampaign(val id: String, val artwork: String, val title: HomeCopy,
    val summary: HomeCopy, val eyebrow: HomeCopy, val primary: Pair<HomeCopy, HomeAction?>,
    val secondary: Pair<HomeCopy, HomeAction?>, val alignment: String, val vertical: String,
    val shade: Float, val darkText: Boolean, val focusX: Float, val focusY: Float,
    val targetType: String, val targetValue: String) {
    fun artworkAction(ar: Boolean): HomeAction? = HomeHeroPolicy.artworkAction(
        hasCopy = listOf(title, summary, eyebrow).any { it.locale(ar).isNotBlank() },
        hasButton = listOf(primary, secondary).any { (label, route) -> label.locale(ar).isNotBlank() && route != null },
        type = targetType, value = targetValue, route = primary.second,
    )
}

internal object HomeHeroPolicy {
    // CSS mobile fallback: clamp(15rem, 62vw, 20rem). Published CMS artwork is a separate 16:9 frame.
    fun fallbackHeight(viewportDp: Int): Float = (viewportDp * .62f).coerceIn(240f, 320f)

    fun artworkAction(hasCopy: Boolean, hasButton: Boolean, type: String, value: String,
        route: HomeAction?): HomeAction? {
        if (hasCopy || hasButton) return null
        if (route != null) return route
        return if (value.isBlank() && (type.isEmpty() || type == "none")) HomeAction("shop", "") else null
    }
}

internal data class HomeSection(val visible: Boolean, val order: Int, val en: String, val ar: String) {
    fun title(arabic: Boolean, fallback: String) = (if (arabic) ar else en).ifBlank { fallback }
}

internal data class HomeMerchandising(
    val featuredSource: String = "best_sellers", val featuredIds: List<String> = emptyList(),
    val count: Int = 5, val dealsEnabled: Boolean = true, val dealsManual: Boolean = false,
    val dealsIds: List<String> = emptyList(), val dealsCount: Int = 10,
) {
    companion object {
        fun validDate(value: String): String {
            if (!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(value)) return ""
            val format = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply {
                isLenient = false
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }
            return try { value.takeIf { format.parse(it) != null } ?: "" }
            catch (_: java.text.ParseException) { "" }
        }

        fun activeOn(enabled: Boolean, start: String, end: String, today: String): Boolean {
            val from = validDate(start)
            val to = validDate(end)
            return enabled && (from.isEmpty() || today >= from) && (to.isEmpty() || today <= to)
        }
    }
}

internal data class HomeChrome(val campaigns: List<HomeCampaign> = emptyList(),
    val categories: List<HomeCategory>? = null,
    val sections: Map<String, HomeSection> = emptyMap(),
    val storeName: String = "Space Call", val brandColor: String = "",
    val brands: List<HomeCategory> = emptyList(), val merchandising: HomeMerchandising = HomeMerchandising(),
    val brandShowcases: List<HomeBrandShowcase> = emptyList()) {
    fun orderedSections(): List<String> = defaults.entries.filter { sections[it.key]?.visible != false }
        .sortedWith(compareBy<Map.Entry<String, Int>> { sections[it.key]?.order ?: it.value })
        .map { it.key }

    companion object {
        private val defaults = linkedMapOf("hero" to 10, "categories" to 15, "brands" to 20,
            "featured_products" to 30, "trust" to 40)

        fun parse(snapshot: JSONObject?, categories: JSONArray?, collections: JSONArray? = null): HomeChrome {
            val homeRows = snapshot?.optJSONArray("sections").objects().filter { it.text("page_slug") == "home" }
            val today = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.ROOT)
                .apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }.format(java.util.Date())
            val sections = homeRows.filter { it.text("section_key") in defaults }
                .associate { row ->
                    val key = row.text("section_key")
                    val builder = row.optJSONObject("content")?.optJSONObject("builder")
                    val starts = builder.text("startDate")
                    val ends = builder.text("endDate")
                    val scheduled = (starts.isEmpty() || today >= starts) && (ends.isEmpty() || today <= ends)
                    val title = row.copy("title")
                    key to HomeSection(row.optBoolean("is_visible", true) && scheduled,
                        row.optInt("sort_order", defaults.getValue(key)), title.locale(false), title.locale(true))
                }

            val banners = snapshot?.optJSONArray("heroSlides").objects()
                .sortedBy { it.optInt("sort_order", 0) }.mapNotNull { row ->
                    val artwork = row.text("mobile_image_url").takeIf(NativeCatalog::allowedPhoto)
                        ?: row.text("image_url").takeIf(NativeCatalog::allowedPhoto) ?: return@mapNotNull null
                    val visual = row.optJSONObject("visual_config")
                    val focus = visual?.optJSONObject("mobileFocalPoint") ?: visual?.optJSONObject("focalPoint")
                    HomeCampaign(row.text("id"), artwork, row.copy("title"), row.copy("subtitle"),
                        row.copy("eyebrow"),
                        row.copy("button_label") to HomeAction.from(row.text("target_type"), row.text("target_value")),
                        row.copy("secondary_button_label") to HomeAction.from(row.text("secondary_target_type"), row.text("secondary_target_value")),
                        row.text("content_alignment"), visual.text("vertical"),
                        (row.optInt("overlay_opacity", 0).coerceIn(0, 90)) / 100f,
                        row.text("content_theme") == "dark",
                        focus.percent("x"), focus.percent("y"), row.text("target_type"), row.text("target_value"))
                }.take(20)
            val managed = categories?.objects()?.mapNotNull { row ->
                val id = row.text("id")
                val slug = row.text("slug")
                val name = row.text("name")
                if (!NativeCatalog.validCategoryId(id) || !NativeProduct.safeHandle(slug) || name.isBlank()) return@mapNotNull null
                HomeCategory(id, slug, name, row.text("name_ar"), row.text("image_url").takeIf(NativeCatalog::allowedPhoto).orEmpty())
            }?.distinctBy { it.id }

            val brands = snapshot?.optJSONArray("brands").objects()
                .sortedWith(compareByDescending<JSONObject> { it.optBoolean("is_featured", false) }
                    .thenBy { it.optInt("sort_order", 0) })
                .mapNotNull { row ->
                    val id = row.text("id")
                    val name = row.text("name")
                    if (!NativeCatalog.validCategoryId(id) || name.isEmpty()) return@mapNotNull null
                    HomeCategory(id, row.text("slug"), name, row.text("name_ar"),
                        row.text("logo_url").takeIf(NativeCatalog::allowedPhoto).orEmpty())
                }.distinctBy { it.id }
            val brandFlags = snapshot?.optJSONArray("brands").objects().associateBy { it.text("id") }
            val hasManagedFlags = brandFlags.values.any { it.opt("is_featured") is Boolean }
            val collectionByHandle = collections.objects().associateBy { it.text("handle") }
            val showcases = brands.mapNotNull { brand ->
                if (!NativeProduct.safeHandle(brand.slug)) return@mapNotNull null
                val collection = collectionByHandle["hero-brand-${brand.slug}"]
                    ?: collectionByHandle["showcase-${brand.slug}"]
                if (hasManagedFlags && brandFlags[brand.id]?.optBoolean("is_featured") != true && collection == null) {
                    return@mapNotNull null
                }
                HomeBrandShowcase(brand, collection.text("title"), collection.text("description"))
            }
            val featured = homeRows.firstOrNull { it.text("section_key") == "featured_products" }
                ?.optJSONObject("content")?.optJSONObject("builder")?.optJSONObject("settings")
            val source = featured.text("source").ifEmpty { "best_sellers" }
            val ids = featured?.ids("manualProductIds").orEmpty().ifEmpty {
                featured.text("sourceValue").split(',').map(String::trim)
                    .filter(NativeCatalog::validCategoryId).distinct().take(10)
            }
            val merch = HomeMerchandising(source, ids, (featured?.optInt("count", ids.size.takeIf { it > 0 } ?: 5) ?: 5)
                .coerceIn(1, 10), HomeMerchandising.activeOn(featured?.optBoolean("dealsEnabled", true) != false,
                featured.text("dealsStartDate"), featured.text("dealsEndDate"), today),
                featured.text("dealsSource") == "manual", featured?.ids("dealsProductIds").orEmpty(),
                (featured?.optInt("dealsCount", 10) ?: 10).coerceIn(1, 10))
            val title = snapshot?.optJSONObject("settings").text("site_name")
            return HomeChrome(banners, managed, sections, title.take(56).ifBlank { "Space Call" },
                snapshot?.optJSONObject("settings").text("brand_color"), brands, merch, showcases)
        }

        private fun JSONArray?.objects(): List<JSONObject> =
            if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

        private fun JSONObject?.text(key: String): String =
            if (this == null || isNull(key)) "" else optString(key, "").trim()

        private fun JSONObject.ids(key: String): List<String> {
            val rows = optJSONArray(key) ?: return emptyList()
            return (0 until rows.length()).mapNotNull { rows.opt(it) as? String }
                .filter(NativeCatalog::validCategoryId).distinct().take(10)
        }

        private fun JSONObject.copy(key: String) = HomeCopy(text(key), text(key + "_en"), text(key + "_ar"))
        private fun JSONObject?.percent(key: String) =
            this?.optDouble(key, 50.0)?.takeIf { it.isFinite() }?.coerceIn(0.0, 100.0)?.toFloat()?.div(100f) ?: .5f
    }
}
