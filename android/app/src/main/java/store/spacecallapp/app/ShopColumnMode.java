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

    static boolean supportsDenseGrid(int screenWidthDp, float fontScale) {
        return screenWidthDp >= 360 && fontScale <= 1.15f;
    }

    int columnsFor(int screenWidthDp, float fontScale) {
        // Widen each card as the system font grows to keep prices and options readable.
        float minTwoColumnWidth = 320 * Math.max(1f, fontScale / 1.2f);
        if (screenWidthDp < minTwoColumnWidth) return 1;
        return supportsDenseGrid(screenWidthDp, fontScale) ? columns : Grid.columns;
    }
}
