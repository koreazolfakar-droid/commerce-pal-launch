"""A Home quick-add control must be native, actionable, and separate from the product link."""
import sys
import xml.etree.ElementTree as ET

path, package = sys.argv[1:]
root = ET.parse(path).getroot()
owned = [n for n in root.iter("node") if n.get("package") == package]
parents = {child: parent for parent in owned for child in parent}
for node in owned:
    if node.get("text") not in {"Add to cart", "أضف إلى السلة"}:
        continue
    action = node
    while action is not None and action.get("clickable") != "true":
        action = parents.get(action)
    if action is not None and action.get("enabled") == "true":
        label = action.get("content-desc", "")
        if (label.startswith("Add ") and label.endswith(" to cart")) or (
                label.startswith("أضف ") and label.endswith(" إلى السلة")):
            print("Home shelf contains an enabled, product-labelled Add to cart button.")
            sys.exit(0)
sys.exit("No actionable product-labelled Add to cart button in native Home shelf")
