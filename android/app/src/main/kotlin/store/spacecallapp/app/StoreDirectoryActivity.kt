package store.spacecallapp.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray

internal enum class Directory(val path: String, val mode: String) {
    Categories("categories", "cmsCategory"), Brands("brands", "cmsBrand"), Collections("collections", "cmsCollection");

    companion object {
        fun parse(path: String?) = entries.firstOrNull { it.path == path }
    }
}

internal data class DirectoryItem(val id: String, val title: String, val localized: String, val image: String) {
    fun title(ar: Boolean) = if (ar) localized.ifBlank { title } else title
}

private fun directoryItems(catalog: NativeCatalog, type: Directory): List<DirectoryItem> {
    val rows: JSONArray = when (type) {
        Directory.Categories -> catalog.homeCategories(false)
        Directory.Brands -> catalog.publicCms().optJSONArray("brands") ?: throw StoreApiError("invalid_catalog")
        Directory.Collections -> catalog.collections()
    }
    return (0 until rows.length()).mapNotNull { index ->
        val row = rows.optJSONObject(index) ?: return@mapNotNull null
        val id = row.optString("id").takeIf(CartRules::validId) ?: return@mapNotNull null
        val titleKey = if (type == Directory.Collections) "title" else "name"
        val title = row.optString(titleKey).takeIf { it.isNotBlank() && !row.isNull(titleKey) } ?: return@mapNotNull null
        val arKey = "${titleKey}_ar"
        val local = if (row.isNull(arKey)) "" else row.optString(arKey)
        val image = row.optString(if (type == Directory.Brands) "logo_url" else "image_url")
        DirectoryItem(id, title, local, image.takeIf(NativeCatalog::allowedPhoto).orEmpty())
    }
}

class StoreDirectoryActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val type = Directory.parse(intent.getStringExtra("directory"))
        if (type == null) {
            finish()
            return
        }
        enableEdgeToEdge()
        val prefs = getSharedPreferences("space-call-language", MODE_PRIVATE)
        val ar = prefs.getBoolean("arabic", resources.configuration.locales[0].language == "ar")
        val links = StorefrontScreenLinks(this, prefs)
        val catalog = NativeCatalog()
        val repository = PublicHomeRepository(catalog)
        setContent {
            val dark = prefs.getString("theme", null)?.let { it == "dark" } ?: isSystemInDarkTheme()
            SideEffect {
                WindowCompat.getInsetsController(window, window.decorView).apply {
                    isAppearanceLightStatusBars = !dark
                    isAppearanceLightNavigationBars = !dark
                }
            }
            CompositionLocalProvider(LocalLayoutDirection provides if (ar) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                SpaceCallTheme(ar, dark) {
                    val bag = remember { NativeCartStore(this).read().sumOf(CartLine::quantity) }
                    StorefrontScreenChrome(ar, dark, links, null, bag, showCategoryNav = true) { insets ->
                        DirectoryScreen(type, catalog, repository, ar, Modifier.padding(insets)) { item ->
                            startActivity(Intent(this, NativeStoreActivity::class.java)
                                .putExtra("nativeMode", type.mode)
                                .putExtra("nativeQuery", item.id)
                                .putExtra("nativeCaption", item.title(ar)))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DirectoryScreen(type: Directory, catalog: NativeCatalog, repository: HomeRepository,
    ar: Boolean, modifier: Modifier, open: (DirectoryItem) -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var refresh by remember { mutableIntStateOf(0) }
    val response by produceState<Result<List<DirectoryItem>>?>(null, catalog, type, refresh) {
        value = null
        value = try { Result.success(withContext(Dispatchers.IO) { directoryItems(catalog, type) }) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { Result.failure(e) }
    }
    val pageTitle = when (type) {
        Directory.Categories -> l("All Categories", "كل التصنيفات")
        Directory.Brands -> l("All Brands", "كل البراندات")
        Directory.Collections -> l("All collections", "كل المجموعات")
    }
    val description = when (type) {
        Directory.Categories -> l("Choose a category and jump straight to the products you need.",
            "اختر الفئة للوصول إلى المنتجات بسرعة.")
        Directory.Brands -> l("Browse every brand available at Space Call and jump directly to its products.",
            "تصفح جميع البراندات المتوفرة في Space Call وانتقل مباشرة إلى منتجات كل علامة.")
        Directory.Collections -> l("Every active collection published in the Space Call store.",
            "جميع المجموعات النشطة المنشورة في متجر Space Call.")
    }
    val category = type == Directory.Categories
    LazyVerticalGrid(GridCells.Adaptive(if (category) 108.dp else 146.dp), modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(pageTitle, Modifier.semantics { heading() }, fontSize = if (type == Directory.Brands) 32.sp else 24.sp, fontWeight = FontWeight.Bold)
                Text(description, fontSize = 14.sp, lineHeight = 24.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        when {
            response == null -> item(span = { GridItemSpan(maxLineSpan) }) {
                StorefrontLoading(l("Loading…", "جارٍ التحميل…"))
            }
            response?.isFailure == true -> item(span = { GridItemSpan(maxLineSpan) }) {
                StorefrontFeedback(R.drawable.ic_store_bag, l("Could not load this list.", "تعذّر تحميل القائمة."),
                    actionLabel = l("Try again", "أعد المحاولة")) { refresh++ }
            }
            response?.getOrNull().isNullOrEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                StorefrontFeedback(R.drawable.ic_store_bag, l("No results to show.", "لا توجد نتائج لعرضها."))
            }
            else -> items(response?.getOrNull().orEmpty(), key = DirectoryItem::id) {
                DirectoryCard(it, type, repository, ar) { open(it) }
            }
        }
    }
}

@Composable
private fun DirectoryCard(item: DirectoryItem, type: Directory, repository: HomeRepository, ar: Boolean, open: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val compact = type == Directory.Categories
    val shape = RoundedCornerShape(if (compact) 8.dp else 24.dp)
    Surface(onClick = open, shape = shape, border = if (compact) null else BorderStroke(1.dp, colors.outline),
        color = if (compact) colors.background else colors.surface) {
        Column(Modifier.padding(if (compact) 6.dp else 14.dp),
            horizontalAlignment = if (compact) Alignment.CenterHorizontally else Alignment.Start,
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val imageArea = if (compact) Modifier.size(74.dp) else Modifier.fillMaxWidth().height(100.dp)
            Surface(imageArea, shape = RoundedCornerShape(if (compact) 8.dp else 19.dp),
                border = BorderStroke(1.dp, colors.outline),
                color = if (type == Directory.Brands) Color.White else colors.surface) {
                if (item.image.isNotBlank()) ShopPhoto(item.image, repository, Modifier.fillMaxSize().padding(8.dp))
                else if (type == Directory.Brands) Box(contentAlignment = Alignment.Center) {
                    Text(item.title, color = Color(0xff101010), fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, maxLines = 2)
                }
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(item.title(ar), Modifier.weight(1f), fontSize = if (compact) 11.sp else 15.sp,
                    fontWeight = FontWeight.SemiBold, textAlign = if (compact) TextAlign.Center else TextAlign.Start,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!compact) Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(17.dp), tint = colors.primary)
            }
        }
    }
}
