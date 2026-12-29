import unittest
from tooling.rss import adapt_rss


class RSSAdapter(unittest.TestCase):
    def test_rss_keeps_attribution_and_not_article_content(self):
        data = b"<rss><channel><item><title>Paris hears Tokyo news</title><link>https://example.com/read?utm_source=u</link><pubDate>Tue, 17 Nov 2026 08:00:00 +0800</pubDate><description>Very long article</description></item></channel></rss>"
        records, skip, _ = adapt_rss(data, {"id": "s", "label": "Test"})
        self.assertEqual(skip, 0)
        self.assertEqual(records[0]["reports"][0]["url"], "https://example.com/read")
        self.assertEqual(records[0]["published_at"], "2026-11-17T00:00:00Z")
        self.assertIsNone(records[0]["occurred_at"])
        self.assertEqual(records[0]["location"]["precision"], "unknown")
        self.assertNotIn("Very long article", str(records))

    def test_atom_uses_only_alternate_link(self):
        data = b'<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Title</title><link rel="self" href="https://example.com/self"/><link href="https://example.com/article"/></entry></feed>'
        out, _, _ = adapt_rss(data, {"id": "s", "label": "Test"})
        self.assertTrue(out[0]["reports"][0]["url"].endswith("/article"))

    def test_declared_entities_are_rejected(self):
        with self.assertRaises(ValueError):
            adapt_rss(b'<!DOCTYPE rss [<!ENTITY a "x">]><rss><channel/></rss>', {"id": "s", "label": "Test"})


class NewsAttribution(unittest.TestCase):
    def test_rss_keeps_author_link_and_title_but_drops_article_text_and_geo(self):
        data = b'''<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:g="http://www.georss.org/georss">
        <channel><item><title>Article title</title><link>https://globalvoices.org/story/</link>
        <description>not carried</description><dc:creator>Author Example</dc:creator>
        <g:point>19 -98</g:point></item></channel></rss>'''
        rows, _, _ = adapt_rss(data, {"id": "global-voices", "label": "Global Voices","category":"news"})
        self.assertEqual(rows[0]["reports"][0]["author"], "Author Example")
        self.assertEqual(rows[0]["summary"], "")
        self.assertEqual(rows[0]["location"]["precision"], "unknown")

    def test_atom_only_keeps_distinct_display_names(self):
        data = b"""<feed xmlns="http://www.w3.org/2005/Atom">
          <author><name>Desk</name><email>desk@example.org</email></author>
          <entry><title>First</title><link href="https://example.org/1"/>
            <author><name>Alex</name><email>a@example.org</email><uri>https://profile.example.org/</uri></author>
            <author><name>Sam</name></author><author><name>Alex</name></author></entry>
          <entry><title>Second</title><link href="https://example.org/2"/></entry>
          <entry><title>Third</title><link href="https://example.org/3"/>
            <author><email>third@example.org</email></author></entry>
        </feed>"""
        rows, _, _ = adapt_rss(data, {"id": "test", "label": "Test"})
        self.assertEqual(rows[0]["reports"][0]["author"], "Alex / Sam")
        self.assertEqual(rows[1]["reports"][0]["author"], "Desk")
        self.assertNotIn("author", rows[2]["reports"][0])
        self.assertNotIn("@", str(rows))
        self.assertNotIn("profile.example", str(rows))

    def test_rss_prefers_creator_over_contact_details(self):
        data = b"""<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>
          <item><title>First</title><link>https://example.org/1</link>
            <author>private@example.org</author><dc:creator>Reporter</dc:creator></item>
          <item><title>Second</title><link>https://example.org/2</link>
            <author>b@example.org (Other Reporter)</author></item>
        </channel></rss>"""
        rows, _, _ = adapt_rss(data, {"id": "test", "label": "Test"})
        self.assertEqual(rows[0]["reports"][0]["author"], "Reporter")
        self.assertNotIn("author", rows[1]["reports"][0])
        self.assertNotIn("@", str(rows))
