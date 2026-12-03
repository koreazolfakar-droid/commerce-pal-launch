package store.spacecallapp.app;

enum ShopColumnMode {
    Grid("grid", 2), Dense("dense", 3);

    final String key;
    final int columns;

    ShopColumnMode(String key, int columns) {
        this.key = key;
        this.columns = columns;
    }

    static ShopColumnMode fromKey(String key) {
        return Dense.key.equals(key) ? Dense : Grid;
    }
}
