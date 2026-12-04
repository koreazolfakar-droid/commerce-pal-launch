"""Read public collection membership and check app-owned collection smoke artifacts."""
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGETS = ("samsung", "acefast")
HANDLE = re.compile(r"[a-z0-9][a-z0-9-]*")
UUID = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


def public_get(table, params):
    client = (ROOT / "src/integrations/supabase/publicClient.ts").read_text()
    catalog = (ROOT / "android/app/src/main/java/store/spacecallapp/app/NativeCatalog.java").read_text()
    key = re.search(r'^const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "(sb_publishable_[\w-]+)";$', client, re.M)
    host = re.search(r'\bHOST = "([a-z]+\.supabase\.co)";', catalog)
    if not key or not host:
        raise ValueError("Could not read the app's public catalog configuration")
    # The snapshot requests only public collection titles and active product handles.
    request = urllib.request.Request(
        f"https://{host[1]}/rest/v1/{table}?{urllib.parse.urlencode(params)}",
        headers={"apikey": key[1], "Accept": "application/json"},
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return json.loads(response.read(200_001))
        except urllib.error.HTTPError as error:
            if error.code < 500 or attempt == 2:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 2:
                raise
        time.sleep(attempt + 1)


def snapshot(path):
    rows = public_get("store_collections", {
        "select": "id,handle,title",
        "is_active": "eq.true",
        "handle": f"in.({','.join(TARGETS)})",
    })
    found = {row["handle"]: row for row in rows}
    if set(found) != set(TARGETS):
        raise ValueError("Expected the two current storefront test collections")
    result = []
    for handle in TARGETS:
        row = found[handle]
        if not UUID.fullmatch(row["id"]) or not row["title"] or any(c in row["title"] for c in "\n\r"):
            raise ValueError("Invalid fixture collection")
        products = public_get("store_products", {
            "select": "handle,membership:store_collection_products!inner(collection_id)",
            "status": "eq.active",
            "membership.collection_id": f"eq.{row['id']}",
            "order": "sort_order.asc,created_at.desc,id.asc",
            "limit": 200,
        })
        handles = [p["handle"] for p in products if HANDLE.fullmatch(p["handle"])]
        if not handles or len(products) >= 200:
            raise ValueError("Public test collection is empty or exceeds the verification budget")
        result.append({"title": row["title"], "handles": handles})
    groups = [set(entry["handles"]) for entry in result]
    if len({entry["title"] for entry in result}) != 2 or not (groups[0] - groups[1] and groups[1] - groups[0]):
        raise ValueError("Test collections need distinct titles and exclusive products on both sides")
    Path(path).write_text(json.dumps(result, ensure_ascii=False) + "\n")


def owned(owner, files):
    for source in files:
        for node in ET.parse(source).iter("node"):
            if node.get("package") == owner:
                yield node


def main(action, path, *args):
    if action == "snapshot":
        snapshot(path)
        return 0
    data = json.loads(Path(path).read_text())
    if action == "titles":
        for group in data:
            print(group["title"])
        return 0
    owner, *files = args
    groups = [set(entry["handles"]) for entry in data]
    union = groups[0] | groups[1]
    if action == "checked":
        for group in data:
            matches = [node for node in owned(owner, files)
                       if node.get("text") == group["title"] and node.get("checkable") == "true"]
            if len(matches) != 1 or matches[0].get("checked") != "true":
                raise ValueError(f"Collection checkbox not selected: {group['title']}")
        return 0
    cards = {match[1] for node in owned(owner, files)
             if (match := re.search(r"catalog-product:([a-z0-9][a-z0-9-]*)", node.get("content-desc", "")))}
    if not cards:
        raise ValueError("No app-owned product cards exposed")
    if action == "first-only":
        if cards - groups[0]:
            raise ValueError("Removing the second chip left products outside the remaining collection")
        return 0
    if action == "cleared":
        if not cards - union:
            raise ValueError("Clearing collections did not restore a product outside both groups")
        return 0
    if action != "visible":
        raise ValueError("Unknown collection evidence action")
    if cards - union:
        raise ValueError(f"Products outside the selected collections: {sorted(cards - union)}")
    if cards & (groups[0] - groups[1]) and cards & (groups[1] - groups[0]):
        return 0
    return 3  # More of the filtered product grid must be observed.


if __name__ == "__main__":
    try:
        sys.exit(main(*sys.argv[1:]))
    except (OSError, ValueError, ET.ParseError) as error:
        print(f"Collection smoke: {error}", file=sys.stderr)
        sys.exit(1)
