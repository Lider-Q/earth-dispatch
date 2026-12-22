"""Generate the bundled 2048px Web Mercator overview from NASA's Blue Marble texture."""
from pathlib import Path
from math import atan, sinh, pi

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "site" / "assets"
EDGE = 2048


def main():
    with Image.open(ASSETS / "blue-marble.jpg") as src:
        result = Image.new("RGB", (EDGE, EDGE))
        def source_y(y):
            return (.5 - atan(sinh((.5 - y / EDGE) * 2 * pi)) / pi) * src.height
        for y in range(0, EDGE, 4):
            band = src.transform((EDGE, 4), Image.Transform.EXTENT,
                                 (0, source_y(y), src.width, source_y(y + 4)),
                                 resample=Image.Resampling.BICUBIC)
            result.paste(band, (0, y))
        result.save(ASSETS / "flat-blue-marble.webp", quality=65, method=6, format="WebP")


if __name__ == "__main__":
    main()
