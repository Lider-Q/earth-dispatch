from datetime import datetime, timedelta, timezone
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path
from unittest.mock import Mock, patch
from tempfile import TemporaryDirectory
import unittest
from urllib.error import URLError

from tooling.collect import atomic_json, collect, main, read_json
from test_dispatch import payload, quake

NOW = datetime.fromtimestamp(1760000000, timezone.utc)
SOURCE = {"id": "usgs", "kind": "usgs", "label": "USGS", "url": "https://example.com/data.json"}
CONFIG = {"sources": [SOURCE]}


class Collector(unittest.TestCase):
    def load(self, *records, previous=None, now=NOW):
        return collect(CONFIG, previous or {}, now=now, request=lambda *_: (payload(*records), "etag", None))

    def test_same_feed_no_dupes_then_same_id_updates(self):
        first, state = self.load(quake())
        same, state = self.load(quake(), previous=state, now=NOW + timedelta(minutes=2))
        updated, state = self.load(quake(magnitude=5), quake(record_id="new"), previous=state)
        self.assertEqual(first["changes"], {"new": 1, "revised": 0})
        self.assertEqual(same["changes"], {"new": 0, "revised": 0})
        self.assertEqual(updated["changes"], {"new": 1, "revised": 1})
        self.assertEqual(len(updated["events"]), 2)
        self.assertEqual(next(e["magnitude"] for e in updated["events"] if e["id"] == "usgs-us-test"), 5)

    def test_stale_record_does_not_overwrite_or_count_revision(self):
        latest = quake(5)
        latest["properties"]["updated"] += 60000
        first, cached = self.load(latest)
        older, _ = self.load(quake(4), previous=cached)
        self.assertEqual(older["events"], first["events"])
        self.assertEqual(older["changes"], {"new": 0, "revised": 0})

    def test_failure_does_not_erase_last_success_or_old_records(self):
        def fail(*_):
            raise URLError("no connectivity")
        first, state = self.load(quake())
        after, _ = collect(CONFIG, state, now=NOW + timedelta(hours=2), request=fail)
        self.assertEqual(first["events"], after["events"])
        self.assertEqual(first["sources"][0]["last_success_at"], after["sources"][0]["last_success_at"])
        self.assertEqual(after["sources"][0]["status"], "error")

    def test_conditional_read_and_empty_success_keep_window_history(self):
        first, state = self.load(quake())
        now = NOW + timedelta(minutes=10)
        after, state = collect(CONFIG, state, now=now, request=lambda source, old: (None, old["etag"], None))
        self.assertEqual(after["events"], first["events"])
        self.assertNotEqual(after["sources"][0]["last_success_at"], first["sources"][0]["last_success_at"])
        empty_feed, _ = self.load(previous=state)
        self.assertEqual(empty_feed["events"], after["events"])

    def test_prunes_old_history_without_changing_source_state(self):
        first, state = self.load(quake())
        after, _ = self.load(previous=state, now=NOW + timedelta(days=8))
        self.assertEqual(after["events"], [])
        self.assertEqual(after["sources"][0]["status"], "ok")

    def test_invalid_json_does_not_replace_good_data(self):
        first, state = self.load(quake())
        after, _ = collect(CONFIG, state, now=NOW, request=lambda *_: (b'not json', None, None))
        self.assertEqual(after["events"], first["events"])
        self.assertEqual(after["sources"][0]["status"], "error")

    def test_malformed_source_prevents_all_requests(self):
        for entry in (None, "feed", {"id": 123}, {"id": "extra", "label": "  "},
                      {"enabled": "false"}, {"enabled": 0}, {"enabled": None},
                      {"kind": []}, {"label": ["unusable"]}):
            with self.subTest(entry=entry):
                second = {**SOURCE, "id": "extra", **entry} if isinstance(entry, dict) else entry
                request = Mock(return_value=(payload(), None, None))
                with self.assertRaises(ValueError):
                    collect({"sources": [SOURCE, second]}, {}, request=request)
                request.assert_not_called()

    def test_explicitly_disabled_placeholder_does_not_need_a_url(self):
        request = Mock()
        snapshot, _ = collect({"sources": [{"enabled": False}]}, {}, request=request)
        self.assertEqual(snapshot["sources"], [])
        request.assert_not_called()

    def test_cli_rejects_path_collisions_before_collection(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            config = root / "config.json"
            config.write_text('{"sources":[]}', encoding="utf-8")
            state = root / "state.json"
            output = root / "public.json"
            for cache, public in [(config, output), (state, config), (state, state),
                                  (state, root / "unused" / ".." / "state.json")]:
                with self.subTest(cache=cache, public=public), patch("tooling.collect.collect") as run:
                    errors = StringIO()
                    with redirect_stderr(errors):
                        result = main(["--config", str(config), "--state", str(cache),
                                       "--output", str(public)])
                    self.assertEqual(result, 1)
                    self.assertIn("distinct", errors.getvalue())
                    run.assert_not_called()
                    self.assertEqual(config.read_text(encoding="utf-8"), '{"sources":[]}')
                    self.assertEqual(list(root.iterdir()), [config])

    def test_cached_rss_contacts_are_removed_on_304_and_failure(self):
        config = {"sources": [{**SOURCE, "kind": "rss"}]}
        feed = b"<rss><channel><item><title>Story</title><link>https://example.org/a</link></item></channel></rss>"
        _, cache = collect(config, {}, now=NOW, request=lambda *_: (feed, "tag", None))
        report = cache["sources"]["usgs"]["events"][0]["reports"][0]
        report["author"] = "Writer private@example.org https://profile.example.org"
        for request in (Mock(return_value=(None, "tag", None)), Mock(side_effect=URLError("offline"))):
            snapshot, state = collect(config, cache, now=NOW, request=request)
            self.assertEqual(len(snapshot["events"]), 1)
            self.assertNotIn("author", snapshot["events"][0]["reports"][0])
            self.assertNotIn("private@example.org", str(state))
            self.assertIn("author", report)

    def test_state_atomic_and_deterministic(self):
        with TemporaryDirectory() as temp:
            path = Path(temp) / "new" / "output.json"
            atomic_json(path, {"test": "地球"})
            self.assertEqual(read_json(path), {"test": "地球"})
            with self.assertRaises(ValueError):
                atomic_json(path, {"number": float("nan")})
            self.assertEqual(read_json(path), {"test": "地球"})
            self.assertEqual(len(list(path.parent.iterdir())), 1)
