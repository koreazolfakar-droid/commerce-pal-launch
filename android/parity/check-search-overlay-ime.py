"""Verify product search remains actionable with the Android keyboard visible."""

import re
import sys
import xml.etree.ElementTree as ET

BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
IME = re.compile(r"type=ime frame=\[\d+,(\d+)\]\[\d+,\d+\][^\n]*?\bvisible=true\b")


def check(tree, insets, package):
    keyboard_tops = {int(top) for top in IME.findall(insets)}
    if len(keyboard_tops) != 1 or not next(iter(keyboard_tops)):
        raise ValueError("No single visible IME boundary in the captured state.")
    keyboard_top = next(iter(keyboard_tops))
    nodes = [node for node in tree.iter("node") if node.get("package") == package]

    def visible_bounds(attribute, labels):
        points = {
            tuple(map(int, m.groups()))
            for n in nodes
            if n.get(attribute) in labels
            and n.get("enabled") == "true"
            and (m := BOUNDS.fullmatch(n.get("bounds", ""))) is not None
        }
        if len(points) != 1:
            raise ValueError(f"Expected one visible Android control for {labels}.")
        left, top, right, bottom = points.pop()
        if not left < right or not top < bottom <= keyboard_top:
            raise ValueError(f"Control overlaps the IME or has no visible bounds: {labels}.")
        return top, bottom

    field = visible_bounds("content-desc", {"Search products", "البحث عن المنتجات"})
    product = visible_bounds("content-desc", {"search-suggestion:honor-watch-4"})
    footer = visible_bounds("text", {"View all results", "عرض كل النتائج"})
    if not field[1] <= product[0] < product[1] <= footer[0]:
        raise ValueError("Expected field, product result, and fixed footer in order.")


if __name__ == "__main__":
    _, xml, insets, package = sys.argv
    try:
        with open(insets, encoding="utf-8") as f:
            check(ET.parse(xml).getroot(), f.read(), package)
    except (OSError, ET.ParseError, ValueError) as error:
        raise SystemExit(str(error))
