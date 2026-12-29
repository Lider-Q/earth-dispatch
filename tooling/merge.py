"""Collapse exact article URLs and reviewed groups; never infer unrelated reports agree."""

from .dispatch import compact, iso, normalize_link, point, stable_id


def apply_review(record, reviews):
    ref = record["reports"][0]["url"]
    patch = reviews.get(ref, {})
    if not patch or record["category"] == "quake" or record["id"].startswith("eonet:"):
        return record
    result = {**record}
    if patch.get("title"):
        result["title"] = compact(patch["title"])
    if patch.get("summary"):
        result["summary"] = compact(patch["summary"], 400)
    if patch.get("occurred_at"):
        explicit = iso(patch["occurred_at"])
        if not explicit:
            raise ValueError(f"invalid review occurrence time for {ref}")
        result["occurred_at"] = explicit
    if patch.get("category") in {"news", "science", "travel", "climate", "civic"}:
        result["category"] = patch["category"]
    loc = patch.get("location")
    if loc:
        kind = loc.get("precision")
        country = loc.get("country", "")
        if not isinstance(country, str):
            raise ValueError(f"invalid review country for {ref}")
        country = country.strip()
        if country and not (len(country) == 2 and country.isascii() and country.isalpha()):
            raise ValueError(f"invalid review country for {ref}")
        country = country.upper()
        if kind == "point":
            result["location"] = {**point(loc.get("lon"), loc.get("lat"), loc.get("label"), country or None),
                                  "method": "reviewed"}
        elif kind == "country" and country:
            result["location"] = {"precision": kind, "country": country, "label": compact(loc.get("label")) or country,
                                  "method": "reviewed"}
        else:
            raise ValueError(f"invalid review location for {ref}")
    if "group" in patch:
        group = patch["group"]
        if not isinstance(group, str) or not group.strip():
            raise ValueError(f"invalid review group for {ref}")
        result["id"] = stable_id("reviewed", " ".join(group.split()))
    return result


def collapse(items):
    """Identity is authoritative source event ID, exact article URL or human reviewed group."""
    unified = {}
    reviewed_countries = {}
    for item in sorted(items, key=lambda row: (row.get("updated_at") or row.get("observed_at") or "", row["id"])):
        # A more precise point can replace a country label without resolving
        # a conflict between explicit country codes from different reports.
        country = item["location"].get("country")
        country_conflict = False
        if country and item["id"].startswith("reviewed-"):
            country_conflict = reviewed_countries.setdefault(item["id"], country) != country
        old = unified.get(item["id"])
        if old is None:
            unified[item["id"]] = item
            continue
        # New source record replaces the display fields; retain distinct attributions.
        # A later unlocated report never removes an earlier reviewed location.
        top = {**old, **item}
        for field in ("occurred_at", "published_at", "first_seen_at"):
            values = [row[field] for row in (old, item) if row.get(field)]
            top[field] = min(values) if values else None
        previous = old["location"]
        newer = item["location"]
        if top["id"].startswith("eonet:"):
            # A new observation can intentionally replace a point with a non-point range.
            top["closed_at"] = item.get("closed_at") or old.get("closed_at")
        elif country_conflict:
            top["location"] = {"precision": "unknown", "label": "国家有冲突，待复核", "method": "conflict"}
        elif previous["precision"] == "point" and newer["precision"] == "point":
            if any(previous[k] != newer[k] for k in ("lon", "lat")) and top["id"].startswith("reviewed-"):
                top["location"] = {"precision": "unknown", "label": "位置有冲突，待复核", "method": "conflict"}
        elif previous.get("method") == "conflict":
            top["location"] = previous
        elif previous["precision"] == "point" or (previous["precision"] == "country" and newer["precision"] == "unknown"):
            top["location"] = previous
        elif previous["precision"] == newer["precision"] == "country" and previous.get("country") != newer.get("country"):
            top["location"] = {"precision": "unknown", "label": "国家有冲突，待复核", "method": "conflict"}
        unique_reports = dict.fromkeys(
            (r["source_id"], normalize_link(r["url"], True)) for r in old["reports"] + item["reports"])
        by_report = {(r["source_id"], normalize_link(r["url"], True)): r for r in old["reports"] + item["reports"]}
        top["reports"] = [by_report[key] for key in unique_reports]
        unified[item["id"]] = top
    return list(unified.values())
