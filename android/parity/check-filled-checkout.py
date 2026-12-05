"""Assert the signed-out checkout total stays visible, without triggering sign-in or writes."""
import re
import sys
import xml.etree.ElementTree as ET

GUEST = {"Sign in to confirm order", "سجّل الدخول لتأكيد الطلب"}
SIGNED_IN = {"Confirm order", "تأكيد الطلب"}
EMPTY = {"There is nothing to check out", "لا توجد منتجات لإتمام الطلب"}
TOTAL = {"Total to pay", "المبلغ المطلوب"}
DELIVERY = {"Delivery fee", "رسوم التوصيل"}
CURRENCY = re.compile(r"(?:\$|USD|US\$|د\.\s*أ)")


def scroll_coordinates(filename, package):
    root = ET.parse(filename).getroot()
    containers = []
    for node in root.iter("node"):
        if node.get("package") != package or node.get("scrollable") != "true":
            continue
        match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if not match:
            continue
        left, top, right, bottom = map(int, match.groups())
        if right - left >= 80 and bottom - top >= 120:
            containers.append((left, top, right, bottom))
    if len(containers) != 1:
        raise ValueError("Expected one visible native checkout scroll container")
    left, top, right, bottom = containers[0]
    x = (left + right) // 2
    height = bottom - top
    return x, top + height * 4 // 5, x, top + height // 5


def bounds(node):
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if not match:
        raise ValueError("Checkout element has no screen bounds")
    return tuple(map(int, match.groups()))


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
        _, top, _, _ = bounds(action)
        labels = [label for label in owned if label.get("text") in TOTAL]
        if len(labels) != 1:
            raise ValueError("Expected one labelled total above the native action")
        left, y, right, bottom = bounds(labels[0])
        if bottom > top:
            raise ValueError("Checkout total label is not above the action")
        amounts = []
        for candidate in owned:
            amount = candidate.get("text") or ""
            if not CURRENCY.search(amount) or not any(c.isdecimal() for c in amount):
                continue
            l, t, r, b = bounds(candidate)
            if t < bottom and b > y and b <= top and (r <= left or l >= right):
                amounts.append(amount)
        if len(amounts) == 1:
            return amounts[0]
    raise ValueError("Enabled guest checkout did not show a labelled, separate total")


if __name__ == "__main__":
    try:
        if sys.argv[1] == "--scroll":
            _, package, snapshot = sys.argv[1:]
            print(*scroll_coordinates(snapshot, package))
            sys.exit(0)
        package, top, *additional = sys.argv[1:]
        amount = inspect(top, package)
        if additional and amount != inspect(additional[0], package, require_delivery=True):
            raise ValueError("Visible checkout total changed while only scrolling")
    except (ValueError, ET.ParseError, OSError) as error:
        sys.exit(str(error))
    print("Filled native checkout: verified total stayed visible while scrolling; no submission")
