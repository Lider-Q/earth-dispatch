"""Conservative RSS 2 / Atom reader. No HTML, entity declarations or content scraping."""

from email.utils import parsedate_to_datetime
import xml.etree.ElementTree as ET

from .dispatch import EMPTY_LOCATION, compact, event, iso, normalize_link, report, stable_id


def local(tag):
    return tag.rsplit("}", 1)[-1]


def child(element, *names):
    return next((value for value in element if local(value.tag) in names), None)


def value(element, *names):
    picked = child(element, *names)
    return compact(" ".join(picked.itertext()), 2048) if picked is not None else ""


def date(raw):
    try:
        direct = iso(raw)
        return direct or iso(parsedate_to_datetime(raw))
    except (TypeError, ValueError, OverflowError):
        return None


def display_name(text):
    """Omit contact-like bylines, including those in older cached feeds."""
    if not isinstance(text, str) or "@" in text or "://" in text:
        return ""
    return compact(text, 160)


def byline(item, feed, atom):
    if atom:
        for container in (item, child(item, "source"), feed):
            if container is None:
                continue
            authors = [node for node in container if local(node.tag) == "author"]
            if authors:
                names = (display_name(value(node, "name")) for node in authors)
                return compact(" / ".join(dict.fromkeys(filter(None, names))), 160)
        return ""
    return display_name(value(item, "creator")) or display_name(value(item, "author"))


def clean_cached_article(row):
    reports = []
    for original in row["reports"]:
        citation = original.copy()
        author = display_name(citation.pop("author", None))
        if author:
            citation["author"] = author
        reports.append(citation)
    return {**row, "reports": reports}


def adapt_rss(raw, source):
    sample = raw.upper()
    if b"<!DOCTYPE" in sample or b"<!ENTITY" in sample or b"\x00" in raw:
        raise ValueError("only UTF-8 feeds without DTD/entity declarations are accepted")
    doc = ET.fromstring(raw)
    fmt = local(doc.tag)
    if fmt not in {"rss", "feed"}:
        raise ValueError("expected RSS 2 or Atom")
    channel = child(doc, "channel") if fmt == "rss" else doc
    if channel is None:
        raise ValueError("RSS feed lacks channel")
    items = [node for node in channel if local(node.tag) in {"entry", "item"}]
    events = []
    skipped = 0
    for item in items:
        title = value(item, "title")
        raw_url = ""
        if fmt == "feed":
            raw_url = next((node.attrib.get("href", "") for node in item if local(node.tag) == "link"
                            and node.attrib.get("rel", "alternate") == "alternate"), "")
        else:
            raw_url = value(item, "link")
        url = normalize_link(raw_url, strip_tracking=True)
        if not title or not url:
            skipped += 1
            continue
        published = date(value(item, "published", "pubDate"))
        updated = date(value(item, "updated"))
        category = source.get("category", "news")
        citation = report(source, url, title, published)
        author = byline(item, channel, fmt == "feed")
        if author:
            citation["author"] = author
        events.append(event(stable_id("article", url), category, title, dict(EMPTY_LOCATION),
                            [citation], published=published, updated=updated))
    if skipped and not events:
        raise ValueError("feed items have no usable title / source link")
    return events, skipped, date(value(channel, "lastBuildDate", "updated"))
