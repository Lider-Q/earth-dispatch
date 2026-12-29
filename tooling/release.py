"""Create tracked-file ZIP with offline Git bundle and optionally verify a fresh extraction."""

from __future__ import annotations
import argparse
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.request import ProxyHandler, build_opener
from zipfile import ZIP_DEFLATED, ZipFile

from .dispatch import ROOT

VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
NAME = "earth-dispatch-v" + VERSION


def command(*parts, cwd=ROOT):
    return subprocess.check_output(parts, cwd=cwd)


def assemble(target):
    if command("git", "status", "--porcelain").strip():
        raise RuntimeError("commit changes before packaging")
    if command("git", "rev-parse", "--is-shallow-repository").strip() == b"true":
        raise RuntimeError("shallow clone: fetch the full history before packaging")
    original = command("git", "archive", "--format=zip", "--prefix=" + NAME + "/", "HEAD")
    commit = command("git", "rev-parse", "HEAD").decode().strip()
    log = command("git", "log", "--reverse", "--format=%h  %s").decode()
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory() as temp:
        bundle = Path(temp) / "earth-dispatch.bundle"
        branch = command("git", "branch", "--show-current").decode().strip()
        if not branch:
            raise RuntimeError("release requires a named local branch")
        command("git", "bundle", "create", str(bundle), "HEAD", branch)
        with ZipFile(io.BytesIO(original)) as content, ZipFile(target, "w", compression=ZIP_DEFLATED, compresslevel=9) as output:
            for file in content.infolist():
                output.writestr(file.filename, content.read(file))
            prefix = NAME + "/history/"
            output.write(bundle, prefix + bundle.name)
            output.writestr(prefix + "iterations.txt", "Release commit: " + commit + "\n\n" + log)
            output.writestr(prefix + "README.txt", "Optional offline Git history.\n"
                            "From this folder: git clone earth-dispatch.bundle earth-dispatch-history\n"
                            "No configured remote or account credentials are included.\n")
    return commit


def verify(target):
    with TemporaryDirectory() as temp:
        scratch = Path(temp)
        with ZipFile(target) as contents:
            if contents.testzip() is not None:
                raise RuntimeError("ZIP entry CRC failure")
            members = [Path(p) for p in contents.namelist()]
            if not all(p.parts and p.parts[0] == NAME and '..' not in p.parts for p in members):
                raise RuntimeError("invalid archive path")
            contents.extractall(scratch)
        repo = scratch / NAME
        command(sys.executable, "-m", "unittest", "discover", "-s", "tests", "-q", cwd=repo)
        print("Clean extraction: Python suite passed.", flush=True)
        if shutil.which("node"):
            command("node", "--test", "tests/core.test.mjs", "tests/app.integration.mjs", cwd=repo)
            print("Clean extraction: Node suite passed.", flush=True)
        command(sys.executable, "-m", "tooling.offline", "new-preview.html", cwd=repo)
        if (repo / "Preview.html").read_bytes() != (repo / "new-preview.html").read_bytes():
            raise RuntimeError("offline preview does not match the packaged sources")
        print("Clean extraction: offline preview rebuild matched byte-for-byte.", flush=True)
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=repo / "site")) as http:
            server = Thread(target=http.serve_forever, daemon=True)
            server.start()
            base = f"http://127.0.0.1:{http.server_port}/"
            getter = build_opener(ProxyHandler({}))
            def get(file):
                with getter.open(base + file, timeout=5) as result:
                    return result.read()
            try:
                if b'./' not in get("index.html") or len(get("app.mjs")) <= 2000:
                    raise RuntimeError("incomplete web entry point")
                for mode, count in (("demo", 12), ("sample", 14)):
                    snapshot = json.loads(get(f"data/{mode}.json"))
                    if snapshot.get("mode") != mode or len(snapshot["events"]) != count:
                        raise RuntimeError(f"unexpected {mode} snapshot")
            finally:
                http.shutdown()
                server.join()
        print("Clean extraction: loopback HTTP and both snapshot modes loaded.", flush=True)
        git_repo = scratch / "history-check"
        command("git", "clone", "-q", str(repo / "history" / "earth-dispatch.bundle"), str(git_repo), cwd=scratch)
        version_count = int(command("git", "rev-list", "--count", "HEAD", cwd=git_repo))
        if version_count < 10:
            raise RuntimeError("incomplete offline Git history")
        actual = command("git", "rev-parse", "HEAD", cwd=git_repo).decode().strip()
        recorded = (repo / "history" / "iterations.txt").read_text(encoding="utf-8")
        if not recorded.startswith(f"Release commit: {actual}\n"):
            raise RuntimeError("offline Git history does not match the recorded release commit")
        print("Clean extraction: offline Git clone shows", version_count, "commits.", flush=True)


def package(target, *, check):
    """Replace the destination only after all requested checks succeed."""
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as temp:
        candidate = Path(temp) / "candidate.zip"
        commit = assemble(candidate)
        if check:
            verify(candidate)
        candidate.replace(target)
    return commit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    target = args.output.resolve()
    commit = package(target, check=args.verify)
    print(target, target.stat().st_size, "bytes;", commit)


if __name__ == "__main__":
    main()
