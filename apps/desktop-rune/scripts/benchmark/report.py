"""Summarize both clients from one directory of matched run.py outputs."""

import argparse
import json
import math
from itertools import pairwise
from pathlib import Path
from statistics import median


def timings(values):
    samples = sorted(values)
    return {
        "n": len(samples),
        "median": round(median(samples), 2),
        "p95": round(samples[math.ceil(0.95 * len(samples)) - 1], 2),
        "max": round(samples[-1], 2),
    }


def usage(samples):
    return {
        role: {
            key: round(median(row[role][key] for row in samples), 2)
            for key in ("cpu", "rss", "pss", "count")
        }
        for role in samples[0]
    }


def summarize(root, app, launches, launch_only):
    sizes = {}

    def rows(name, key):
        values = []
        for path in sorted(root.glob(f"{name}-{app}*.jsonl")):
            data = json.loads(path.read_text())
            if data["app"] != app:
                raise ValueError(f"Wrong application in {path.name}")
            sizes[path.name.replace(app, "client")] = len(data[key])
            values.extend(data[key])
        if not values:
            raise ValueError(f"No {name} measurements for {app}")
        return values

    own = [row for row in launches if row["app"] == app]
    (digest,) = [row["sha256"] for row in own if "sha256" in row]
    result = {"sha256": digest}
    for warm, label in ((False, "cold"), (True, "warm")):
        group = [r for r in own if r.get("warm") is warm]
        sizes[label] = len(group)
        if not group or sorted(r["pair"] for r in group) != list(range(len(group))):
            raise ValueError("Missing or duplicated launch pairs")
        for row in group:
            cache = row["cache"]
            if cache["resident"] != (cache["pages"] if warm else 0):
                raise ValueError("Incorrect cache condition")
        result[label] = {
            key: timings(r[key] for r in group) for key in ("visible", "usable")
        }
    (idle,) = [row["idle"] for row in own if "idle" in row]
    sizes["idle"] = len(idle)
    result["idle"] = usage(idle)
    if launch_only:
        return result, sizes
    result["stream"] = timings(rows("stream", "input"))
    scroll = rows("scroll", "scroll")
    for key in ("events", "frames"):
        result[key] = timings(b - a for r in scroll for a, b in pairwise(r[key]))
    result["first_frame"] = timings(r["frames"][0] - r["events"][0] for r in scroll)
    sizes["wheel_steps"] = sum(len(r["events"]) for r in scroll)
    for size in ("small", "large"):
        switches = rows("tabs-" + size, "tabs")
        result[size] = timings(t for row in switches for t in row.values())
    changes = rows("viewer", "selection")
    for key in ("source", "viewer"):
        result[key] = timings(change[key] for change in changes)
    for condition in ("usage", "active"):
        result[condition] = usage(rows("viewer-" + condition, "samples"))
    return result, sizes


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument(
        "--launch-only", action="store_true", help="Compare launch and idle samples"
    )
    args = parser.parse_args()
    root = args.directory
    launches = [json.loads(r) for r in (root / "launch.jsonl").read_text().splitlines()]
    rune, first = summarize(root, "rune", launches, args.launch_only)
    tauri, second = summarize(root, "tauri", launches, args.launch_only)
    if first != second or first["warm"] != first["cold"]:
        raise ValueError("Expected a matched workload for each client")
    print(json.dumps({"rune": rune, "tauri": tauri}, indent=2))
