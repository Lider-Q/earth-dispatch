from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from tooling.pages import build
from tooling.dispatch import ROOT


class PublicStage(unittest.TestCase):
    def test_stages_versioned_static_demo_without_live_inputs(self):
        with TemporaryDirectory() as temp:
            out = Path(temp) / "here"
            build(out)
            html = (out / "index.html").read_text(encoding="utf-8")
            version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
            self.assertIn(f'name="application-version" content="{version}"', html)
            self.assertNotIn('<option value="live"', html)
            self.assertIn('data-static-snapshots="true"', html)
            self.assertIn('<option value="sample"', html)
            self.assertTrue((out / "assets" / "flat-blue-marble.webp").is_file())
            self.assertTrue((out / "data" / "demo.json").is_file())
            self.assertTrue((out / "data" / "sample.json").is_file())
            self.assertFalse((out / "data" / "live.json").exists())
            self.assertFalse((out / "Preview.html").exists())
