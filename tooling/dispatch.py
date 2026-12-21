"""Earth Dispatch collector core, Python 3.10+ / standard library only."""

from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

UTC = timezone.utc
SCHEMA = 1
ROOT = Path(__file__).resolve().parents[1]
EMPTY_LOCATION = {"precision": "unknown", "label": "地点待确认"}


def utc(value):
    """Normalize explicit ISO timestamps and epoch milliseconds, otherwise None."""
    try:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return datetime.fromtimestamp(value / 1000, UTC)
        if isinstance(value, datetime):
            return value.astimezone(UTC) if value.tzinfo else None
        if isinstance(value, str):
            d = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return d.astimezone(UTC) if d.tzinfo else None
    except (ValueError, TypeError, OverflowError, OSError):
        pass
    return None


def iso(value):
    d = utc(value)
    return d.isoformat(timespec="seconds").replace("+00:00", "Z") if d else None


def compact(value, maximum=240):
    return " ".join(str(value or "").split())[:maximum]


def valid_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def normalize_link(value, strip_tracking=False):
    """Never expose executable URLs or user-info in data written to the public snapshot."""
    if not isinstance(value, str) or len(value) > 2048 or any(ord(c) < 32 for c in value):
        return None
    try:
        parsed = urlsplit(value.strip())
        if not parsed.hostname or parsed.username or parsed.password or parsed.scheme not in {"http", "https"}:
            return None
        if parsed.port and not 0 < parsed.port < 65536:
            return None
        query = parsed.query
        if strip_tracking:
            original = parse_qsl(query, keep_blank_values=True, max_num_fields=150)
            filtered = [(k, v) for k, v in original if not (k.lower().startswith("utm_") or k.lower() in {"fbclid", "gclid"})]
            if original != filtered:
                query = urlencode(filtered)
        return urlunsplit((parsed.scheme, parsed.netloc.lower(), parsed.path, query, ""))
    except (ValueError, TypeError):
        return None


def stable_id(kind, *parts):
    key = "\x1f".join(str(p) for p in parts)
    return f"{kind}-{sha256(key.encode('utf-8')).hexdigest()[:20]}"


def point(lon, lat, label, country=None):
    if not valid_number(lon) or not valid_number(lat) or not -180 <= lon <= 180 or not -90 <= lat <= 90:
        raise ValueError("invalid WGS84 coordinates")
    loc = {"precision": "point", "label": compact(label, 140) or "地理坐标", "lat": round(lat, 5), "lon": round(lon, 5)}
    if country:
        loc["country"] = country
    return loc


def report(source, url, title, published_at=None):
    return {"source_id": source["id"], "source": source["label"],
            "url": url, "title": compact(title), "published_at": published_at}


def event(event_id, category, title, place, reports, *, summary="", occurred=None, published=None, updated=None, magnitude=None):
    value = {"id": event_id, "title": compact(title), "summary": compact(summary, 400),
             "category": category, "location": place, "reports": reports, "occurred_at": occurred,
             "published_at": published, "updated_at": updated, "first_seen_at": None}
    if valid_number(magnitude):
        value["magnitude"] = magnitude
    return value


def adapt_usgs(raw, source):
    items = json.loads(raw)
    if not isinstance(items, dict) or items.get("type") != "FeatureCollection" or not isinstance(items.get("features"), list):
        raise ValueError("expected GeoJSON FeatureCollection")
    events = []
    bad = 0
    for feature in items["features"]:
        try:
            p = feature["properties"]
            geom = feature["geometry"]
            if geom["type"] != "Point" or p.get("type") not in {"earthquake", None}:
                continue
            key = feature["id"]
            when = iso(p["time"])
            if not when or not isinstance(key, str) or not key or len(key) > 120:
                raise ValueError("invalid event identification")
            lon, lat, *etc = geom["coordinates"]
            mag = p.get("mag")
            title = compact(p.get("place") or p.get("title") or "USGS earthquake")
            record = normalize_link(p.get("url"), True)
            if not record:
                raise ValueError("missing source URL")
            summary = "USGS 地震目录记录。震级和参数可能随复核更新。"
            events.append(event(f"usgs-{key}", "quake", title, point(lon, lat, title),
                                [report(source, record, p.get("title") or title)],
                                summary=summary, occurred=when, updated=iso(p.get("updated")), magnitude=mag))
        except (AttributeError, KeyError, TypeError, ValueError):
            bad += 1
    if bad and not events:
        raise ValueError("all candidate features rejected")
    return events, bad, iso(items.get("metadata", {}).get("generated"))


def main(argv=None):
    print("Earth Dispatch collector schema", SCHEMA)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
