package store.spacecallapp.app

import android.graphics.Bitmap
import android.os.SystemClock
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
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

internal data class HomeSections(
    val categories: List<String> = emptyList(),
    val brands: List<String> = emptyList(),
    val bestSellers: List<NativeProduct> = emptyList(),
    val newArrivals: List<NativeProduct> = emptyList(),
    val deals: List<NativeProduct> = emptyList(),
) {
    companion object {
        private fun rank(names: List<String>) = names.filter(String::isNotBlank)
            .groupingBy { it }.eachCount().entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .take(8).map { it.key }

        fun merchandised(best: List<NativeProduct>, latest: List<NativeProduct>, offers: List<NativeProduct>,
            count: Int, manual: Boolean): HomeSections {
            val seen = mutableSetOf<String>()
            fun unique(items: List<NativeProduct>, limit: Int) =
                items.asSequence().filter { seen.add(it.handle) }.take(limit).toList()
            val discounts = offers.filter { item ->
                val price = item.price
                val before = item.compare
                item.available && price != null && before != null && before.signum() > 0 && before > price &&
                    before.subtract(price).multiply(java.math.BigDecimal(200)) >= before
            }
            val manualDeals = if (manual) unique(discounts, 10) else emptyList()
            val featured = unique(best, 10)
            val deals = if (manual) manualDeals else unique(discounts, count.coerceIn(1, 10))
            val newest = unique(latest, 12)
            return from(latest).copy(bestSellers = featured, deals = deals, newArrivals = newest)
        }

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
    suspend fun bestsellers(count: Int): List<NativeProduct> = firstPage().filter { it.bestSeller }.take(count)
    suspend fun newest(): List<NativeProduct> = firstPage()
    suspend fun selected(ids: List<String>): List<NativeProduct> = emptyList()
    suspend fun chrome(): HomeChrome
    suspend fun brandProducts(id: String): List<NativeProduct> = emptyList()
    suspend fun categories(): List<HomeCategory>?
    suspend fun image(url: String): Bitmap?
}

internal class PublicHomeRepository(private val catalog: NativeCatalog = NativeCatalog()) : HomeRepository {
    // All storefront activities share this bounded public-image cache. No authenticated
    // response, customer data or bearer token is stored here.
    private companion object {
        val images = object : LruCache<String, Bitmap>(12 * 1024 * 1024) {
            override fun sizeOf(key: String, value: Bitmap) = value.byteCount
        }
        val imageRequests = Semaphore(4)
    }

    private val brandCache = LruCache<String, Pair<Long, List<NativeProduct>>>(32)

    override suspend fun chrome(): HomeChrome = supervisorScope {
        val cms = async(Dispatchers.IO) { optional { catalog.publicCms().also { StoreBottomNavState.publish(it) } } }
        val categories = async(Dispatchers.IO) { optional { catalog.homeCategories(true) } }
        val collections = async(Dispatchers.IO) { optional { catalog.collections() } }
        HomeChrome.parse(cms.await(), categories.await(), collections.await())
    }

    override suspend fun brandProducts(id: String): List<NativeProduct> = withContext(Dispatchers.IO) {
        brandCache.get(id)?.takeIf { SystemClock.elapsedRealtime() - it.first < 60_000 }?.second
            ?: catalog.homeBrandProducts(id).toList().also { brandCache.put(id, SystemClock.elapsedRealtime() to it) }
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
    override suspend fun bestsellers(count: Int) = withContext(Dispatchers.IO) { catalog.homeBestsellers(count).toList() }
    override suspend fun newest() = withContext(Dispatchers.IO) { catalog.homeNewest().toList() }
    override suspend fun selected(ids: List<String>) = withContext(Dispatchers.IO) { catalog.homeMerchandise(ids).toList() }
    override suspend fun image(url: String): Bitmap? = withContext(Dispatchers.IO) {
        images.get(url) ?: imageRequests.withPermit {
            images.get(url) ?: catalog.image(url)?.also { images.put(url, it) }
        }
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

    private suspend fun <T> load(block: suspend () -> T): T? = try { block() }
    catch (e: CancellationException) { throw e }
    catch (_: Exception) { null }

    init { refresh() }

    fun refresh() {
        if (loading) return
        loading = true
        mutable.value = mutable.value.copy(refreshing = true, failed = false)
        viewModelScope.launch {
            try {
                supervisorScope {
                    val metadata = async { repository.chrome() }
                    val recent = async { load { repository.newest() } }
                    val chrome = metadata.await()
                    mutable.value = mutable.value.copy(chrome = chrome)
                    val merchandising = chrome.merchandising
                    val latest = recent.await()
                    val featured = async {
                        load {
                            when (merchandising.featuredSource) {
                                "best_sellers" -> repository.bestsellers(merchandising.count)
                                "newest" -> latest.orEmpty().take(merchandising.count)
                                "manual" -> repository.selected(merchandising.featuredIds).take(merchandising.count)
                                else -> emptyList()
                            }
                        }
                    }
                    val deals = async {
                        load {
                            when {
                                !merchandising.dealsEnabled -> emptyList()
                                merchandising.dealsManual -> repository.selected(merchandising.dealsIds)
                                else -> repository.firstPage()
                            }
                        }
                    }
                    val best = featured.await()
                    val offers = deals.await()
                    val next = HomeSections.merchandised(best.orEmpty(), latest.orEmpty(), offers.orEmpty(),
                        merchandising.dealsCount, merchandising.dealsManual)
                    val previous = mutable.value.sections
                    mutable.value = mutable.value.copy(sections = next.copy(
                        bestSellers = if (best == null) previous.bestSellers else next.bestSellers,
                        newArrivals = if (latest == null) previous.newArrivals else next.newArrivals,
                        deals = if (offers == null) previous.deals else next.deals,
                    ), refreshing = false, failed = latest == null || best == null || offers == null)
                }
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
