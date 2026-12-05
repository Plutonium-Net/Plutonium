"""Packs the client asset EPK without desktopRuntime/CompileEPK.jar.

The repo's CompileEPK scripts shell out to desktopRuntime/CompileEPK.jar, which
is not included here (it is a gitignored build artifact upstream). The format is
the same Eagler EPK v2.0 layout that src/teavm/.../EPKLoader.java reads and that
make-theme-epk.py already writes for pluto.epk.

  desktopRuntime/resources  ->  site/assets.epk  (+ javascript/assets.epk)
  resourcepacks/*.zip       ->  site/packs.epk   (built-in, always on)
  site/pluto_*.png, ascii.png, pluto_language.png -> site/pluto.epk

Usage: python compile-epk.py
"""

from pathlib import Path
import gzip
import struct
import time
import zipfile
import zlib

BASE = Path(__file__).resolve().parent
RESOURCES = BASE / "desktopRuntime" / "resources"
PACKS = BASE / "resourcepacks"
SITE = BASE / "site"
JAVASCRIPT = BASE / "javascript"

FILE_TYPE = b"epk/resources"


def head_block(name: bytes, value: bytes) -> bytes:
    return b"HEAD" + bytes([len(name)]) + name + struct.pack(">i", len(value)) + value + b">"


def file_block(name: bytes, data: bytes) -> bytes:
    return (b"FILE" + bytes([len(name)]) + name
            + struct.pack(">i", len(data) + 5)
            + struct.pack(">I", zlib.crc32(data) & 0xFFFFFFFF)
            + data + b":>")


def write_epk(path: Path, epk_name: str, comment: str, files, compress: bool) -> int:
    body = bytearray()
    body += head_block(b"file-type", FILE_TYPE)
    count = 1
    for name, data in files:
        body += file_block(name, data)
        count += 1
    body += b"END$"

    if compress:
        payload = gzip.compress(bytes(body), 9)
        compression = b"G"
    else:
        payload = bytes(body)
        compression = b"0"

    out = bytearray()
    out += b"EAGPKG$$" + b"\x06ver2.0"
    name_bytes = (epk_name + ".epk").encode("utf-8")
    out += bytes([len(name_bytes)]) + name_bytes
    comment_bytes = comment.encode("utf-8")
    out += struct.pack(">H", len(comment_bytes)) + comment_bytes
    out += struct.pack(">q", int(time.time() * 1000))
    out += struct.pack(">I", count)
    out += compression
    out += payload
    out += b":::YEE:>"

    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(out)
    print(f"{path.relative_to(BASE)}: {len(out)} bytes, {count} entries, "
          f"{'gzip' if compress else 'stored'}")
    return len(out)


def read_epk(path: Path):
    """Re-reads an EPK the way EPKLoader.loadEPK does, for self-checking."""
    raw = path.read_bytes()
    if raw[:8] != b"EAGPKG$$":
        raise SystemExit(f"{path}: bad magic")
    if raw[-8:] != b":::YEE:>":
        raise SystemExit(f"{path}: missing EOF code")
    is_ = memoryview(raw)[:-8]
    pos = 8
    vlen = is_[pos]
    pos += 1
    version = bytes(is_[pos:pos + vlen]).decode("ascii")
    pos += vlen
    pos += 1 + is_[pos]  # filename
    pos += 2 + struct.unpack_from(">H", is_, pos)[0]  # comment
    pos += 8  # millis
    count = struct.unpack_from(">I", is_, pos)[0]
    pos += 4
    compression = bytes(is_[pos:pos + 1])
    pos += 1
    if not version.startswith("ver2."):
        raise SystemExit(f"{path}: bad version {version}")
    if compression == b"G":
        stream = gzip.decompress(bytes(is_[pos:]))
    elif compression == b"0":
        stream = bytes(is_[pos:])
    else:
        raise SystemExit(f"{path}: bad compression {compression!r}")

    off = 0
    names = []
    for i in range(count):
        kind = stream[off:off + 4]
        off += 4
        nlen = stream[off]
        off += 1
        name = stream[off:off + nlen].decode("utf-8")
        off += nlen
        blen = struct.unpack_from(">i", stream, off)[0]
        off += 4
        if kind == b"FILE":
            crc = struct.unpack_from(">I", stream, off)[0]
            off += 4
            data = stream[off:off + blen - 5]
            off += blen - 5
            if blen > 5 and crc != (zlib.crc32(data) & 0xFFFFFFFF):
                raise SystemExit(f"{path}: checksum mismatch on {name}")
            if stream[off:off + 1] != b":":
                raise SystemExit(f"{path}: entry {name} truncated")
            off += 1
            names.append(name)
        else:
            value = stream[off:off + blen]
            off += blen
            if i == 0 and (name != "file-type" or value != FILE_TYPE):
                raise SystemExit(f"{path}: first block is not {FILE_TYPE!r}")
        if stream[off:off + 1] != b">":
            raise SystemExit(f"{path}: block {name} truncated")
        off += 1
    if stream[off:off + 4] != b"END$":
        raise SystemExit(f"{path}: missing END$ object")
    print(f"  verified {path.relative_to(BASE)}: {len(names)} files, "
          f"{len(raw)} bytes, first={names[0] if names else '-'}")
    return names


