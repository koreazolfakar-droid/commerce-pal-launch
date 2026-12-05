"""Locate a bounded native action on a specific homepage product card."""
import re
import sys
import xml.etree.ElementTree as ET

MARKER = re.compile(r"home-(?:brand-product:[a-z0-9-]+|product):([a-z0-9][a-z0-9-]*)")
LABELS = {
    "add": (r"Add (.+) to cart", r"أضف (.+) إلى السلة"),
    "preview": (r"Quick view (.+)", r"معاينة (.+)"),
    "save": (r"Save to wishlist: (.+)", r"حفظ في المفضلة: (.+)"),
    "remove": (r"Remove from wishlist: (.+)", r"إزالة من المفضلة: (.+)"),
}


def target(root, owner, handle, action="add"):
    def owned(nodes):
        return [n for n in nodes if n.get("package") == owner]

    def marker(n):
        return MARKER.fullmatch(n.get("content-desc", ""))

    parents = {child: node for node in root.iter() for child in node}
    for anchor in owned(root.iter("node")):
        item = marker(anchor)
        if not item or item[1] != handle:
            continue
        card = parents.get(anchor)
        while card is not None and card.get("package") == owner:
            nodes = owned(card.iter("node"))
            if sum(bool(marker(n)) for n in nodes) != 1:
                break  # never select an action from a neighbouring card
            for button in nodes:
                if button.get("clickable") != "true" or button.get("enabled") != "true":
                    continue
                descriptions = [button.get("content-desc", "")]
                descriptions.extend(n.get("content-desc", "") for n in owned(button)
                                    if n.get("clickable") != "true")
                for value in descriptions:
                    match = next((m for pattern in LABELS[action] if (m := re.fullmatch(pattern, value))), None)
                    bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", button.get("bounds", ""))
                    if match and bounds:
                        l, t, r, b = map(int, bounds.groups())
                        if r - l >= 100 and b - t >= 100:
                            return (l + r) // 2, (t + b) // 2, match[1]
            card = parents.get(card)
    raise ValueError(f"Expected visible QA product with enabled Home {action}: {handle}")


if __name__ == "__main__":
    try:
        path, owner, handle, *actions = sys.argv[1:]
        x, y, title = target(ET.parse(path).getroot(), owner, handle, *actions)
        print(x, y, title, sep="\t")
    except (ValueError, ET.ParseError, OSError, KeyError) as exc:
        sys.exit(str(exc))
