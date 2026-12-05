"""Assert the signed-out checkout total stays visible, without triggering sign-in or writes."""
import re
import sys
import xml.etree.ElementTree as ET

GUEST = {"Sign in to confirm order", "سجّل الدخول لتأكيد الطلب"}
SIGNED_IN = {"Confirm order", "تأكيد الطلب"}
EMPTY = {"There is nothing to check out", "لا توجد منتجات لإتمام الطلب"}
DELIVERY = {"Delivery fee", "رسوم التوصيل"}
CURRENCY = re.compile(r"(?:\$|USD|US\$|د\.\s*أ)")


def inspect(filename, package, require_delivery=False):
    root = ET.parse(filename).getroot()
    owned = [node for node in root.iter("node") if node.get("package") == package]
    parents = {child: parent for parent in owned for child in parent}
    values = {node.get("text", "") for node in owned}
    if values & (SIGNED_IN | EMPTY):
        raise ValueError("Expected filled, signed-out native checkout")
    if require_delivery and not values & DELIVERY:
        raise ValueError("Delivery fee was not visible")
    for node in owned:
        if node.get("text") not in GUEST:
            continue
        action = node
        while action is not None and action.get("clickable") != "true":
            action = parents.get(action)
        if action is None or action.get("enabled") != "true":
            continue
        for descendant in action.iter("node"):
            if descendant.get("package") != package:
                continue
            amount = descendant.get("text", "")
            if CURRENCY.search(amount) and any(c.isdecimal() for c in amount):
                return amount
    raise ValueError("Enabled native guest action did not show a verified USD total")


if __name__ == "__main__":
    package, top, *additional = sys.argv[1:]
    try:
        amount = inspect(top, package)
        if additional and amount != inspect(additional[0], package, require_delivery=True):
            raise ValueError("Visible checkout total changed while only scrolling")
    except (ValueError, ET.ParseError, OSError) as error:
        sys.exit(str(error))
    print("Filled native checkout: verified total stayed visible while scrolling; no submission")
