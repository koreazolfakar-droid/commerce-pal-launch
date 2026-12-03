package store.spacecallapp.app;

/** Closed set of server-side sort expressions for the paginated public catalog. */
enum ShopSortMode {
    Featured("featured", "sort_order.asc,created_at.desc,id.asc"),
    Newest("newest", "created_at.desc,sort_order.asc,id.asc");

    final String key;
    final String order;

    ShopSortMode(String key, String order) {
        this.key = key;
        this.order = order;
    }

    static ShopSortMode fromKey(String key) {
        return Newest.key.equals(key) ? Newest : Featured;
    }
}
