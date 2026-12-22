"""Make guttered offline imagery tiles from NASA Blue Marble 21600x10800."""
from argparse import ArgumentParser
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from PIL import Image

SIZE, PAD, COLS, ROWS = 1080, 8, 20, 10
W, H = SIZE * COLS, SIZE * ROWS
ROOT = Path(__file__).resolve().parents[1]
SOURCE_SHA256 = "d38f6099976e9ce91d45cfc3a48a24a78ef2a8deb4c0242b75a0b884b76d45fa"

def split(path: Path, target: Path, quality=83):
    if sha256(path.read_bytes()).hexdigest() != SOURCE_SHA256:
        raise SystemExit("NASA source SHA-256 does not match the referenced September map")
    Image.MAX_IMAGE_PIXELS = W * H  # The exact trusted reference dimension is checked next.
    src = Image.open(path)
    if src.size != (W, H):
        raise SystemExit(f"Expected {W} x {H}; got {src.size}")
    src.load()
    target.mkdir(parents=True, exist_ok=True)
    size = SIZE + 2 * PAD
    def export(cell):
        y, x = divmod(cell, COLS)
        a, b = x * SIZE - PAD, y * SIZE - PAD
        # Include actual neighboring pixels. Longitude wraps; latitude clamps.
        left, top, right, bottom = max(a, 0), max(b, 0), min(a + size, W), min(b + size, H)
        tile = Image.new('RGB', (size, size))
        tile.paste(src.crop((left, top, right, bottom)), (left - a, top - b))
        if a < 0:
            tile.paste(src.crop((W + a, top, W, bottom)), (0, top - b))
        if a + size > W:
            tile.paste(src.crop((0, top, a + size - W, bottom)), (W - a, top - b))
        if b < 0:
            tile.paste(tile.crop((0, -b, size, -b + 1)).resize((size, -b)), (0, 0))
        if b + size > H:
            trailing = b + size - H
            tile.paste(tile.crop((0, H - b - 1, size, H - b)).resize((size, trailing)), (0, H - b))
        target_file = target / f'{cell:03}.webp'
        tile.save(target_file, 'WEBP', quality=quality, method=4, exact=True)
        return target_file.stat().st_size
    with ThreadPoolExecutor(max_workers=4) as pool:
        count = sum(pool.map(export, range(COLS * ROWS)))
    return count

if __name__ == '__main__':
    p = ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('--target', type=Path, default=ROOT / 'site' / 'assets' / 'detail')
    args = p.parse_args()
    print(f"{COLS * ROWS} tiles, {split(args.source, args.target):,} bytes")
