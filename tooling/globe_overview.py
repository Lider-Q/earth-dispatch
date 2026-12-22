"""Build the small first-paint globe texture from the checked-in NASA source."""
from PIL import Image
from .dispatch import ROOT


def main():
    assets = ROOT / "site" / "assets"
    with Image.open(assets / "blue-marble.jpg") as source:
        globe = source.convert("RGB").resize((1152, 576), Image.Resampling.LANCZOS)
        globe.save(assets / "globe-overview.webp", format="WebP", quality=66, method=6)


if __name__ == "__main__":
    main()
