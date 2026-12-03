package store.spacecallapp.app;

/** Allowlisted server sorts and explicit sorts that need a complete catalog feed. */
enum ShopSortMode {
    Featured("featured", "sort_order.asc,created_at.desc,id.asc"),
    Newest("newest", "created_at.desc,sort_order.asc,id.asc"),
    PriceLow("price-asc", ""),
    PriceHigh("price-desc", ""),
    Discount("discount", "");

    final String key;
    final String order;

    ShopSortMode(String key, String order) {
        this.key = key;
        this.order = order;
    }

    boolean isPrice() { return this == PriceLow || this == PriceHigh; }

    static ShopSortMode fromKey(String key) {
        for (ShopSortMode mode : values()) if (mode.key.equals(key)) return mode;
        return Featured;
    }
}
