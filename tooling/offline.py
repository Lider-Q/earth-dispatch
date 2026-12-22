"""Build a no-server HTML preview while keeping the normal Pages code modular."""

import argparse
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
import re

from .dispatch import ROOT

SITE = ROOT / "site"


def csp_hash(value):
    return "'sha256-" + b64encode(sha256(value.encode("utf-8")).digest()).decode("ascii") + "'"


def safe_json(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":")).replace("<", r"\u003c")


def build():
    html = (SITE / "index.html").read_text(encoding="utf-8")
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    if f'<meta name="application-version" content="{version}">' not in html:
        raise ValueError("HTML does not match the release version")
    style = (SITE / "style.css").read_text(encoding="utf-8")
    assets = {
        path.stem: json.loads(path.read_text(encoding="utf-8"))
        for path in (SITE / "data" / "demo.json", SITE / "data" / "sample.json")
    }
    prelude = "globalThis.__EARTH_OFFLINE_BUNDLE__ = " + safe_json(assets) + ";\n"
    script = prelude
    packed_places = ""
    for file in ("local-start.mjs", "interface-text.mjs", "detail-text.mjs", "demo-text.mjs", "i18n.mjs", "place-data.mjs", "place-finder.mjs", "core.mjs", "globe-detail.mjs", "globe-ultra.mjs", "region-pack.mjs", "region-actions.mjs", "globe-gl.mjs", "orbit.mjs", "gesture.mjs", "street-vector.mjs", "street-paint.mjs", "street-decode.mjs", "flat-map.mjs", "map.mjs", "appearance.mjs", "app.mjs"):
        source = (SITE / file).read_text(encoding="utf-8")
        if file == "place-data.mjs":
            # Materialize the city index only when flat mode first needs it.
            raw_places = re.search(r"export const mapPlaces = (\[.*?\n\]);", source, re.S)[1]
            places = json.loads(re.sub(r",\s*\]$", "]", raw_places))
            packed_places = '<template id="place-data-local">' + safe_json(places).replace("&", "&amp;") + '</template>\n'
            script += """let packedPlaceRows;
function listPlaces() {
  if (!packedPlaceRows) {
    const data=document.getElementById?.('place-data-local');
    if (!data) return [];
    packedPlaceRows=JSON.parse(data.content.textContent);
  }
  return packedPlaceRows;
}
"""
            continue
        source = re.sub(r"^import .*?;\n", "", source, flags=re.M)
        source = re.sub(r"^export \{.*?\} from .*?;\n", "", source, flags=re.M)
        source = re.sub(r"^export ", "", source, flags=re.M)
        if file in {"map.mjs", "orbit.mjs"}:
            # These modules have no multiline user-visible literals. Keep
            # their full comments in the served modules and source tree.
            source = re.sub(r"^[ \t]*//[^\n]*\n", "", source, flags=re.M)
        if file == "app.mjs":
            script += "function launchEarthDispatch(){\n" + source + """
}
if(document.readyState!=='loading'||document.getElementById?.('earth-ui-end'))launchEarthDispatch();
else if(typeof MutationObserver==='function'){
  const boot=new MutationObserver(()=>{
    if(!document.getElementById('earth-ui-end'))return;
    boot.disconnect();launchEarthDispatch();
  });
  boot.observe(document.documentElement,{childList:true,subtree:true});
} else document.addEventListener('DOMContentLoaded',launchEarthDispatch,{once:true});
"""
        else:
            script += source + "\n"
    if "</script" in script.lower() or "</style" in style.lower():
        raise ValueError("embedded asset would terminate a raw HTML element")
    icon = "data:image/svg+xml;base64," + b64encode((SITE / "assets" / "brand.svg").read_bytes()).decode("ascii")
    policy = ("default-src 'none'; script-src " + csp_hash(script) + "; style-src " + csp_hash(style)
              + "; img-src data:; connect-src https://tiles.maps.eox.at https://tiles.openfreemap.org; worker-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'")
    html = re.sub(r'(<meta http-equiv="Content-Security-Policy" content=")[^"]*(">)',
                  lambda found: found[1] + policy + found[2], html, count=1)
    html = html.replace('href="assets/brand.svg"', 'href="' + icon + '"').replace('src="assets/brand.svg"', 'src="' + icon + '"')
    html = html.replace('<link rel="stylesheet" href="style.css">', '<style>' + style + '</style>')
    html = re.sub(r'<option value="live"[^>]*>[^<]*</option>', '', html)
    html = html.replace("</head>", '<script type="module" async>' + script + "</script>\n</head>", 1)
    html = html.replace('href="./"', 'href="#main"')
    tile_dir = SITE / "assets" / "detail"
    tile_files = list(sorted(tile_dir.glob("*.webp")))
    if [p.name for p in tile_files] != [f"{i:03}.webp" for i in range(200)]:
        raise ValueError("Expected the full set of 200 detail tiles")
    tiles = "".join(f'<template id="detail-tile-{int(path.stem)}">{b64encode(path.read_bytes()).decode("ascii")}</template>\n'
                    for path in tile_files)
    mercator = (SITE / "assets" / "flat-blue-marble.webp").read_bytes()
    flat = f'<template id="flat-texture">{b64encode(mercator).decode("ascii")}</template>\n'
    # Keep large image bytes out of the executable script parser.
    for asset in ("globe-overview.webp", "globe-first.webp"):
        overview = b64encode((SITE / "assets" / asset).read_bytes()).decode("ascii")
        html = html.replace(f'src="./assets/{asset}"', 'src="data:image/webp;base64,' + overview + '"')
    art = b64encode((SITE / "assets" / "blue-marble.jpg").read_bytes()).decode("ascii")
    high = f'<template id="globe-texture">{art}</template>\n'
    worker_parts = []
    for filename in ("street-vector.mjs", "street-paint.mjs", "street-worker.mjs"):
        code = (SITE / filename).read_text(encoding="utf-8")
        code = re.sub(r"^import .*?;\n", "", code, flags=re.M)
        code = re.sub(r"^export ", "", code, flags=re.M)
        # Keep the local worker source compact without changing the served
        # modules. These worker modules have no multiline string literals.
        worker_parts.append("\n".join(line.strip() for line in code.splitlines()
                                        if line.strip() and not line.lstrip().startswith(("//", "/**"))))
    worker_bytes = b64encode("\n".join(worker_parts).encode("utf-8")).decode("ascii")
    flat += f'<template id="street-decoder-source">{worker_bytes}</template>\n'
    # Inert DOM until a camera needs a specific tile; no script/base64 parse at boot.
    regional = (SITE / "assets" / "regional" / "wuxi-s2-2016.jpg").read_bytes()
    local_pack = f'<template id="regional-wuxi">{b64encode(regional).decode("ascii")}</template>\n'
    example_pack = (SITE / "assets" / "regional" / "taihu-sentinel.earth-region.json").read_text(encoding="utf-8").strip()
    # Escape HTML delimiters; imported metadata is never interpreted as markup.
    example_pack = example_pack.replace("&", "&amp;").replace("<", "&lt;")
    demo = f'<template id="regional-example-pack">{example_pack}</template>\n'
    ready = flat + packed_places + '<template id="earth-ui-end"></template>'
    html = html.replace('<script src="app.mjs" type="module"></script>', ready, 1)
    html = html.replace("</body>", high + tiles + local_pack + demo + "</body>", 1)
    return html


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", default=ROOT / "Preview.html", type=Path)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(build(), encoding="utf-8", newline="\n")
    print("Offline preview:", args.output, args.output.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
