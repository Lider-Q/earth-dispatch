"""Build the small first-paint globe texture from the checked-in NASA source."""
from math import asin, atan2, cos, pi, sin, sqrt

from PIL import Image
from .dispatch import ROOT



def first_frame(source, destination, size=768):
    """A real NASA first look, aligned to the fixed (104 E, 26 N) start camera."""
    source = source.convert("RGB")
    width, height = source.size
    rgb = source.load()
    frame = Image.new("RGBA", (size, size))
    output = frame.load()
    s, c = sin(26*pi/180), cos(26*pi/180)
    radius = size/2
    for y in range(size):
        v = (radius-y-.5)/radius
        for x in range(size):
            u = (x+.5-radius)/radius
            d = u*u+v*v
            if d>=1:
                continue
            w = sqrt(1-d)
            longitude = (.5+104/360+atan2(u,w*c-v*s)/(2*pi))%1
            latitude = .5-asin(max(-1,min(1,v*c+w*s)))/pi
            r,g,b = rgb[min(width-1,int(longitude*width)),min(height-1,int(latitude*height))]
            solar = max(0,-.53*u+.59*v+.65*w)
            light = .41+.73*solar
            rim = (1-w)**3*(.33+.80*solar)
            gloss = max(0,-.15*u+.32*v+.936*w)**32*.11 if b-r>19 else 0
            channels = (r*light+14*rim+8*gloss, g*light+97*rim+70*gloss+4,
                        b*light+160*rim+130*gloss+10)
            alpha=round(255*max(0,min(1,(1-sqrt(d))*radius+.2)))
            output[x,y]=(*[round(min(255,a)) for a in channels],alpha)
    frame.save(destination,format="WebP",quality=72,method=6)

def main():
    assets = ROOT / "site" / "assets"
    with Image.open(assets / "blue-marble.jpg") as source:
        globe = source.convert("RGB").resize((1152, 576), Image.Resampling.LANCZOS)
        globe.save(assets / "globe-overview.webp", format="WebP", quality=66, method=6)
        first_frame(source, assets / "globe-first.webp")


if __name__ == "__main__":
    main()
