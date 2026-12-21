from datetime import datetime, timezone
import json
import unittest

from tooling import dispatch as d


def quake(magnitude=4.8, record_id="us-test", lon=139.2, lat=34.8, timestamp=1760000000000):
    return {"id": record_id, "geometry": {"type": "Point", "coordinates": [lon, lat, 10]},
            "properties": {"type": "earthquake", "time": timestamp, "mag": magnitude, "place": "Japan",
                           "url": f"https://earthquake.usgs.gov/earthquakes/eventpage/{record_id}", "updated": timestamp}}


def payload(*records):
    return json.dumps({"type": "FeatureCollection", "features": records,
                       "metadata": {"generated": 1760000000000}}).encode()


SOURCE = {"id": "usgs", "label": "USGS"}


class EarthquakeAdapter(unittest.TestCase):
    def test_maps_coordinate_axes_and_event_time(self):
        events, bad, as_of = d.adapt_usgs(payload(quake()), SOURCE)
        self.assertEqual(bad, 0)
        self.assertEqual(events[0]["id"], "usgs-us-test")
        self.assertEqual(events[0]["location"]["lon"], 139.2)
        self.assertEqual(events[0]["location"]["lat"], 34.8)
        self.assertEqual(events[0]["occurred_at"], d.iso(1760000000000))
        self.assertIsNone(events[0]["published_at"])
        self.assertEqual(as_of, d.iso(1760000000000))

    def test_bad_coordinates_do_not_remove_valid_records(self):
        events, bad, _ = d.adapt_usgs(payload(quake(lon=200), quake(record_id="z")), SOURCE)
        self.assertEqual(bad, 1)
        self.assertEqual(events[0]["id"], "usgs-z")

    def test_total_rejection_is_an_error_not_empty_feed(self):
        with self.assertRaises(ValueError):
            d.adapt_usgs(payload(quake(lat=99)), SOURCE)

    def test_valid_empty_feed(self):
        self.assertEqual(d.adapt_usgs(payload(), SOURCE)[0], [])

    def test_timestamps_do_not_guess_naive_time(self):
        self.assertIsNone(d.iso("2026-12-21T12:00:00"))
        self.assertEqual(d.iso("2026-12-21T12:00:00+08:00"), "2026-12-21T04:00:00Z")

    def test_curated_urls_allow_only_http(self):
        self.assertIsNone(d.normalize_link("javascript:alert(1)"))
        self.assertIsNone(d.normalize_link("https://user:password@example.com"))
        self.assertEqual(d.normalize_link("https://Example.com/a?utm_source=foo&id=4#link", True), "https://example.com/a?id=4")
