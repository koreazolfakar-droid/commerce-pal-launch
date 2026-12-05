"""Check Home keeps navigation reachable while its search rows scroll offscreen."""
import sys
import xml.etree.ElementTree as ET

path, package, stage, language = sys.argv[1:]
labels = {
    "en": ("Open menu", "Choose delivery location",
           "Search phones, tablets, audio, accessories…", ("Search",), "Dark mode"),
    "ar": ("افتح القائمة", "اختر موقع التوصيل",
           "ابحث عن الهواتف والأجهزة اللوحية والصوتيات والإكسسوارات…", ("بحث", "البحث"), "الوضع الفاتح"),
}
menu, delivery, search, nav, theme = labels[language]
nodes = [n for n in ET.parse(path).iter("node") if n.get("package") == package]
texts = {n.get("text", "") for n in nodes}
descriptions = {n.get("content-desc", "") for n in nodes}
if not any(n in texts for n in nav):
    sys.exit(f"Home bottom search navigation missing: {language} {stage}")
if stage == "top" and (not {delivery, search}.issubset(texts) or not {menu, theme}.issubset(descriptions)):
    sys.exit("Home is missing header, location or search at the top of the feed")
if stage == "shelf" and (delivery in texts or search in texts or menu in descriptions):
    sys.exit("Home header still covers the product shelf")
if stage not in {"top", "shelf"}:
    sys.exit("Unexpected Home chrome check")
