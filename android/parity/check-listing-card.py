"""Require a rendered, in-stock listing card with price before title and a real option label."""

import sys
import unicodedata
import xml.etree.ElementTree as ET


def is_price(value):
    return ("$" in value or "USD" in value) and sum(c.isdecimal() for c in value) >= 2


def normalized(value):
    return "".join(c for c in value if unicodedata.category(c) != "Cf").strip()


def check(path, package):
    for node in ET.parse(path).iter("node"):
        desc = node.get("content-desc", "")
        if node.get("package") != package or "catalog-product:" not in desc:
            continue
        children = tuple(node.iter("node"))
        texts = [normalized(child.get("text", "")) for child in children if child.get("text")]
        stock = next((i for i, value in enumerate(texts) if value in ("In stock", "متوفر")), -1)
        price = next((i for i, value in enumerate(texts) if is_price(value)), -1)
        if price < 0 or stock <= price + 2:
            continue
        # An optional struck-through price precedes the title; the option summary follows it.
        copy = [value for value in texts[price + 1:stock] if not is_price(value)]
        if len(copy) != 2 or any(not value or value not in normalized(desc) for value in copy):
            continue
        if not any(child.get("class") == "android.widget.ImageButton"
                   and child.get("clickable") == "true"
                   and child.get("enabled") == "true"
                   and child.get("content-desc", "").startswith(
                       ("Save to wishlist:", "Remove from wishlist:", "حفظ في المفضلة:", "إزالة من المفضلة:"))
                   for child in children):
            continue
        return True
    return False


if __name__ == "__main__":
    if not check(sys.argv[1], sys.argv[2]):
        sys.exit("No visible native catalog card has current price → title → option → stock and wishlist.")
