"""Check the Android cart's real text measurement, not just the accessibility label."""
import re
import sys
import xml.etree.ElementTree as ET


def check(path, package, title, minimum_lines):
    rows = [node for node in ET.parse(path).iter("node")
            if node.get("package") == package and node.get("text") == title]
    if len(rows) != 1:
        return False
    row = rows[0]
    state = re.fullmatch(r"cart-title-fits-(\d+)", row.get("resource-id", "").rsplit("/", 1)[-1])
    return row.get("clickable") == "true" and state is not None and int(state[1]) >= minimum_lines


if __name__ == "__main__":
    path, package, title, minimum = sys.argv[1:]
    if not check(path, package, title, int(minimum)):
        sys.exit("The cart did not expose one complete, clickable, correctly wrapped product title.")
