"""Check actual recommendation controls do not target the floating support launcher."""
import re
import sys
import xml.etree.ElementTree as ET

path, owner, expected_columns = sys.argv[1:]
root = ET.parse(path).getroot()
nodes = list(root.iter("node"))
parents = {child: node for node in nodes for child in node}


def bounds(labels, selected=None):
    for node in nodes:
        if node.get("package") != owner or not labels.intersection([node.get("text"), node.get("content-desc")]):
            continue
        action = node
        while action is not None and action.get("package") == owner:
            is_checked = action.get("checkable") == "true" and action.get("checked") == "true"
            is_tappable = action.get("clickable") == "true"
            if action.get("enabled") != "false" and (
                (selected is True and is_checked) or
                (selected is False and is_tappable and not is_checked) or
                (selected is None and is_tappable)
            ):
                rect = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", action.get("bounds", ""))
                if rect:
                    x1, y1, x2, y2 = map(int, rect.groups())
                    if x1 < x2 and y1 < y2:
                        return x1, y1, x2, y2
            action = parents.get(action)
    raise SystemExit(f"Recommendation control is not available: {sorted(labels)}")


chat = bounds({"Customer support chat", "محادثة دعم العملاء"})
if expected_columns not in {"2", "3"}:
    raise SystemExit("Expected column count must be 2 or 3")
for labels, selected in [
    ({"View all", "عرض الكل"}, None),
    ({"3-column view", "Three columns", "عرض 3 أعمدة", "ثلاثة أعمدة"}, expected_columns == "3"),
    ({"2-column view", "Two columns", "عرض عمودين", "عمودان"}, expected_columns == "2"),
]:
    x1, y1, x2, y2 = bounds(labels, selected)
    if min(x2, chat[2]) > max(x1, chat[0]) and min(y2, chat[3]) > max(y1, chat[1]):
        raise SystemExit("The floating support button overlaps a recommendation control")
