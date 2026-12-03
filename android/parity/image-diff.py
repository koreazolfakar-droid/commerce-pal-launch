"""Compare browser pixels with the Android content area after cropping system bars."""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageStat


def compare(web_file, native_file, output, top, bottom):
    with Image.open(web_file) as image:
        web = image.convert("RGB")
    with Image.open(native_file) as image:
        if min(top, bottom) < 0 or top + bottom >= image.height:
            raise ValueError("Native system insets leave no comparable content")
        native = image.crop((0, top, image.width, image.height - bottom)).convert("RGB")
    resized_height = round(native.height * web.width / native.width)
    if abs(resized_height - web.height) > 1:
        raise ValueError(f"Viewport mismatch: Android is {resized_height}px tall at a width of {web.width}px")
    native = native.resize(web.size, Image.Resampling.LANCZOS)

    diff = ImageChops.difference(web, native)
    red, green, blue = diff.split()
    max_channel = ImageChops.lighter(ImageChops.lighter(red, green), blue)
    counts = max_channel.histogram()
    within_tolerance = sum(counts[:17]) / (web.width * web.height)
    mean_delta = sum(ImageStat.Stat(diff).mean) / 3
    metrics = {
        "similarity": round(within_tolerance * 100, 4),
        "exactPixelMatch": round(counts[0] * 100 / (web.width * web.height), 4),
        "meanAbsoluteChannelDelta": round(mean_delta, 3),
        "tolerance": 16,
        "threshold": 98,
        "systemInsetsPx": {"top": top, "bottom": bottom},
    }

    native.save(output / "android.png")
    heat = max_channel.point(lambda value: min(value * 3, 255))
    black = Image.new("L", web.size)
    Image.merge("RGB", (heat, black, black)).save(output / "diff.png")
    comparison = Image.new("RGB", (web.width * 3, web.height + 28), "#15191e")
    labels = ("Website", "Android", f"Difference · {metrics['similarity']:.2f}% similar")
    draw = ImageDraw.Draw(comparison)
    with Image.open(output / "diff.png") as diff_view:
        for index, image in enumerate((web, native, diff_view)):
            left = index * web.width
            draw.text((left + 8, 7), labels[index], fill="white")
            comparison.paste(image, (left, 28))
    comparison.save(output / "comparison.png")
    print(json.dumps(metrics))
    return 0 if within_tolerance >= 0.98 else 2


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("website", type=Path)
    parser.add_argument("android", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("top", type=int)
    parser.add_argument("bottom", type=int)
    args = parser.parse_args()
    raise SystemExit(compare(args.website, args.android, args.output, args.top, args.bottom))
