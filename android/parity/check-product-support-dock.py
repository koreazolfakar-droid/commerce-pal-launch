"""Verify the native product support button does not cover any scrollable detail."""
import re
import sys
import xml.etree.ElementTree as ET

SUPPORT = {"Customer support chat", "محادثة دعم العملاء"}
PURCHASE = {"Add to cart", "أضف إلى السلة", "Sold out", "نفد المخزون"}


def bounds(node):
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if not match:
        raise ValueError("Product control has no screen bounds")
    return tuple(map(int, match.groups()))


def check(root, package):
    owned = [n for n in root.iter("node") if n.get("package") == package]
    parents = {child: parent for parent in owned for child in parent}
    scrolls = {n for n in owned if n.get("scrollable") == "true"}
    outer = [n for n in scrolls if not any(p in scrolls for p in ancestors(n, parents))]
    if len(outer) != 1:
        raise ValueError("Expected one outer native product body")
    shortcuts = [n for n in owned if n.get("content-desc") in SUPPORT]
    if len(shortcuts) != 1:
        raise ValueError("Expected one localized native product support button")
    control = next((n for n in [*shortcuts, *ancestors(shortcuts[0], parents)]
                    if n.get("clickable") == "true" and n.get("enabled") == "true"), None)
    if control is None:
        raise ValueError("Product support button is not enabled")
    left, top, right, bottom = bounds(control)
    if top < bounds(outer[0])[3] or right - left < 48 or bottom - top < 48:
        raise ValueError("Support button is above the purchase panel or covers the product body")
    if not any(n.get("text") in PURCHASE and bounds(n)[1] >= bottom for n in owned):
        raise ValueError("Support button overlaps or displaced its neighboring purchase actions")


def ancestors(node, parents):
    while node in parents:
        node = parents[node]
        yield node


if __name__ == "__main__":
    try:
        package, path = sys.argv[1:]
        check(ET.parse(path).getroot(), package)
    except (ValueError, OSError, ET.ParseError) as error:
        sys.exit(str(error))
    print("Native product support is docked below the product body and above purchase actions")
