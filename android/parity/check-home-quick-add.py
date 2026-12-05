"""A native Home card must expose an enabled and separate compact add action."""
import re
import sys
import xml.etree.ElementTree as ET

path, package = sys.argv[1:]
root = ET.parse(path).getroot()
owned = [n for n in root.iter("node") if n.get("package") == package]
parents = {child: parent for parent in owned for child in parent}
for node in owned:
    if not re.fullmatch(r"(Add .+ to cart|أضف .+ إلى السلة)", node.get("content-desc", "")):
        continue
    action = node
    while action is not None and action.get("clickable") != "true":
        action = parents.get(action)
    if action is not None and action.get("enabled") == "true":
        if "home-product:" not in action.get("content-desc", "") and "home-brand-product:" not in action.get("content-desc", ""):
            print("Home shelf contains an enabled, product-labelled Add to cart button.")
            sys.exit(0)
sys.exit("No actionable product-labelled Add to cart button in native Home shelf")
