from html.parser import HTMLParser
import unittest
from tooling.offline import build, csp_hash


class Payload(HTMLParser):
    def __init__(self):
        super().__init__()
        self.data = {}
        self.open = None
        self.csp = ""
        self.external_assets = []

    def handle_starttag(self, tag, fields):
        obj = dict(fields)
        if tag in {"script", "style"}:
            self.open = tag
        if tag == "meta" and obj.get("http-equiv") == "Content-Security-Policy":
            self.csp = obj["content"]
        if tag in {"link", "script", "img"}:
            target = obj.get("href") or obj.get("src")
            if target and not target.startswith("data:"):
                self.external_assets.append(target)

    def handle_endtag(self, tag):
        if tag == self.open:
            self.open = None

    def handle_data(self, body):
        if self.open:
            self.data[self.open] = self.data.get(self.open, "") + body


class OfflineBuild(unittest.TestCase):
    def test_self_contained_preview_and_exact_csp_hashes(self):
        result = build()
        parsed = Payload()
        parsed.feed(result)
        self.assertIn(csp_hash(parsed.data["style"]), parsed.csp)
        self.assertIn(csp_hash(parsed.data["script"]), parsed.csp)
        self.assertIn("connect-src 'none'", parsed.csp)
        self.assertFalse(parsed.external_assets)
        self.assertIn("data:image/jpeg;base64,/9j/", parsed.data["script"])
        self.assertIn("usgs-us7000u7bn", parsed.data["script"])
        self.assertNotIn('<option value="live">', result)
        self.assertNotIn('import {', parsed.data["script"])
