"""Verify visible native tab labels align at enlarged font, with mirrored RTL order."""
import re
import sys
import xml.etree.ElementTree as ET

BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")


def rect(node):
    match = BOUNDS.fullmatch(node.get("bounds", ""))
    if not match:
        raise ValueError("Missing native tab bounds")
    return tuple(map(int, match.groups()))


def inspect(filename, package, rtl=False):
    root = ET.parse(filename).getroot()
    account = "حسابي" if rtl else "Account"
    for row in root.iter("node"):
        if row.get("package") != package:
            continue
        items = []
        for tab in row:
            if tab.get("clickable") != "true" or tab.get("enabled") != "true":
                continue
            labels = [n for n in tab if n.get("text") and not n.get("text").rstrip("+").isdecimal()]
            if len(labels) == 1:
                items.append((rect(tab), rect(labels[0]), labels[0].get("text")))
        if len(items) != 5 or items[-1][2] not in {account, "My account"}:
            continue
        edges = [tab[0] for tab, _, _ in items]
        if edges != sorted(set(edges), reverse=rtl):
            raise ValueError("Native tab order does not match the layout direction")
        top = [label[1] for _, label, _ in items]
        height = [label[3] - label[1] for _, label, _ in items]
        if max(top) - min(top) > 1 or max(height) - min(height) > 1:
            raise ValueError(f"Tab labels do not occupy the same aligned single line: {items}")
        if items[-1][2] != account:
            raise ValueError("Expected the compact account label")
        for (left, upper, right, lower), (l, t, r, b), _ in items:
            if not (left <= l < r <= right and upper <= t < b <= lower):
                raise ValueError("A tab label overlaps the next control or leaves its touch target")
        return
    raise ValueError("Could not find all five native navigation controls")


if __name__ == "__main__":
    try:
        package, filename, direction = sys.argv[1:]
        inspect(filename, package, rtl=direction == "rtl")
    except (ValueError, ET.ParseError, OSError) as error:
        sys.exit(str(error))
    print(f"Five visible native tabs aligned ({direction})")
