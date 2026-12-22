"""Rebuild the offline real-source view from the audited, stored responses."""
from __future__ import annotations

import argparse
from pathlib import Path
from .collect import atomic_json
from .dispatch import ROOT, iso
from .eonet import adapt_eonet
from .usgs_sample import build_capture
import json

FIX = ROOT / "tests/fixtures"


def build_sample():
    payload = build_capture(FIX / "usgs-significant-capture.json", "2026-12-21T18:02:30Z")
    provenance = json.loads((FIX / "eonet-capture-provenance.json").read_text(encoding="utf-8"))
    captured = iso(provenance["captured_at"])
    if not captured:
        raise ValueError("EONET capture timestamp must include timezone")
    source = {"id": "eonet-recorded", "label": "NASA EONET · 自然事件"}
    events, skipped, upstream = adapt_eonet((FIX / "eonet-capture.json").read_bytes(), source)
    for row in events:
        row["first_seen_at"] = captured
    source.update(url=provenance["url"], status="ok", retained=len(events), discarded=skipped,
                  last_checked_at=captured, last_success_at=captured, upstream_at=upstream, stale_after_minutes=90)
    payload["generated_at"] = max(captured, payload["generated_at"])
    payload["capture_note"] = "Stored USGS and NASA EONET public source captures. Not a live poll."
    payload["sources"].append(source)
    payload["events"].extend(events)
    return payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default=ROOT / "site/data/sample.json", type=Path)
    args = parser.parse_args()
    result = build_sample()
    atomic_json(args.output, result)
    print("Built saved-source snapshot:", len(result["events"]), "events;", result["generated_at"])


if __name__ == "__main__":
    main()
