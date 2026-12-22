"""Stage only the public static demo and dated archive, never a local live snapshot."""

import argparse
from pathlib import Path
import re
import shutil

from .dispatch import ROOT


def build(output):
    source = ROOT / "site"
    if output.exists():
        raise FileExistsError("Use an empty, not yet created output directory.")
    html = (source / "index.html").read_text(encoding="utf-8")
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    if f'<meta name="application-version" content="{version}">' not in html:
        raise ValueError("HTML does not match the release version")
    file = source / "data" / "live.json"
    ignored = lambda root, names: {"live.json"} if Path(root) == file.parent else set()
    shutil.copytree(source, output, ignore=ignored)
    html, count = re.subn(r'<option value="live"[^>]*>[^<]*</option>', "", html)
    if count != 1:
        raise ValueError("Expected exactly one optional live mode")
    html = html.replace("<html ", '<html data-static-snapshots="true" ', 1)
    (output / "index.html").write_text(html, encoding="utf-8", newline="\n")
    (output / ".nojekyll").touch()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    build(parser.parse_args().output.resolve())


if __name__ == "__main__":
    main()
