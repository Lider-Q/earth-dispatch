"""Check release staging without building a nested release during verification."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from tooling import release


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.target = Path(directory.name) / "archive.zip"
        self.target.write_bytes(b"previous")

    def test_failed_build_or_verification_preserves_previous_archive(self):
        for failure in ("build", "verify"):
            def assemble(path):
                path.write_bytes(b"candidate")
                if failure == "build":
                    raise RuntimeError("build")
                return "abc"

            with self.subTest(failure=failure), patch.object(release, "assemble", assemble), \
                    patch.object(release, "verify", side_effect=RuntimeError("verify")):
                with self.assertRaisesRegex(RuntimeError, failure):
                    release.package(self.target, check=True)
                self.assertEqual(self.target.read_bytes(), b"previous")
                self.assertEqual(list(self.target.parent.iterdir()), [self.target])

    def test_only_publish_after_successful_check(self):
        def assemble(path):
            path.write_bytes(b"candidate")
            return "abc"

        def verify(path):
            self.assertEqual(path.read_bytes(), b"candidate")
            self.assertEqual(self.target.read_bytes(), b"previous")

        with patch.object(release, "assemble", assemble), patch.object(release, "verify", verify):
            self.assertEqual(release.package(self.target, check=True), "abc")
        self.assertEqual(self.target.read_bytes(), b"candidate")

    def test_shallow_history_is_rejected_before_packaging(self):
        with patch.object(release, "command", side_effect=[b"", b"true\n"]):
            with self.assertRaisesRegex(RuntimeError, "shallow"):
                release.assemble(self.target)
        self.assertEqual(self.target.read_bytes(), b"previous")
