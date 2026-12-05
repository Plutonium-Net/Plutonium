from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = BASE / "Inter_24pt-Bold.ttf"
OUT = BASE / "site/ascii.png"

# 2x sheet: 16px cells. FontRenderer was patched to read the real texture size,
# so each glyph is rasterised at 18px and drawn at 8 GUI px, keeping Inter's
# antialiased curves instead of an 8px block grid.
CELL = 16
SIZE = 18
BASELINE = 13      # caps fill rows 0-12, leaving room for descenders
X_SCALE = 1.0

sheet = Image.new("RGBA", (16 * CELL, 16 * CELL), (0, 0, 0, 0))
font = ImageFont.truetype(str(SRC), SIZE)

for code in range(32, 256):
    if code == 127:
        continue
    ch = chr(code)

    tmp = Image.new("RGBA", (64, 48), (0, 0, 0, 0))
    ImageDraw.Draw(tmp).text((16, 26), ch, font=font, fill=(255, 255, 255, 255), anchor="ls")
    bbox = tmp.getbbox()
    if not bbox:
        continue
    glyph = tmp.crop(bbox)

    if glyph.width * X_SCALE > CELL:
        glyph = glyph.resize((CELL, glyph.height), Image.LANCZOS)
    elif X_SCALE != 1.0:
        glyph = glyph.resize((max(1, int(glyph.width * X_SCALE)), glyph.height), Image.LANCZOS)

    cap_h = 26 - bbox[1]
    cell_x = (code % 16) * CELL
    cell_y = (code // 16) * CELL
    y = cell_y + BASELINE - cap_h

    top = max(0, cell_y - y)
    bottom = min(glyph.height, CELL - (y - cell_y) + top)
    if bottom <= top:
        continue
    sheet.alpha_composite(glyph.crop((0, top, glyph.width, bottom)), (cell_x, y + top))

sheet.save(OUT)
print("font sheet", sheet.size, OUT.stat().st_size)
