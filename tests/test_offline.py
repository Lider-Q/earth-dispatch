from html.parser import HTMLParser
import unittest
from tooling.offline import ROOT, build, csp_hash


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
    def test_committed_preview_matches_offline_build(self):
        # A plain equality check avoids a multi-megabyte diff on failure.
        self.assertTrue(
            (ROOT / "Preview.html").read_bytes() == build().encode("utf-8"),
            "Preview.html is stale. Run python -m tooling.offline and commit the result.",
        )

    def test_self_contained_preview_and_exact_csp_hashes(self):
        result = build()
        parsed = Payload()
        parsed.feed(result)
        self.assertIn(csp_hash(parsed.data["style"]), parsed.csp)
        self.assertIn(csp_hash(parsed.data["script"]), parsed.csp)
        self.assertIn("worker-src blob:", parsed.csp)
        self.assertIn('<template id="street-decoder-source">', result)
        connect = [d.strip() for d in parsed.csp.split(";") if d.strip().startswith("connect-src")]
        self.assertEqual(connect, ["connect-src https://tiles.maps.eox.at https://tiles.openfreemap.org"])
        self.assertIn('<template id="regional-wuxi">/9j/', result)
        self.assertIn('<input type="checkbox" id="online-satellite" autocomplete="off" disabled>', result)
        self.assertFalse(parsed.external_assets)
        self.assertIn('<template id="globe-texture">/9j/', result)
        self.assertIn('<img id="globe-overview-image" src="data:image/webp;base64,UklGR', result)
        self.assertNotIn("data:image/jpeg;base64,/9j/", parsed.data["script"])
        self.assertIn("usgs-us7000u7bn", parsed.data["script"])
        self.assertNotIn('<option value="live">', result)
        self.assertNotIn('import {', parsed.data["script"])
