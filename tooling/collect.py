"""Fetch explicitly configured public feeds and write static, bounded snapshots."""

from __future__ import annotations
import argparse
from datetime import datetime, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .dispatch import ROOT, SCHEMA, UTC, adapt_usgs, iso, normalize_link, utc
from .rss import adapt_rss, clean_cached_article
from .eonet import adapt_eonet
from .merge import apply_review, collapse

MAX_BYTES = 4 * 1024 * 1024
MAX_SOURCE_ROWS = 2500
MAX_PUBLIC_ROWS = 3000
SOURCE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")
ADAPTERS = {"usgs": adapt_usgs, "rss": adapt_rss, "eonet": adapt_eonet}


class NoRedirect(HTTPRedirectHandler):
    """Configure the feed's final HTTPS endpoint instead of redirecting to arbitrary hosts."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(source, old=None):
    data = {"User-Agent": "Earth-Dispatch/1.0 (public feed monitor)", "Accept": "application/geo+json, application/json, application/xml, text/xml"}
    if (old or {}).get("etag"):
        data["If-None-Match"] = old["etag"]
    if (old or {}).get("last_modified"):
        data["If-Modified-Since"] = old["last_modified"]
    req = Request(source["url"], headers=data)
    try:
        with build_opener(NoRedirect()).open(req, timeout=source.get("timeout_seconds", 10)) as response:
            body = response.read(MAX_BYTES + 1)
            if len(body) > MAX_BYTES:
                raise ValueError("feed exceeds 4 MiB")
            return body, response.headers.get("ETag"), response.headers.get("Last-Modified")
    except HTTPError as error:
        if error.code == 304:
            return None, (old or {}).get("etag"), (old or {}).get("last_modified")
        raise


def check_config(config):
    if not isinstance(config, dict) or not isinstance(config.get("sources"), list):
        raise ValueError("config.sources must be an array")
    enabled = []
    ids = set()
    for index, entry in enumerate(config["sources"]):
        if not isinstance(entry, dict):
            raise ValueError(f"sources[{index}] must be an object")
        if not isinstance(entry.get("enabled", True), bool):
            raise ValueError(f"sources[{index}].enabled must be a JSON boolean")
        if not entry.get("enabled", True):
            continue
        sid = entry.get("id")
        label = entry.get("label")
        if not isinstance(sid, str) or not SOURCE_ID.fullmatch(sid) or sid in ids:
            raise ValueError(f"sources[{index}].id must be a safe, unique string")
        if not isinstance(label, str) or not label.strip():
            raise ValueError(f"sources[{index}].label must be a nonempty string")
        ids.add(sid)
        if not isinstance(entry.get("kind"), str) or entry["kind"] not in ADAPTERS:
            raise ValueError(f"unknown adapter on {sid}")
        url = normalize_link(entry.get("url"))
        if not url or urlsplit(url).scheme != "https" or url != entry["url"]:
            raise ValueError(f"use a canonical HTTPS URL on {entry['id']}")
        ttl = entry.get("stale_after_minutes", 75)
        timeout = entry.get("timeout_seconds", 10)
        if type(ttl) is not int or not 2 <= ttl <= 1440 or type(timeout) is not int or not 2 <= timeout <= 45:
            raise ValueError(f"invalid state limits on {entry['id']}")
        enabled.append({**entry, "stale_after_minutes": ttl})
    reviews = config.get("reviews", {})
    if not isinstance(reviews, dict):
        raise ValueError("config.reviews must be an object keyed by source URL")
    return enabled, reviews


def feed_key(source):
    return sha256(f"{source['kind']} {source['url']}".encode()).hexdigest()[:24]


def display_time(row):
    return row.get("occurred_at") or row.get("published_at") or row.get("observed_at") or row.get("first_seen_at") or ""


def keep_rows(rows, now, days):
    cap = now - timedelta(days=days)
    valid = [r for r in rows if (utc(r.get("updated_at") or display_time(r)) or now) >= cap]
    return sorted(valid, key=display_time, reverse=True)[:MAX_SOURCE_ROWS]


def error_label(error):
    if isinstance(error, HTTPError):
        return f"HTTP {error.code}"
    if isinstance(error, (URLError, TimeoutError, OSError)):
        return "连接不可用或超时"
    return "数据格式或校验异常"


def collect(config, old_state, *, now=None, request=fetch):
    """Pure snapshot transaction when supplied an in-memory request function for tests."""
    sources, reviews = check_config(config)
    prev = old_state.get("sources", {})
    now = now or datetime.now(UTC)
    stamp = iso(now)
    new_state = {"schema_version": SCHEMA, "sources": {}}
    out = {"schema_version": SCHEMA, "mode": "live", "generated_at": stamp, "sources": [], "events": []}
    all_records = []
    new_count = update_count = 0
    days = config.get("retention_days", 7)
    if type(days) is not int or not 1 <= days <= 30:
        raise ValueError("retention_days must be in 1–30")
    for source in sources:
        sid = source["id"]
        old = prev.get(sid, {})
        key = feed_key(source)
        if old.get("key") != key:
            old = {}
        state = {**old, "key": key}
        events = old.get("events", [])
        if source["kind"] == "rss":
            events = [clean_cached_article(row) for row in events]
        status = {"id": sid, "label": source["label"], "url": source["url"],
                  "last_checked_at": stamp, "last_success_at": old.get("last_success_at"),
                  "upstream_at": old.get("upstream_at"), "stale_after_minutes": source["stale_after_minutes"],
                  "status": "ok", "discarded": 0, "message": ""}
        try:
            body, etag, modified = request(source, old)
            if body is None and not old.get("last_success_at"):
                raise ValueError("304 without a previous successful read")
            if body is not None:
                incoming, status["discarded"], as_of = ADAPTERS[source["kind"]](body, source)
                saved = {item["id"]: item for item in events}
                for row in collapse(incoming):
                    existing = saved.get(row["id"])
                    row["first_seen_at"] = (existing or {}).get("first_seen_at") or stamp
                    if existing and row.get("updated_at") and existing.get("updated_at") and row["updated_at"] < existing["updated_at"]:
                        continue
                    if existing and row["id"].startswith("eonet:"):
                        if (row.get("observed_at") or "") < (existing.get("observed_at") or ""):
                            continue
                        if not row.get("closed_at") and existing.get("closed_at"):
                            row["closed_at"] = existing["closed_at"]
                    if row["id"].startswith("eonet:"):
                        # This is local change-detection time, NOT an upstream release timestamp.
                        if existing:
                            row["last_changed_at"] = existing.get("last_changed_at", existing["first_seen_at"])
                        if not existing or row != existing:
                            row["last_changed_at"] = stamp
                    if not existing:
                        new_count += 1
                    elif row != existing:
                        update_count += 1
                    saved[row["id"]] = row
                events = list(saved.values())
                state.update(etag=etag, last_modified=modified, upstream_at=as_of)
                status["upstream_at"] = as_of
            status["last_success_at"] = stamp
            state["last_success_at"] = stamp
        except (ValueError, SyntaxError, OSError, AttributeError, TypeError) as error:
            # Keep last successful records and timestamp for this source, even when other sources work.
            status.update(status="error", message=error_label(error))
        state["events"] = keep_rows(events, now, days)
        for row in state["events"]:
            all_records.append(apply_review(row, reviews))
        new_state["sources"][sid] = state
        status["retained"] = len(state["events"])
        out["sources"].append(status)
    out["events"] = sorted(collapse(all_records), key=display_time, reverse=True)[:MAX_PUBLIC_ROWS]
    out["changes"] = {"new": new_count, "revised": update_count}
    return out, new_state


def atomic_json(destination, value):
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with NamedTemporaryFile("w", encoding="utf-8", delete=False, dir=destination.parent, suffix=".tmp") as handle:
            temp = Path(handle.name)
            json.dump(value, handle, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, destination)
    finally:
        if temp and temp.exists():
            temp.unlink()


def read_json(path, default=None):
    if default is not None and not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "sources.json")
    parser.add_argument("--output", type=Path, default=ROOT / "site/data/live.json")
    parser.add_argument("--state", type=Path, default=ROOT / ".state/sources.json")
    parser.add_argument("--strict", action="store_true", help="exit with 2 on any failed source, after safely writing its status")
    args = parser.parse_args(argv)
    try:
        paths = (args.config, args.state, args.output)
        if len({path.resolve() for path in paths}) != len(paths):
            raise ValueError("--config, --state and --output must name distinct files")
        snapshot, state = collect(read_json(args.config), read_json(args.state, {}))
        atomic_json(args.state, state)
        atomic_json(args.output, snapshot)
    except (OSError, ValueError, AttributeError, TypeError) as error:
        print(f"collector: {error}", file=sys.stderr)
        return 1
    for record in snapshot["sources"]:
        print(f"{record['label']}: {record['status']} ({record['retained']} retained) {record['message']}")
    print(f"{len(snapshot['events'])} events; +{snapshot['changes']['new']} source records, {snapshot['changes']['revised']} revised")
    return 2 if args.strict and any(s["status"] == "error" for s in snapshot["sources"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
