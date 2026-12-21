from pathlib import Path
import unittest

from tooling.usgs_sample import build_capture

FIX = Path(__file__).with_name("fixtures") / "usgs-significant-capture.json"


class OfficialSourceCapture(unittest.TestCase):
    def test_official_fixture_roundtrip_is_static_and_attributed(self):
        result = build_capture(FIX, "2026-12-22T00:00:00Z")
        self.assertEqual(result["mode"], "sample")
        self.assertEqual({row["id"] for row in result["events"]}, {"usgs-us7000u7bn", "usgs-us7000u727"})
        for row in result["events"]:
            self.assertEqual(row["location"]["precision"], "point")
            self.assertTrue(row["reports"][0]["url"].startswith("https://earthquake.usgs.gov/"))
            self.assertIsNotNone(row["occurred_at"])
            self.assertIsNone(row["published_at"])
