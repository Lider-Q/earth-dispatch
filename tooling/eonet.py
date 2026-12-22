"""NASA EONET v3 event metadata. A geometry is an observation, not an onset."""
from __future__ import annotations

import json
import re
from .dispatch import compact, event, iso, normalize_link, point, report

EONET_ID = re.compile(r"EONET_[0-9]+", re.I)
CATEGORIES = {"wildfires": "火情", "severeStorms": "风暴", "volcanoes": "火山活动"}
SHAPES = {"Polygon", "MultiPolygon", "LineString", "MultiLineString", "MultiPoint"}


def adapt_eonet(raw, source):
    root = json.loads(raw)
    if not isinstance(root, dict) or not isinstance(root.get("events"), list):
        raise ValueError("expected EONET v3 events")
    out, bad = [], 0
    for row in root["events"]:
        try:
            out.append(adapt_event(row, source))
        except (AttributeError, KeyError, TypeError, ValueError):
            bad += 1
    if bad and not out:
        raise ValueError("all EONET events rejected")
    # EONET's event response has no dataset generation time.
    return out, bad, None


def adapt_event(row, source):
    key = row["id"]
    if not isinstance(key, str) or not EONET_ID.fullmatch(key) or len(key) > 32:
        raise ValueError("invalid EONET identity")
    key = key.upper()
    if not isinstance(row["title"], str) or not (title := compact(row["title"])):
        raise ValueError("empty EONET title")
    dates = []
    geometry = row.get("geometry")
    if isinstance(geometry, list):
        for g in geometry:
            if not isinstance(g, dict) or not (day := iso(g.get("date"))):
                continue
            dates.append((day, g))
    observed = max((d for d, _ in dates), default=None)
    latest = [g for d,g in dates if d == observed]
    loc = {"precision": "unknown", "label": "来源未提供可定位观测", "method": "eonet"}
    if any(g.get("type") in SHAPES for g in latest):
        loc.update(precision="area", label="范围或轨迹 · 不标点")
    elif latest and all(g.get("type") == "Point" for g in latest):
        try:
            points = [point(*g["coordinates"][:2], "来源观测位置（约）") for g in latest]
            if all(p == points[0] for p in points):
                loc = {**points[0], "method": "eonet"}
            else:
                loc.update(precision="area", label="多处观测 · 不标单点")
        except (KeyError, ValueError, TypeError):
            pass
    categories = row.get("categories")
    types = [CATEGORIES[c["id"]] for c in categories if isinstance(c, dict) and isinstance(c.get("id"), str)
             and c["id"] in CATEGORIES] if isinstance(categories, list) else []
    # Do not infer an uncontrolled wildfire if the upstream describes a planned burn.
    type_name = "计划烧除" if title.startswith("Prescribed Fire ") else " / ".join(dict.fromkeys(types)) or "自然事件"
    link = "https://eonet.gsfc.nasa.gov/api/v3/events/" + key
    reports = [report(source, link, "NASA EONET · " + title)]
    raw_sources = row.get("sources")
    if isinstance(raw_sources, list):
        recorded = {link}
        for s in raw_sources[:12]:
            if not isinstance(s, dict) or not (url := normalize_link(s.get("url"), True)) or url in recorded:
                continue
            recorded.add(url)
            label = compact(s.get("id"), 80) or "原资料"
            reports.append(report({**source,"label":label}, url, label + " · 上游记录"))
    closed = iso(row.get("closed"))
    result = event(f"eonet:{key}", "nature", title, loc, reports,
                   summary=f"{type_name}。NASA EONET 数据为观测记录，位置和时间可能为近似值；不作为预警。")
    result.update(observed_at=observed, closed_at=closed, observation_type=type_name)
    return result
