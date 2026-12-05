"""Summarize initial drawing and checkout frames from one fixed emulator run."""
import csv
import json
import math
from pathlib import Path
import re
import statistics
import sys


def launch_total_ms(path, package):
    content = path.read_text(encoding="utf-8")
    expected = rf"^Activity: {re.escape(package)}/(?:[\w.]+\.)?\.?ComposeStoreHomeActivity\s*$"
    if (not re.search(expected, content, re.M) or
            not re.search(r"^Status: ok\s*$", content, re.M) or
            not re.search(r"^LaunchState: COLD\s*$", content, re.M)):
        raise ValueError("Expected a cold launch of native Home")
    time = re.search(r"^TotalTime: ([0-9]+)\s*$", content, re.M)
    if time is None or int(time[1]) <= 0:
        raise ValueError("Cold launch did not provide a positive initial-display time")
    return int(time[1])


def checkout_frame_ms(path):
    frames = {}
    header = None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() == "---PROFILEDATA---":
            header = None
            continue
        if line.startswith("Flags,"):
            header = next(csv.reader([line]))
            continue
        if header is None or not line or not line[0].isdigit():
            continue
        row = dict(zip(header, next(csv.reader([line]))))
        if row.get("Flags") != "0":
            continue
        try:
            start = int(row["IntendedVsync"])
            end = int(row["FrameCompleted"])
        except (KeyError, ValueError):
            continue
        if not 0 < start < end < 2**63 - 1:
            continue
        frame_id = (start, end)
        frames[frame_id] = (end - start) / 1_000_000
    return sorted(frames.values())


def summary(package, folder):
    startup = [launch_total_ms(folder / f"cold-home-{i}.txt", package) for i in range(1, 4)]
    frames = checkout_frame_ms(folder / "checkout-framestats.txt")
    sufficient = len(frames) >= 10
    return {
        "device_scope": "API 35 CI emulator, debug APK, 1080x2340 at 420 dpi",
        "native_home_initial_display_ms": {
            "samples": startup,
            "median": statistics.median(startup),
            "not_full_catalog_readiness": True,
        },
        "filled_guest_checkout_frames": {
            "samples": len(frames),
            "median_ms": round(statistics.median(frames), 2) if sufficient else None,
            "p95_ms": round(frames[math.ceil(0.95 * len(frames)) - 1], 2) if sufficient else None,
            "state": "measured" if sufficient else "insufficient_frames",
            "span": "after gfxinfo reset at checkout top through delivery-fee scroll and UI evidence",
        },
    }


if __name__ == "__main__":
    try:
        print(json.dumps(summary(sys.argv[1], Path(sys.argv[2])), ensure_ascii=False, indent=2))
    except (OSError, ValueError) as error:
        sys.exit(str(error))
