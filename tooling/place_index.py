"""Build the bundled offline city index from the Natural Earth 10m places ZIP."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import struct
from zipfile import ZipFile

SOURCE = "https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_populated_places.zip"
LICENCE = "https://www.naturalearthdata.com/about/terms-of-use/"
SCHEMA = ("ZH", "ZHT", "ES", "FR", "DE", "PT", "AR", "JA", "KO", "HI")
ROOT = Path(__file__).resolve().parent.parent
NAME = "ne_10m_populated_places"


def build(archive):
    with ZipFile(archive) as z:
        d = z.read(NAME + ".dbf")
        release = z.read(NAME + ".VERSION.txt").decode().strip()
    count, hdr, length = struct.unpack("<IHH", d[4:12])
    indexes = {}
    offset = 1
    for i in range(32, hdr - 1, 32):
        name = d[i:i + 11].split(b"\0", 1)[0].decode()
        width = d[i + 16]
        indexes[name] = (offset, offset + width)
        offset += width
    rows = []
    all_cities = []
    for index in range(count):
        start = hdr + index * length
        if d[start] != 32:
            continue
        def field(key):
            a, b = indexes[key]
            value = d[start + a:start + b].decode("utf-8").strip()
            return "" if value in {"-99", "NULL"} else value
        base = field("NAME_EN") or field("NAME")
        if not base:
            continue
        rank = int(field("SCALERANK") or "10")
        variants = {str(i + 1): alt for i, loc in enumerate(SCHEMA)
                    if (alt := field("NAME_" + loc)) and alt != base}
        alt = field("NAME")
        if alt and alt != base and alt not in variants.values():
            variants["0"] = alt
        code = field("ADM0NAME")
        sub = field("ADM1NAME")
        coord = [round(float(field(k)), 5) for k in ("LONGITUDE", "LATITUDE")]
        row = [base, *coord, rank, code, sub, variants]
        if rank <= 5 or int(field("POP_MAX") or "0") >= 275000:
            rows.append(row)
        all_cities.append(row)
    rows = rows or all_cities
    rows.sort(key=lambda row: (row[3], row[0].casefold()))
    minify = lambda obj: json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    lines = [f"// Natural Earth 10m populated places {release} (public domain): {SOURCE}",
             f"// Source ZIP SHA256: {sha256(archive.read_bytes()).hexdigest()}", f"// {LICENCE}",
             "export const mapPlaces = ["]
    lines.extend(minify(row) + "," for row in rows)
    return "\n".join(lines) + "\n];\nexport const listPlaces = () => mapPlaces;\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    (ROOT / "site" / "place-data.mjs").write_text(build(args.archive), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
