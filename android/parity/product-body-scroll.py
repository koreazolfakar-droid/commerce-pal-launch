"""Find a vertical gesture in the product body, not its fixed bars or nested gallery."""
import re
import sys
import xml.etree.ElementTree as ET


def gesture(root, package, direction="down"):
    def outer_scrollables(node):
        if node.get("package") == package and node.get("scrollable") == "true":
            yield node
        else:
            for child in node:
                yield from outer_scrollables(child)

    containers = list(outer_scrollables(root))
    if len(containers) != 1:
        raise ValueError("Expected one outer native product scroll container")
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", containers[0].get("bounds", ""))
    if not match:
        raise ValueError("Missing native product body bounds")
    left, top, right, bottom = map(int, match.groups())
    width, height = right - left, bottom - top
    if width < 120 or height < 200:
        raise ValueError("Native product body too small for a safe swipe")

    # Use the leading physical margin: the gallery and cards are inset on
    # both sides, and the support button floats on the opposite side in LTR.
    # A vertical drag can go through the surrounding scroll container.
    x = left + min(24, width // 12)
    start = top + height * 5 // 6
    end = top + height // 5
    if direction == "short":
        end = start - height // 4
    elif direction == "up":
        start, end = end, start
    elif direction != "down":
        raise ValueError("Unexpected product scroll direction")
    return x, start, x, end


if __name__ == "__main__":
    try:
        _, owner, snapshot, *directions = sys.argv
        print(*gesture(ET.parse(snapshot).getroot(), owner, *directions))
    except (ET.ParseError, OSError, ValueError) as error:
        sys.exit(str(error))
