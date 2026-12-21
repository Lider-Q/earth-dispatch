import unittest

from tooling.dispatch import EMPTY_LOCATION, event, report, stable_id
from tooling.merge import apply_review, collapse


def article(url, label="Source A"):
    return event(stable_id("article", url), "news", "Title", EMPTY_LOCATION,
                 [report({"id": label, "label": label}, url, "Title")])


class CollapseEvents(unittest.TestCase):
    def test_identical_title_in_two_nonidentical_urls_does_not_merge(self):
        self.assertEqual(len(collapse([article("https://ex.org/a"), article("https://ex.org/b")])), 2)

    def test_reviewed_group_keeps_links_and_country(self):
        a, b = (article(f"https://ex.org/{suffix}") for suffix in "ab")
        edits = {"https://ex.org/a": {"group": "story", "location": {"precision": "country", "country": "NZ"}},
                 "https://ex.org/b": {"group": "story"}}
        items = collapse([apply_review(a, edits), apply_review(b, edits)])
        self.assertEqual(len(items), 1)
        self.assertEqual(len(items[0]["reports"]), 2)
        self.assertEqual(items[0]["location"]["country"], "NZ")

    def test_reviewed_conflict_is_not_silently_hidden(self):
        a, b, c = (article(f"https://ex.org/{suffix}") for suffix in "abc")
        edits = {f"https://ex.org/{suffix}": {"group": "story", "location": {"precision": "point", "lon": lon, "lat": 0}}
                 for suffix, lon in zip("abc", [180, -20, 180])}
        self.assertEqual(collapse([apply_review(item, edits) for item in (a, b, c)])[0]["location"]["method"], "conflict")
