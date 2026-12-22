from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import unittest

from tooling.collect import collect
from tooling.eonet import adapt_eonet
from tooling.real_sample import build_sample

ROOT = Path(__file__).resolve().parents[1]
SOURCE = {"id": "eonet", "label": "NASA EONET", "kind":"eonet",
          "url": "https://eonet.gsfc.nasa.gov/api/v3/events?limit=12"}
CONFIG = {"sources":[SOURCE], "retention_days": 7}
DAY = "2026-12-19T00:00:00Z"
AFTER = "2026-12-20T02:00:00Z"
NOW = datetime(2026, 12, 21, tzinfo=timezone.utc)


def point(date=DAY, coordinates=None):
    return {"type":"Point","date":date,"coordinates":[120.123,30.456] if coordinates is None else coordinates}

def data(shapes, identifier="EONET_5", **other):
    return json.dumps({"events":[{"id":identifier,"title":"Sample", "geometry":shapes, **other}]}).encode()


class Eonet(unittest.TestCase):
    def test_fixture_round_trips_without_fiction(self):
        static = build_sample()
        self.assertEqual(static, json.loads((ROOT / "site/data/sample.json").read_bytes()))
        self.assertEqual(static["mode"], "sample")
        rows = {r["id"]:r for r in static["events"]}
        self.assertEqual(len(rows), 14)
        newton = rows["eonet:EONET_27375"]
        self.assertEqual(newton["observation_type"], "计划烧除")
        self.assertEqual(newton["location"]["method"], "eonet")
        self.assertIsNone(newton["occurred_at"])
        self.assertIsNone(newton["published_at"])
        self.assertIsNone(newton["updated_at"])
        self.assertEqual(newton["observed_at"], "2026-12-19T11:11:00Z")
        self.assertEqual(newton["reports"][0]["url"], "https://eonet.gsfc.nasa.gov/api/v3/events/EONET_27375")
        self.assertTrue(newton["reports"][1]["url"].startswith("https://irwin.doi.gov/"))
        raw_fixture = (ROOT / "tests/fixtures/eonet-capture.json").read_bytes()
        real, _ = collect(CONFIG, {}, now=datetime(2026, 12, 22, 6, 33, 6, tzinfo=timezone.utc),
                          request=lambda s, old: (raw_fixture, None, None))
        # Some captured observations are older than rolling retention; the two
        # newest are not. Same metadata normalization in live and offline paths.
        self.assertGreater(len(real["events"]), 0)
        from_live = next(e for e in real["events"] if e["id"] == newton["id"])
        self.assertEqual(from_live["location"], newton["location"])
        self.assertEqual(from_live["reports"][0]["url"], newton["reports"][0]["url"])

    def test_scope_tracks_and_polygons_never_become_points(self):
        for kind in ("Polygon", "LineString", "MultiPoint", "MultiPolygon"):
            t = {"type":kind, "date":AFTER, "coordinates":[[1, 2],[3,4]]}
            rows, _, _ = adapt_eonet(data([t,point()]), SOURCE)
            self.assertEqual(rows[0]["location"]["precision"], "area")
            self.assertNotIn("lon", rows[0]["location"])
            self.assertEqual(rows[0]["observed_at"], AFTER)

    def test_same_timestamp_distinct_points_preserve_uncertainty(self):
        rows, _, _ = adapt_eonet(data([point(),point(coordinates=[120, 31])]), SOURCE)
        self.assertEqual(rows[0]["location"]["precision"], "area")

    def test_bad_location_that_follows_valid_point_does_not_backfill(self):
        rows, _, _ = adapt_eonet(data([point(),point(AFTER,[910, -25])]), SOURCE)
        self.assertEqual(rows[0]["location"]["precision"], "unknown")
        self.assertEqual(rows[0]["observed_at"], AFTER)

    def test_bad_schema_and_all_bad_are_loud(self):
        for payload in (b'{"foo":[]}', data([point()],identifier="bad/id")):
            with self.assertRaises(ValueError):
                adapt_eonet(payload, SOURCE)
        self.assertEqual(adapt_eonet(b'{"events":[]}', SOURCE), ([],0,None))

    def test_reimport_revision_closure_older_and_failure(self):
        start_data = data([point()])
        at = lambda body: lambda src, old: (body, "test-etag", None)
        first, state = collect(CONFIG, {}, now=NOW, request=at(start_data))
        self.assertEqual(first["changes"], {"new":1,"revised":0})
        self.assertEqual(first["events"][0]["location"]["precision"], "point")
        again, state = collect(CONFIG, state, now=NOW+timedelta(minutes=10), request=at(start_data))
        self.assertEqual(again["changes"], {"new":0,"revised":0})
        self.assertEqual(again["events"][0]["last_changed_at"], first["events"][0]["last_changed_at"])
        checked, state = collect(CONFIG, state, now=NOW+timedelta(minutes=15), request=at(None))
        self.assertEqual(checked["events"], first["events"])
        self.assertEqual(checked["sources"][0]["status"], "ok")
        polygon = {"type":"Polygon","date":AFTER,"coordinates":[[[0,0],[0,1],[1,1],[0,0]]]}
        revision_data = data([point(),polygon], closed="2026-12-21T00:00:00Z")
        revised, state = collect(CONFIG, state, now=NOW+timedelta(minutes=20), request=at(revision_data))
        self.assertEqual(revised["changes"], {"new":0,"revised":1})
        self.assertEqual(len(revised["events"]), 1)
        self.assertEqual(revised["events"][0]["location"]["precision"], "area")
        self.assertEqual(revised["events"][0]["first_seen_at"], first["events"][0]["first_seen_at"])
        self.assertEqual(revised["events"][0]["closed_at"], "2026-12-21T00:00:00Z")
        self.assertNotEqual(revised["events"][0]["last_changed_at"], first["events"][0]["last_changed_at"])
        retract, state = collect(CONFIG, state, now=NOW+timedelta(minutes=25), request=at(start_data))
        self.assertEqual(retract["events"],revised["events"])
        def fail(src, old):
            self.assertEqual(old["etag"],"test-etag")
            raise TimeoutError
        fallback, _ = collect(CONFIG, state, now=NOW+timedelta(minutes=30), request=fail)
        self.assertEqual(fallback["events"],revised["events"])
        self.assertEqual(fallback["sources"][0]["status"],"error")
        self.assertEqual(fallback["sources"][0]["last_success_at"],retract["sources"][0]["last_success_at"])

    def test_feed_footprints_not_replaced_by_article_review(self):
        conf = {**CONFIG, "reviews":{"https://eonet.gsfc.nasa.gov/api/v3/events/EONET_5":
                                      {"group":"nonsense","title":"override","occurred_at":AFTER}}}
        parsed, _ = collect(conf, {}, now=NOW, request=lambda src, old: (data([point()]),None,None))
        self.assertEqual(parsed["events"][0]["id"],"eonet:EONET_5")
        self.assertEqual(parsed["events"][0]["title"],"Sample")
        self.assertIsNone(parsed["events"][0]["occurred_at"])
