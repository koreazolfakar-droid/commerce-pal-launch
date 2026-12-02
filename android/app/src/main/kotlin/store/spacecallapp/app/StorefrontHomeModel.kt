package store.spacecallapp.app

import android.graphics.Bitmap
import android.util.LruCache
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal data class HomeSections(
    val categories: List<String> = emptyList(),
    val brands: List<String> = emptyList(),
    val bestSellers: List<NativeProduct> = emptyList(),
    val newArrivals: List<NativeProduct> = emptyList(),
) {
    companion object {
        private fun rank(names: List<String>) = names.filter(String::isNotBlank)
            .groupingBy { it }.eachCount().entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .take(8).map { it.key }

        fun from(products: List<NativeProduct>) = HomeSections(
            categories = rank(products.map { it.type }),
            brands = rank(products.map { it.brand }),
            bestSellers = products.filter { it.bestSeller }.take(10),
            newArrivals = products.sortedByDescending { it.created }.take(10),
        )
    }
}

internal interface HomeRepository {
    suspend fun firstPage(): List<NativeProduct>
    suspend fun chrome(): HomeChrome
    suspend fun categories(): List<HomeCategory>?
    suspend fun image(url: String): Bitmap?
}

internal class PublicHomeRepository(private val catalog: NativeCatalog = NativeCatalog()) : HomeRepository {
    private val images = object : LruCache<String, Bitmap>(12 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }

    override suspend fun chrome(): HomeChrome = supervisorScope {
        val cms = async(Dispatchers.IO) { optional { catalog.publicCms() } }
        val categories = async(Dispatchers.IO) { optional { catalog.homeCategories(true) } }
        HomeChrome.parse(cms.await(), categories.await())
    }

    override suspend fun categories(): List<HomeCategory>? = withContext(Dispatchers.IO) {
        HomeChrome.parse(null, optional { catalog.homeCategories(false) }).categories
    }

    private fun <T> optional(block: () -> T): T? = try {
        block()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (_: Exception) {
        null
    }

    override suspend fun firstPage() = withContext(Dispatchers.IO) { catalog.list(0).items.toList() }
    override suspend fun image(url: String): Bitmap? = withContext(Dispatchers.IO) {
        images.get(url) ?: catalog.image(url)?.also { images.put(url, it) }
    }
}

internal data class HomeUiState(
    val sections: HomeSections = HomeSections(),
    val chrome: HomeChrome = HomeChrome(),
    val refreshing: Boolean = true,
    val failed: Boolean = false,
)

internal class StorefrontHomeModel(val repository: HomeRepository) : ViewModel() {
    private val mutable = MutableStateFlow(HomeUiState())
    val state: StateFlow<HomeUiState> = mutable.asStateFlow()
    private var loading = false

    init { refresh() }

    fun refresh() {
        if (loading) return
        loading = true
        mutable.value = mutable.value.copy(refreshing = true, failed = false)
        viewModelScope.launch {
            try {
                supervisorScope {
                    val metadata = async {
                        val chrome = repository.chrome()
                        mutable.value = mutable.value.copy(chrome = chrome)
                    }
                    val results = async { repository.firstPage() }
                    try {
                        mutable.value = mutable.value.copy(sections = HomeSections.from(results.await()))
                    } finally {
                        metadata.await()
                    }
                }
                mutable.value = mutable.value.copy(refreshing = false)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                mutable.value = mutable.value.copy(refreshing = false, failed = true)
            } finally {
                loading = false
            }
        }
    }
}
