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

    def test_review_group_identity_uses_the_whole_name(self):
        prefix = "a" * 100
        items = []
        for suffix in ("1", "2"):
            url = f"https://ex.org/{suffix}"
            items.append(apply_review(article(url), {url: {"group": prefix + suffix}}))
        self.assertEqual(len(collapse(items)), 2)

    def test_blank_or_nontext_group_cannot_merge_unrelated_articles(self):
        url = "https://ex.org/a"
        for group in ("   ", "", 123, True, []):
            with self.subTest(group=group), self.assertRaisesRegex(ValueError, "group"):
                apply_review(article(url), {url: {"group": group}})

    def test_review_country_is_validated_before_uppercase_or_truncation(self):
        url = "https://ex.org/a"
        for precision in ("point", "country"):
            for country in ("USA", "A1", "ß", 12, "NZ extra"):
                loc = {"precision": precision, "country": country, "lon": 0, "lat": 0}
                with self.subTest(loc=loc), self.assertRaisesRegex(ValueError, "country"):
                    apply_review(article(url), {url: {"location": loc}})
        valid = {"precision": "country", "country": " nz "}
        result = apply_review(article(url), {url: {"location": valid}})
        self.assertEqual(result["location"]["country"], "NZ")

    def test_country_conflict_survives_an_intervening_point_in_any_order(self):
        from itertools import permutations
        locations = [
            {"precision": "country", "country": "NZ"},
            {"precision": "point", "lon": 10, "lat": 20},
            {"precision": "point", "country": "AU", "lon": 10, "lat": 20},
        ]
        reviewed = []
        for i, loc in enumerate(locations):
            url = f"https://ex.org/{i}"
            reviewed.append(apply_review(article(url), {url: {"group": "story", "location": loc}}))
        for order in permutations(reviewed):
            merged, = collapse(order)
            self.assertEqual(merged["location"]["method"], "conflict")
            self.assertEqual(merged["location"]["precision"], "unknown")
            self.assertEqual(len(merged["reports"]), 3)

    def test_consistent_review_codes_keep_the_precise_location(self):
        a, b = "https://ex.org/a", "https://ex.org/b"
        edits = {
            a: {"group": " same  story ", "location": {"precision": "country", "country": "NZ"}},
            b: {"group": "same story", "location": {
                "precision": "point", "country": "nz", "lon": 175, "lat": -41}},
        }
        for order in ((a, b), (b, a)):
            merged, = collapse([apply_review(article(url), edits) for url in order])
            self.assertEqual(merged["location"]["precision"], "point")
            self.assertEqual(merged["location"]["country"], "NZ")
