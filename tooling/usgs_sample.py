"""Build a site demo snapshot from an explicitly provided, previously captured USGS feed."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path

from .collect import atomic_json
from .dispatch import ROOT, SCHEMA, adapt_usgs, iso, utc

URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson"


def build_capture(path: Path, captured: str):
    captured = iso(captured)
    if not captured:
        raise ValueError("capture timestamp must be explicit and timezone-aware")
    source = {"id": "usgs-recorded", "label": "USGS · Significant Earthquakes"}
    events, skipped, upstream = adapt_usgs(path.read_bytes(), source)
    for event in events:
        event["first_seen_at"] = captured
    source.update(url=URL, status="ok", retained=len(events), discarded=skipped, last_checked_at=captured,
                  last_success_at=captured, upstream_at=upstream, stale_after_minutes=75)
    return {"schema_version": SCHEMA, "mode": "sample", "generated_at": captured,
            "capture_note": "Previously captured official source response, not a live poll.",
            "sources": [source], "events": events}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--captured", required=True, help="ISO 8601 with timezone")
    parser.add_argument("--output", default=ROOT / "site/data/sample.json", type=Path)
    args = parser.parse_args()
    result = build_capture(args.input, args.captured)
    atomic_json(args.output, result)
    print("Built saved source snapshot:", len(result["events"]), "events;", result["generated_at"])


if __name__ == "__main__":
    main()
