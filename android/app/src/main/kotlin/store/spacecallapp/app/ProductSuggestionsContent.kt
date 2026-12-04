package store.spacecallapp.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun ProductSuggestionsContent(detail: AndroidProductDetail, catalog: NativeCatalog, images: HomeRepository,
    ar: Boolean, dark: Boolean, columns: ShopColumnMode, setColumns: (ShopColumnMode) -> Unit,
    openCategory: (String, String) -> Unit, openBrand: (String, String) -> Unit, openProduct: (String) -> Unit) {
    if (detail.category == null && detail.brandId == null) return
    var retry by remember(detail.id) { mutableIntStateOf(0) }
    val suggestions by produceState<Result<ProductSuggestions>?>(null, detail.id, retry) {
        value = null
        try {
            value = Result.success(withContext(Dispatchers.IO) { ProductSuggestionRepository.load(catalog, detail) })
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { value = Result.failure(e) }
    }
    val result = suggestions?.getOrNull()
    val category = detail.category
    val brandId = detail.brandId
    if (suggestions?.isFailure == true) TextButton(onClick = { retry++ }) {
        Text(if (ar) "أعد تحميل الاقتراحات" else "Retry product suggestions")
    }
    if (result != null && result.similar.isNotEmpty()) {
        val title = if (result.sameBrand.isNotEmpty()) {
            if (ar) "منتجات قد تعجبك" else "You may also like"
        } else if (ar) "بدائل من الفئة نفسها" else "Alternatives in this category"
        SuggestionGrid(title, result.similar, images, ar, dark, columns, openProduct,
            viewAll = category?.let { { openCategory(it.id, it.title(ar)) } },
            setColumns = setColumns)
    }
    if (result != null && result.sameBrand.isNotEmpty()) {
        val brandName = detail.product.brand
        SuggestionGrid(if (ar) "المزيد من $brandName" else "More from $brandName",
            result.sameBrand, images, ar, dark, columns, openProduct,
            viewAll = brandId?.let { { openBrand(it, brandName) } })
    }
}

@Composable
private fun SuggestionGrid(title: String, items: List<NativeProduct>, images: HomeRepository, ar: Boolean,
    dark: Boolean, columns: ShopColumnMode, open: (String) -> Unit, viewAll: (() -> Unit)?,
    setColumns: ((ShopColumnMode) -> Unit)? = null) {
    Column(Modifier.fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        HorizontalDivider(color = MaterialTheme.colorScheme.outline)
        Text(title, Modifier.padding(top = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold)
        if (viewAll != null || setColumns != null) Row(verticalAlignment = Alignment.CenterVertically) {
            if (viewAll != null) OutlinedButton(onClick = viewAll, modifier = Modifier.heightIn(min = 44.dp)) {
                Text(if (ar) "عرض الكل" else "View all")
            }
            if (setColumns != null) {
                Spacer(Modifier.weight(1f))
                for (option in ShopColumnMode.values()) {
                    FilledTonalIconToggleButton(checked = columns == option, onCheckedChange = { setColumns(option) }) {
                        val dense = option == ShopColumnMode.Dense
                        Icon(painterResource(if (dense) R.drawable.ic_shop_three_columns else R.drawable.ic_shop_two_columns),
                            if (dense) { if (ar) "ثلاثة أعمدة" else "Three columns" }
                            else { if (ar) "عمودان" else "Two columns" })
                    }
                }
            }
        }
        val discounts = items.any { it.discountPercent() != null }
        items.chunked(columns.columns).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                row.forEach { product ->
                    val marker = if (BuildConfig.DEBUG) Modifier.semantics {
                        contentDescription = "suggested-product:${product.handle}"
                    } else Modifier
                    Card(onClick = { open(product.handle) }, modifier = Modifier.weight(1f).then(marker),
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)) {
                        ShopPhoto(product.photos.firstOrNull(), images,
                            Modifier.padding(5.dp).fillMaxWidth().aspectRatio(1f),
                            crop = false, shape = RoundedCornerShape(10.dp), artwork = Modifier.padding(4.dp),
                            stageColor = Color(if (dark) StorefrontColors.darkImageStage else StorefrontColors.lightImageStage))
                        HomeProductCopy(product, ar, discounts)
                    }
                }
                repeat(columns.columns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}
