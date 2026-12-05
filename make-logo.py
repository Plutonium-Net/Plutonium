from pathlib import Path
from PIL import Image

BASE = Path(__file__).resolve().parent
src = Image.open(BASE / "site/pluto-logo.webp").convert("RGB")
w, h = src.size
px = src.load()

# The artwork is a light logo on a baked-in black background; key the black
# out so the game's panorama shows through when the image is overlaid.
alpha = Image.new("L", (w, h))
ap = alpha.load()
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        lum = max(r, g, b)
        ap[x, y] = 0 if lum <= 12 else min(255, (lum - 12) * 9)

out = src.convert("RGBA")
out.putalpha(alpha)

bbox = out.getbbox()
out = out.crop(bbox)

# Keep it crisp but reasonable to ship over the wire.
if out.width > 1600:
    out = out.resize((1600, round(out.height * 1600 / out.width)), Image.LANCZOS)

out.save(BASE / "site/pluto-logo.png", optimize=True)
print("logo", out.size, "bbox", bbox)
