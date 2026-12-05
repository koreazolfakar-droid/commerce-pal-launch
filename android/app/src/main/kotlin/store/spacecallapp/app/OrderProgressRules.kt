package store.spacecallapp.app

/** Same five customer-facing stages as the web storefront. Unknown states never imply progress. */
internal fun orderStageIndex(status: String): Int = when (status) {
    "new", "confirmed" -> 0
    "processing" -> 1
    "ready" -> 2
    "out_for_delivery" -> 3
    "delivered", "done" -> 4
    else -> -1
}
