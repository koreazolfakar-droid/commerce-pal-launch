package store.spacecallapp.app

import android.os.SystemClock
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.util.Locale

internal data class HeaderCategory(val id: String, val slug: String, val title: String, val titleAr: String) {
    fun title(ar: Boolean) = if (ar) titleAr.ifBlank { title } else title
}

internal fun headerCategoryOptions(rows: List<HeaderCategory>) = rows
    .filter { NativeCatalog.validCategoryId(it.id) && it.title.isNotBlank() }
    .distinctBy { it.id.lowercase(Locale.ROOT) }

private object HeaderCategoryRepository {
    private const val CACHE_MS = 5 * 60 * 1000L
    private val mutex = Mutex()
    private var last: List<HeaderCategory>? = null
    private var expiresAt = 0L

    suspend fun read(): List<HeaderCategory> = mutex.withLock {
        last?.takeIf { SystemClock.elapsedRealtime() < expiresAt }?.let { return@withLock it }
        withContext(Dispatchers.IO) {
            val rows = NativeCatalog().homeCategories(false)
            headerCategoryOptions((0 until rows.length()).mapNotNull { index ->
                val row = rows.optJSONObject(index) ?: return@mapNotNull null
                fun field(key: String) = if (row.isNull(key)) "" else row.optString(key).trim()
                HeaderCategory(field("id"), field("slug"), field("name"), field("name_ar"))
            })
        }.also {
            last = it
            expiresAt = SystemClock.elapsedRealtime() + CACHE_MS
        }
    }
}

// Measured on the live mobile storefront (the bundled CSS overrides h-8).
private val HeaderCategoryPillHeight = 36.dp

@Composable
internal fun HeaderCategoryNav(ar: Boolean, dark: Boolean, activeCategoryId: String, onAll: () -> Unit,
    onCategory: (String, String) -> Unit) {
    val options by produceState<List<HeaderCategory>?>(null) {
        value = try { HeaderCategoryRepository.read() }
        catch (c: CancellationException) { throw c }
        catch (_: Exception) { emptyList() }
    }
    if (options?.isEmpty() == true) return
    val colors = MaterialTheme.colorScheme
    // The bottom bar already primes this public CMS snapshot on these screens.
    val storefront by StoreBottomNavState.config.collectAsStateWithLifecycle()
    val brand = remember(storefront.brandColor, dark) { StorefrontBrand.colors(storefront.brandColor, dark) }
    val (activeFill, activeText) = brand ?: (colors.primary to colors.onPrimary)
    LazyRow(
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = if (ar) "تصنيفات المنتجات" else "Product categories" },
        // The browser snaps the first pill to scroll-padding-inline: 4px.
        contentPadding = PaddingValues(start = 4.dp, end = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        val categories = options
        if (categories == null) items(6) {
            Box(Modifier.height(44.dp)) {
                Box(Modifier.width(80.dp).height(HeaderCategoryPillHeight).background(colors.surfaceVariant, CircleShape))
            }
        } else {
            item("all") {
                HeaderCategoryChip(if (ar) "الكل" else "All", activeCategoryId.isBlank(),
                    R.drawable.ic_header_category_grid, activeFill, activeText,
                    if (ar) "عرض كل المنتجات" else "Browse all products", onAll)
            }
            items(categories, key = { it.id }) { item ->
                val label = item.title(ar)
                HeaderCategoryChip(label, selected = item.id == activeCategoryId, icon = when (item.slug) {
                    "laptops" -> R.drawable.ic_header_category_laptop
                    "accessories" -> R.drawable.ic_header_category_package
                    else -> null
                }, activeFill = activeFill, activeText = activeText, actionLabel = if (ar) "افتح التصنيف: $label" else "Open category: $label") { if (item.id != activeCategoryId) onCategory(item.id, label) }
            }
        }
    }
}

@Composable
private fun HeaderCategoryChip(label: String, selected: Boolean, @DrawableRes icon: Int?,
    activeFill: Color, activeText: Color, actionLabel: String, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val foreground = if (selected) activeText else colors.onSurfaceVariant
    // The visual pill matches the web row; the Android hit area stays taller.
    Box(Modifier.heightIn(min = 44.dp).semantics { contentDescription = actionLabel }
        .selectable(selected = selected, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.TopCenter) {
        Row(Modifier.heightIn(min = HeaderCategoryPillHeight).background(if (selected) activeFill else colors.surfaceVariant, CircleShape)
            .border(1.dp, if (selected) activeFill else colors.outline, CircleShape)
            .padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            if (icon != null) Icon(painterResource(icon), null, Modifier.size(16.dp), tint = foreground)
            Text(label, Modifier.widthIn(max = 112.dp), color = foreground, fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold, lineHeight = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
