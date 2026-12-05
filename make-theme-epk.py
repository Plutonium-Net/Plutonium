from pathlib import Path
from PIL import Image
import struct, zlib, time

BASE = Path(__file__).resolve().parent
SITE = BASE / "site"

def load(name, attachment, size=(1600, 900)):
    """Rebuilds the artwork from its original attachment when it is present,
    otherwise reuses the committed PNG so a fresh clone still packs the EPK."""
    dst = SITE / name
    for root in (BASE, BASE.parent):
        src = root / ".cloud-attachments" / attachment
        if src.is_file():
            im = Image.open(src).convert("RGB")
            if im.size != size:
                im = im.resize(size, Image.LANCZOS)
            im.save(dst, optimize=True)
            print(dst, im.size, dst.stat().st_size)
            return dst.read_bytes()
    print(dst, "using committed artwork", dst.stat().st_size)
    return dst.read_bytes()

dark = load("pluto_dark.png", "58e7e7952919879d6ddb536a460eb8995fa3a78b74a6ccc6ad37039852678b6d.webp")
light = load("pluto_light.png", "1ad260bb94cf350a30b62868c1147600989b79bfe8903c14749437a4c84a2185.webp")

# Minimal Eagler EPK v2.0 writer (uncompressed), matching EPKCompiler's layout.
out = bytearray()
out += b"EAGPKG$$" + b"\x06ver2.0"
name = b"pluto.epk"
out += bytes([len(name)]) + name
comment = b"\n\n #  Pluto Client theme backgrounds\n\n"
out += struct.pack(">H", len(comment)) + comment
out += struct.pack(">q", int(time.time() * 1000))
count_at = len(out)
out += b"\xff\xff\xff\xff"          # file count, patched below
out += b"0"                          # compression: none

def entry(kind, fname, data, file_entry=True):
    global count
    out.extend(kind)
    out.extend(bytes([len(fname)]) + fname)
    if file_entry:
        out.extend(struct.pack(">i", len(data) + 5))
        out.extend(struct.pack(">I", zlib.crc32(data) & 0xFFFFFFFF))
        out.extend(data)
        out.extend(b":>")
    else:
        # HEAD blocks store the plain value length; the reader consumes the
        # trailing '>' itself.
        out.extend(struct.pack(">i", len(data)))
        out.extend(data)
        out.extend(b">")
    count += 1

count = 0
entry(b"HEAD", b"file-type", b"epk/resources", file_entry=False)
entry(b"FILE", b"assets/minecraft/textures/gui/title/pluto_dark.png", dark)
entry(b"FILE", b"assets/minecraft/textures/gui/title/pluto_light.png", light)

# Speech-bubble globe cut out of widgets.png with a transparent background, so
# the main menu's language button can wear the normal pill face.
entry(b"FILE", b"assets/minecraft/textures/gui/pluto/language.png",
      (SITE / "pluto_language.png").read_bytes())

# Custom UI font: overrides the vanilla sheet because pluto.epk loads after
# assets.epk, so this entry wins.
ascii_sheet = (SITE / "ascii.png").read_bytes()
entry(b"FILE", b"assets/minecraft/textures/font/ascii.png", ascii_sheet)
out += b"END$"
out += b":::YEE:>"
struct.pack_into(">I", out, count_at, count)

(SITE / "pluto.epk").write_bytes(out)
print("pluto.epk", len(out), "entries", count)
