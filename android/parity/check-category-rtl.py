#!/usr/bin/env python3
"""Validate Arabic/dark native category controls on the A56-size CI emulator."""

import re
import sys
import xml.etree.ElementTree as ET


def check(root, package):
    nodes = list(root.iter("node"))
    parents = {child: parent for parent in nodes for child in parent}

    def owned(node):
        return node.get("package") == package and node.get("enabled") == "true"

    def bounds(node):
        match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if not match:
            raise ValueError("Missing native bounds")
        l, t, r, b = map(int, match.groups())
        if l >= r or t >= b:
            raise ValueError("Empty native bounds")
        return l, t, r, b

    def action(node, rail):
        cursor = node
        while cursor is not None and cursor is not rail and owned(cursor):
            if cursor.get("clickable") == "true":
                return cursor
            cursor = parents.get(cursor)
        raise ValueError("Missing enabled app-owned rail action")

    def selected(node):
        return node.get("selected") == "true" or (
            node.get("checkable") == "true" and node.get("checked") == "true"
        )

    if not any(owned(n) and n.get("content-desc") == "الوضع الفاتح" for n in nodes):
        raise ValueError("Arabic dark theme not active (no Light mode action)")
    rail = next((n for n in nodes if owned(n) and n.get("content-desc") == "تصنيفات المنتجات"), None)
    if rail is None:
        raise ValueError("Arabic category rail not present")
    all_label = next((n for n in rail.iter("node")
                      if owned(n) and n.get("content-desc") == "عرض كل المنتجات"), None)
    if all_label is None:
        raise ValueError("Arabic All control not present")
    all_button = action(all_label, rail)
    rail_left, rail_top, rail_right, rail_bottom = bounds(rail)
    left, top, right, bottom = bounds(all_label)
    if not (rail_left <= left < right <= rail_right and rail_top <= top < bottom <= rail_bottom):
        raise ValueError("All control is outside the rail")
    if not (5 <= rail_right - right <= 20 and left > (rail_left + rail_right) / 2):
        raise ValueError("All is not at the logical right edge")
    _, target_top, _, target_bottom = bounds(all_button)
    if target_bottom - target_top < 114:  # 44 dp at 420 dpi, allowing raw pixel rounding.
        raise ValueError("All touch target is below 44 dp")
    if not selected(all_button):
        raise ValueError("All is not selected")


if __name__ == "__main__":
    try:
        check(ET.parse(sys.argv[1]).getroot(), sys.argv[2])
    except (ET.ParseError, OSError, ValueError) as exc:
        sys.exit(f"Arabic/dark category QA: {exc}")
