#!/usr/bin/env python3
"""Select a fully visible save action only if two native snapshots agree."""

import re
import sys
import xml.etree.ElementTree as ET

PREFIX = "حفظ في المفضلة: "


def candidates(path, owner):
    result = {}
    for button in ET.parse(path).iter("node"):
        label = button.get("content-desc", "")
        if (button.get("package") != owner or not label.startswith(PREFIX)
                or button.get("class") != "android.widget.ImageButton"
                or button.get("clickable") != "true" or button.get("enabled") != "true"
                or button.get("selected") != "false"):
            continue
        box = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", button.get("bounds", ""))
        if box is None:
            continue
        left, top, right, bottom = map(int, box.groups())
        if right - left >= 114 and bottom - top >= 114:
            result[label] = (left, top, right, bottom)
    return result


if __name__ == "__main__":
    earlier, latest, owner = sys.argv[1:]
    try:
        old, new = candidates(earlier, owner), candidates(latest, owner)
    except (OSError, ET.ParseError):
        sys.exit("No complete native card snapshot")
    stable = [label for label, rect in new.items() if old.get(label) == rect]
    if not stable:
        sys.exit("No fully visible wishlist action stayed in place")
    print(min(stable, key=lambda label: (new[label][1], -new[label][2]))[len(PREFIX):])
