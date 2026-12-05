package store.spacecallapp.app

import android.content.Context
import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.util.Locale

private data class SearchCollection(val id: String, val name: String, val arabic: String, val handle: String) {
    fun title(ar: Boolean) = if (ar) arabic.ifBlank { name } else name
}

private data class SearchResults(val products: List<NativeProduct>, val collections: List<SearchCollection>)

private object SearchPreviewRepository {
    private const val CACHE_MS = 60_000L
    private val mutex = Mutex()
    private var catalog: SearchResults? = null
    private var expiresAt = 0L

    suspend fun search(query: String, ar: Boolean): SearchResults {
        val source = mutex.withLock {
            catalog?.takeIf { SystemClock.elapsedRealtime() < expiresAt } ?: withContext(Dispatchers.IO) {
                val api = NativeCatalog()
                val products = ShopPriceOrder.readComplete({ offset -> api.list(offset, "", "", "") }, NativeCatalog.PAGE_SIZE)
                val rows = api.collections()
                val collections = (0 until rows.length()).mapNotNull { index ->
                    val row = rows.optJSONObject(index) ?: return@mapNotNull null
                    val id = row.infoText("id").takeIf(NativeCatalog::validCategoryId) ?: return@mapNotNull null
                    val handle = row.infoText("handle").takeIf(ShopCollectionFacets::visible) ?: return@mapNotNull null
                    val name = row.infoText("title").takeIf(String::isNotBlank) ?: return@mapNotNull null
                    SearchCollection(id, name, row.infoText("title_ar"), handle)
                }
                SearchResults(products, collections)
            }.also {
                catalog = it
                expiresAt = SystemClock.elapsedRealtime() + CACHE_MS
            }
        }
        return withContext(Dispatchers.Default) {
            val term = query.lowercase(Locale.ROOT)
            val products = source.products.asSequence().filter { it.matches(query) }
                .sortedWith(compareByDescending<NativeProduct> {
                    val title = it.displayTitle(ar).lowercase(Locale.ROOT)
                    when {
                        title == term -> 3
                        title.startsWith(term) -> 2
                        title.contains(term) -> 1
                        else -> 0
                    }
                }.thenBy { it.displayTitle(ar).lowercase(Locale.ROOT) }).take(8).toList()
            val collections = source.collections.filter {
                it.title(ar).contains(query, ignoreCase = true) || it.handle.contains(query, ignoreCase = true)
            }.take(6)
            SearchResults(products, collections)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun StoreSearchOverlay(ar: Boolean, links: StorefrontScreenLinks, dismiss: () -> Unit) {
    fun l(en: String, arabic: String) = if (ar) arabic else en
    var text by rememberSaveable { mutableStateOf("") }
    val context = LocalContext.current
    val preferences = remember(context) { context.getSharedPreferences("space-call-search", Context.MODE_PRIVATE) }
    var recent by remember(preferences) {
        mutableStateOf(runCatching {
            val data = JSONArray(preferences.getString("recent", "[]"))
            (0 until minOf(data.length(), 6)).map { data.getString(it) }
        }.getOrDefault(emptyList()))
    }
    val query = text.trim()
    var retry by remember { mutableIntStateOf(0) }
    val result by key(query) {
        produceState<Result<SearchResults>?>(null, query, retry) {
            value = null
            if (query.isEmpty()) return@produceState
            delay(250)
            value = try { Result.success(SearchPreviewRepository.search(query, ar)) }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { Result.failure(e) }
        }
    }
    val colors = MaterialTheme.colorScheme
    val title = l("Search products", "البحث عن المنتجات")
    val images = remember { PublicHomeRepository() }

    Dialog(onDismissRequest = dismiss, properties = DialogProperties(usePlatformDefaultWidth = false,
        decorFitsSystemWindows = false)) {
        val focus = remember { FocusRequester() }
        val keyboard = LocalSoftwareKeyboardController.current
        fun open(action: () -> Unit) {
            if (query.isNotBlank()) {
                recent = (listOf(query) + recent.filterNot { it.equals(query, ignoreCase = true) }).take(6)
                preferences.edit().putString("recent", JSONArray(recent).toString()).apply()
            }
            keyboard?.hide()
            dismiss()
            action()
        }
        fun submit() {
            if (query.isNotEmpty()) open { links.searchResults(query) }
        }
        LaunchedEffect(Unit) {
            focus.requestFocus()
            keyboard?.show()
        }
        Surface(Modifier.fillMaxSize().semantics { paneTitle = title }, color = colors.surface) {
            Box(Modifier.fillMaxSize().statusBarsPadding().imePadding().navigationBarsPadding(),
                contentAlignment = Alignment.TopCenter) {
                Column(Modifier.widthIn(max = 768.dp).fillMaxSize().padding(16.dp)) {
                    Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large).background(colors.surfaceVariant)
                        .padding(start = 12.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        Icon(painterResource(R.drawable.ic_store_search), null,
                            Modifier.size(16.dp), tint = colors.onSurfaceVariant)
                        BasicTextField(value = text, onValueChange = { text = it.take(200) },
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp).focusRequester(focus)
                                .semantics { contentDescription = title },
                            textStyle = MaterialTheme.typography.bodyMedium.copy(color = colors.onBackground),
                            cursorBrush = SolidColor(colors.primary),
                            singleLine = true, keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = { submit() }),
                            decorationBox = { inner ->
                                Box(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(horizontal = 8.dp, vertical = 8.dp),
                                    contentAlignment = Alignment.CenterStart) {
                                    if (text.isEmpty()) Text(l("Search for products...", "ابحث عن منتج أو علامة تجارية…"),
                                        color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    inner()
                                }
                            })
                        if (text.isNotEmpty()) {
                            TextButton(onClick = { text = ""; focus.requestFocus(); keyboard?.show() },
                                modifier = Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Text(l("Clear", "مسح"), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                        IconButton(onClick = dismiss) {
                            Icon(painterResource(R.drawable.ic_store_close), l("Close search", "إغلاق البحث"),
                                Modifier.size(17.dp))
                        }
                    }
                    HorizontalDivider(Modifier.padding(top = 12.dp), color = colors.outlineVariant)
                    // The website scrolls the entire results area, including empty, loading and error states.
                    // Search actions stay outside this list, so shrinking for the IME cannot scroll them away.
                    LazyColumn(Modifier.fillMaxWidth().weight(1f),
                        contentPadding = PaddingValues(top = 16.dp)) {
                        if (query.isEmpty() && recent.isNotEmpty()) item("recent") {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text(l("Recent searches", "عمليات البحث الأخيرة"), Modifier.weight(1f),
                                    style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                TextButton(onClick = {
                                    recent = emptyList()
                                    preferences.edit().remove("recent").apply()
                                }, modifier = Modifier.heightIn(min = 48.dp)) {
                                    Text(l("Clear history", "مسح السجل"))
                                }
                            }
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                recent.forEach { term -> SearchPill(term) { text = term } }
                            }
                            Spacer(Modifier.height(20.dp))
                        }
                        if (query.isEmpty()) item("popular") {
                            Text(l("Popular searches", "عمليات البحث الشائعة"), Modifier.padding(bottom = 8.dp),
                                style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                            val terms = if (ar) listOf("آيفون", "سامسونج", "شاومي", "سماعات", "شاحن", "باور بانك")
                                else listOf("iPhone", "Samsung", "Xiaomi", "Earbuds", "Charger", "Power bank")
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                terms.forEach { term -> SearchPill(term) { text = term } }
                            }
                        } else {
                            val data = result?.getOrNull()
                            when {
                                result == null -> item("loading") { SearchMessage(l("Searching…", "جارٍ البحث…")) }
                                result?.isFailure == true -> item("retry") {
                                    StorefrontFeedback(R.drawable.ic_store_search,
                                        l("Search could not load. Please try again.", "تعذّر تحميل النتائج. حاول مجددًا."),
                                        actionLabel = l("Try again", "أعد المحاولة")) { retry++ }
                                }
                                data != null && data.products.isEmpty() && data.collections.isEmpty() -> item("empty") {
                                    StorefrontFeedback(R.drawable.ic_store_search,
                                        l("No matches found. Try a product name or category.",
                                            "لا توجد نتائج مطابقة. جرّب اسم المنتج أو نوعه."))
                                }
                                data != null -> {
                                    if (data.collections.isNotEmpty()) item("collections") {
                                        Text(l("Collections", "المجموعات"), style = MaterialTheme.typography.labelMedium,
                                            color = colors.onSurfaceVariant)
                                        Spacer(Modifier.height(8.dp))
                                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            data.collections.forEach { item ->
                                                SearchPill(item.title(ar)) { open { links.collection(item.id, item.title(ar)) } }
                                            }
                                        }
                                        Spacer(Modifier.height(20.dp))
                                    }
                                    if (data.products.isNotEmpty()) item("products") {
                                        Text(l("Products", "المنتجات"), style = MaterialTheme.typography.labelMedium,
                                            color = colors.onSurfaceVariant)
                                        Spacer(Modifier.height(8.dp))
                                    }
                                    itemsIndexed(data.products, key = { _, item -> item.handle }) { index, product ->
                                        if (index > 0) HorizontalDivider(color = colors.outlineVariant)
                                        SearchProduct(product, images, ar) { open { links.product(product.handle) } }
                                    }
                                }
                            }
                        }
                    }
                    if (query.isNotEmpty()) {
                        Button(onClick = ::submit, modifier = Modifier.fillMaxWidth().padding(top = 12.dp).heightIn(min = 48.dp),
                            shape = MaterialTheme.shapes.medium) {
                            Text(l("View all results", "عرض كل النتائج"))
                            Spacer(Modifier.width(8.dp))
                            Icon(painterResource(R.drawable.ic_store_arrow), null, Modifier.size(16.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SearchPill(title: String, open: () -> Unit) {
    Surface(onClick = open, shape = RoundedCornerShape(50), color = MaterialTheme.colorScheme.surfaceVariant) {
        Box(Modifier.heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 8.dp),
            contentAlignment = Alignment.Center) {
            Text(title, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun SearchMessage(message: String) {
    Box(Modifier.fillMaxWidth().padding(vertical = 14.dp).semantics {
        liveRegion = LiveRegionMode.Polite
    }, contentAlignment = Alignment.Center) {
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun SearchProduct(product: NativeProduct, images: HomeRepository, ar: Boolean, open: () -> Unit) {
    val price = product.price
    val marker = if (BuildConfig.DEBUG) Modifier.semantics { contentDescription = "search-suggestion:${product.handle}" }
        else Modifier
    Row(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open)
        .then(marker).padding(vertical = 12.dp, horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        ShopPhoto(product.photos.firstOrNull(), images, Modifier.size(56.dp), shape = MaterialTheme.shapes.small)
        Column(Modifier.weight(1f)) {
            Text(product.displayTitle(ar), maxLines = 2, overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            if (product.brand.isNotBlank()) Text(product.brand, maxLines = 1, overflow = TextOverflow.Ellipsis,
                style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (price != null) Text(productMoney(price, product.currency, ar),
                style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary)
        }
    }
}
