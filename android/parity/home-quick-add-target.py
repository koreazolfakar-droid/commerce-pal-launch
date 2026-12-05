"""Find the enabled quick-add button belonging to a specific rendered Home card."""
import re
import sys
import xml.etree.ElementTree as ET


def target(root, owner, handle):
    markers = [n for n in root.iter("node")
               if n.get("package") == owner and (
                   n.get("content-desc") == f"home-product:{handle}" or
                   re.fullmatch(r"home-brand-product:[a-z0-9-]+:" + re.escape(handle),
                                n.get("content-desc", "")))]
    parents = {child: node for node in root.iter() for child in node}
    for marker in markers:
        link = parents.get(marker)
        if link is None or link.get("clickable") != "true":
            continue
        card = parents.get(link)
        if card is None or card.get("package") != owner:
            continue
        for button in card:
            if (button is link or button.get("package") != owner or
                    button.get("clickable") != "true" or button.get("enabled") != "true"):
                continue
            children = [n for n in button.iter("node") if n.get("package") == owner]
            if not any(n.get("text") == "Add to cart" for n in children):
                continue
            for n in children:
                match = re.fullmatch(r"Add (.+) to cart", n.get("content-desc", ""))
                bounds = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", button.get("bounds", ""))
                if match and bounds:
                    l, t, r, b = map(int, bounds.groups())
                    if r - l >= 100 and b - t >= 100:
                        return (l + r) // 2, (t + b) // 2, match[1]
    raise ValueError(f"Expected visible QA product with enabled Home quick-add: {handle}")


if __name__ == "__main__":
    try:
        path, owner, handle = sys.argv[1:]
        x, y, title = target(ET.parse(path).getroot(), owner, handle)
        print(x, y, title, sep="\t")
    except (ValueError, ET.ParseError, OSError) as exc:
        sys.exit(str(exc))