def pack_assets():
    if not RESOURCES.is_dir():
        raise SystemExit(f"missing asset source directory: {RESOURCES}")
    files = []
    for f in sorted(RESOURCES.rglob("*")):
        if not f.is_file() or f.suffix.lower() == ".epk":
            continue
        rel = f.relative_to(RESOURCES).as_posix()
        if len(rel.encode("utf-8")) > 255:
            raise SystemExit(f"path too long for EPK entry: {rel}")
        files.append((rel.encode("utf-8"), f.read_bytes()))
    if not files:
        raise SystemExit(f"no files found under {RESOURCES}")
    comment = "\n\n #  Eagler EPK v2.0 - Pluto Client assets\n\n"
    write_epk(SITE / "assets.epk", "assets", comment, files, compress=True)
    # The CompileEPK scripts write into javascript/, keep that working too.
    write_epk(JAVASCRIPT / "assets.epk", "assets", comment, files, compress=True)
    read_epk(SITE / "assets.epk")
    read_epk(JAVASCRIPT / "assets.epk")


def pack_texture_packs():
    """Bakes texture packs into one EPK so they apply from boot with no import.

    Entries are the pack's own assets/minecraft/** paths, so they land in the
    same lookup the vanilla assets use. OptiFine's mcpatcher/ is skipped (the
    client never reads it). Later packs override earlier ones.
    """
    zips = sorted(PACKS.glob("*.zip")) if PACKS.is_dir() else []
    if not zips:
        print("resourcepacks/: no .zip files, skipping packs.epk")
        return
    merged = {}
    for z in zips:
        count = 0
        with zipfile.ZipFile(z) as zf:
            for info in zf.infolist():
                name = info.filename
                if info.is_dir() or not name.startswith("assets/minecraft/"):
                    continue
                if "/mcpatcher/" in name:
                    continue
                if len(name.encode("utf-8")) > 255:
                    raise SystemExit(f"path too long for EPK entry: {name}")
                merged[name.encode("utf-8")] = zf.read(info)
                count += 1
        print(f"resourcepacks/{z.name}: {count} entries")
    if not merged:
        print("resourcepacks/: no assets/minecraft entries, skipping packs.epk")
        return
    files = sorted(merged.items())
    comment = "\n\n #  Eagler EPK v2.0 - built-in texture packs\n\n"
    write_epk(SITE / "packs.epk", "packs", comment, files, compress=True)
    read_epk(SITE / "packs.epk")


def pack_theme():
    entries = [
        ("assets/minecraft/textures/gui/title/pluto_dark.png", SITE / "pluto_dark.png"),
        ("assets/minecraft/textures/gui/title/pluto_light.png", SITE / "pluto_light.png"),
        ("assets/minecraft/textures/gui/pluto/language.png", SITE / "pluto_language.png"),
        ("assets/minecraft/textures/font/ascii.png", SITE / "ascii.png"),
    ]
    files = []
    for name, src in entries:
        if not src.is_file():
            raise SystemExit(f"missing theme asset: {src}")
        files.append((name.encode("utf-8"), src.read_bytes()))
    comment = "\n\n #  Pluto Client theme backgrounds\n\n"
    write_epk(SITE / "pluto.epk", "pluto", comment, files, compress=False)
    read_epk(SITE / "pluto.epk")


if __name__ == "__main__":
    pack_assets()
    pack_texture_packs()
    pack_theme()
