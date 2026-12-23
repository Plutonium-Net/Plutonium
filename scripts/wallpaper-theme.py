#!/usr/bin/env python3
"""wallpaper-theme.py - generate a Plutonium colour scheme from every wallpaper.

This script looks at a wallpaper image and builds a five-colour theme for
Plutonium (the same shape as the schemes in src/lib/scheme.ts and the
[data-scheme] blocks in src/styles/tokens.css):

    swatches = [background, surface-container, surface-high, primary, tertiary]

From those colours it also builds the full set of Material 3 style colour
roles (on-surface, primary-container, outline, error, ...) with OKLCH tone
mapping, picks accent colours from the image's own palette (not random), and
checks WCAG contrast for every text/background pair.

How it works:
  1. Load an image from a Wallhaven id / page URL, any image URL, or a file.
  2. Downscale it and sample pixels, weighting the centre a little higher.
  3. Convert every pixel to OKLab (a perceptual colour space).
  4. Quantize pixels into a weighted histogram, then run weighted k-means++
     (deterministic seed) to find the dominant colour clusters.
  5. Score the clusters to choose the primary accent, a calmer secondary and
     a distinct tertiary accent. If the image has no good accent, one is
     synthesized from the dominant hue.
  6. Build dark tinted surfaces from the dominant hue and expand all colours
     into the Plutonium CSS variables with gamut clamping and contrast fixes.
  7. Write a CSS file with [data-scheme='wp-...'] blocks, a JSON file, and
     optionally a small HTML preview page.

Examples:
  python scripts/wallpaper-theme.py 6l7zpl
  python scripts/wallpaper-theme.py https://wallhaven.cc/w/xew21l --full
  python scripts/wallpaper-theme.py wallpaper.jpg
  python scripts/wallpaper-theme.py --list ids.txt --limit 50 --demo out.html

Only needs Python 3.9+ and Pillow (PIL).
"""

from __future__ import annotations

import argparse
import colorsys
import concurrent.futures
import hashlib
import io
import json
import math
import os
import random
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Iterable

try:
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover
    print('Pillow is required: pip install pillow', file=sys.stderr)
    sys.exit(1)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
DEFAULT_OUT_DIR = os.path.join(REPO_ROOT, 'wallpaper-engine-clone', 'themes')
CACHE_DIR = os.path.join(tempfile.gettempdir(), 'plutonium-wallpaper-theme-cache')
USER_AGENT = 'PlutoniumWallpaperTheme/1.0'

# ---------------------------------------------------------------------------
# Colour math: sRGB <-> linear <-> OKLab <-> OKLCH, WCAG contrast
# ---------------------------------------------------------------------------


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return low if value < low else high if value > high else value


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    value = value.strip().lstrip('#')
    if len(value) == 3:
        value = ''.join(ch * 2 for ch in value)
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def rgb_to_hex(rgb: Iterable[float]) -> str:
    r, g, b = (int(round(clamp(v / 255.0) * 255)) for v in rgb)
    return f'#{r:02x}{g:02x}{b:02x}'


def srgb_channel_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_channel_to_srgb(c: float) -> float:
    c = clamp(c)
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def rgb_to_linear(r: float, g: float, b: float) -> tuple[float, float, float]:
    return (
        srgb_channel_to_linear(r / 255.0),
        srgb_channel_to_linear(g / 255.0),
        srgb_channel_to_linear(b / 255.0),
    )


def rgb_to_oklab(r: float, g: float, b: float) -> tuple[float, float, float]:
    lr, lg, lb = rgb_to_linear(r, g, b)
    l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
    m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
    s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb
    l_, m_, s_ = (math.copysign(abs(v) ** (1 / 3), v) for v in (l, m, s))
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    b_ = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    return L, a, b_


def oklab_to_linear(L: float, a: float, b: float) -> tuple[float, float, float]:
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    b_ = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return r, g, b_


def oklab_to_rgb(L: float, a: float, b: float) -> tuple[float, float, float]:
    lr, lg, lb = oklab_to_linear(L, a, b)
    return (
        linear_channel_to_srgb(lr) * 255.0,
        linear_channel_to_srgb(lg) * 255.0,
        linear_channel_to_srgb(lb) * 255.0,
    )


def oklab_to_hex(L: float, a: float, b: float) -> str:
    return rgb_to_hex(oklab_to_rgb(L, a, b))


def oklch_to_oklab(L: float, C: float, H: float) -> tuple[float, float, float]:
    rad = math.radians(H)
    return L, C * math.cos(rad), C * math.sin(rad)


def in_gamut(rgb: tuple[float, float, float], eps: float = 1e-4) -> bool:
    return all(-eps <= c <= 1.0 + eps for c in rgb)


def oklch_to_hex(L: float, C: float, H: float) -> str:
    """OKLCH -> hex, reducing chroma until the colour fits in sRGB."""
    C = max(0.0, C)
    L = clamp(L, 0.0, 1.0)
    rgb = oklab_to_linear(*oklch_to_oklab(L, C, H))
    if not in_gamut(rgb):
        low, high = 0.0, C
        for _ in range(28):
            mid = (low + high) / 2
            if in_gamut(oklab_to_linear(*oklch_to_oklab(L, mid, H))):
                low = mid
            else:
                high = mid
        C = low
    return oklab_to_hex(*oklch_to_oklab(L, C, H))


def oklch_from_hex(value: str) -> tuple[float, float, float]:
    L, a, b = rgb_to_oklab(*hex_to_rgb(value))
    return L, math.hypot(a, b), math.degrees(math.atan2(b, a)) % 360


def rel_luminance(value: str) -> float:
    r, g, b = hex_to_rgb(value)
    lr, lg, lb = rgb_to_linear(r, g, b)
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb


def contrast_ratio(fg: str, bg: str) -> float:
    a, b = rel_luminance(fg), rel_luminance(bg)
    high, low = max(a, b), min(a, b)
    return (high + 0.05) / (low + 0.05)


def ensure_contrast(fg: str, bg: str, target: float, lighten: bool) -> tuple[str, float]:
    """Nudge a foreground colour's lightness until it reaches the target ratio."""
    ratio = contrast_ratio(fg, bg)
    if ratio >= target:
        return fg, ratio
    L, C, H = oklch_from_hex(fg)
    low, high = (L, 1.0) if lighten else (0.0, L)
    best = fg
    for _ in range(24):
        mid = (low + high) / 2
        candidate = oklch_to_hex(mid, C, H)
        if contrast_ratio(candidate, bg) >= target:
            best = candidate
            if lighten:
                high = mid
            else:
                low = mid
        else:
            if lighten:
                low = mid
            else:
                high = mid
    return best, contrast_ratio(best, bg)


def hue_distance(a: float, b: float) -> float:
    d = abs(a - b) % 360
    return min(d, 360 - d)


def circular_mean(entries: list[tuple[float, float]]) -> float:
    """entries: (hue_deg, weight) -> weighted circular mean hue."""
    x = sum(w * math.cos(math.radians(h)) for h, w in entries)
    y = sum(w * math.sin(math.radians(h)) for h, w in entries)
    if abs(x) < 1e-9 and abs(y) < 1e-9:
        return 0.0
    return math.degrees(math.atan2(y, x)) % 360


HUE_NAMES = [
    (12, 'Crimson'), (28, 'Red'), (50, 'Orange'), (70, 'Gold'), (95, 'Lime'),
    (125, 'Green'), (150, 'Mint'), (175, 'Teal'), (200, 'Cyan'), (230, 'Azure'),
    (260, 'Blue'), (290, 'Indigo'), (320, 'Violet'), (345, 'Rose'), (360, 'Crimson'),
]


def hue_name(hue: float) -> str:
    hue = hue % 360
    best = min(HUE_NAMES, key=lambda pair: hue_distance(pair[0], hue))
    return best[1]


# ---------------------------------------------------------------------------
# Image loading (Wallhaven id / URL / file) with a small disk cache
# ---------------------------------------------------------------------------


@dataclass
class Source:
    label: str          # short id used in the scheme name (wp-<label>)
    origin: str         # original argument
    url: str = ''
    path: str = ''
    title: str = ''
    tags: list[str] = field(default_factory=list)


def http_get(url: str, timeout: float = 20.0) -> tuple[bytes, str]:
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read(), response.headers.get('Content-Type', '')


def download_cached(url: str) -> str:
    os.makedirs(CACHE_DIR, exist_ok=True)
    name = hashlib.sha1(url.encode('utf-8')).hexdigest()
    for ext in ('.img', '.jpg', '.png', '.webp'):
        candidate = os.path.join(CACHE_DIR, name + ext)
        if os.path.exists(candidate) and os.path.getsize(candidate) > 0:
            return candidate
    data, ctype = http_get(url)
    ext = '.jpg'
    if 'png' in ctype:
        ext = '.png'
    elif 'webp' in ctype:
        ext = '.webp'
    target = os.path.join(CACHE_DIR, name + ext)
    with open(target, 'wb') as fh:
        fh.write(data)
    return target


def wallhaven_info(wh_id: str) -> dict:
    api = 'https://wallhaven.cc/api/v1/w/' + urllib.parse.quote(wh_id)
    cache_file = os.path.join(CACHE_DIR, 'meta-' + wh_id + '.json')
    try:
        if os.path.exists(cache_file) and time.time() - os.path.getmtime(cache_file) < 6 * 3600:
            with open(cache_file, 'r', encoding='utf-8') as fh:
                return json.load(fh)
    except Exception:
        pass
    raw, _ = http_get(api)
    data = json.loads(raw.decode('utf-8')).get('data', {})
    info = {
        'id': wh_id,
        'thumb': (data.get('thumbs') or {}).get('large') or (data.get('thumbs') or {}).get('original') or '',
        'full': data.get('path') or '',
        'tags': [t.get('name', '') for t in (data.get('tags') or []) if t.get('name')],
        'resolution': data.get('resolution', ''),
    }
    try:
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(cache_file, 'w', encoding='utf-8') as fh:
            json.dump(info, fh)
    except Exception:
        pass
    return info


WALLHAVEN_ID = re.compile(r'^[a-z0-9]{6}$', re.IGNORECASE)
WALLHAVEN_PAGE = re.compile(r'wallhaven\.cc/w/([a-z0-9]{6})', re.IGNORECASE)


def resolve_source(value: str, use_full: bool = False) -> Source:
    value = value.strip()
    if os.path.isfile(value):
        stem = re.sub(r'[^a-z0-9]+', '-', os.path.splitext(os.path.basename(value))[0].lower()).strip('-')[:24] or 'image'
        return Source(label=stem, origin=value, path=value)
    match = WALLHAVEN_PAGE.search(value)
    wh_id = match.group(1).lower() if match else (value.lower() if WALLHAVEN_ID.match(value) else '')
    if wh_id:
        info = wallhaven_info(wh_id)
        url = info['full'] if use_full else (info['thumb'] or info['full'])
        if not url:
            raise RuntimeError(f'No image URL for Wallhaven wallpaper {wh_id}')
        title = ', '.join(info['tags'][:2]).title() if info['tags'] else wh_id
        return Source(label=wh_id, origin=value, url=url, title=title, tags=info['tags'][:6])
    if value.startswith('http://') or value.startswith('https://'):
        path_part = urllib.parse.urlparse(value).path.lower()
        if path_part.endswith(('.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif')):
            digest = hashlib.sha1(value.encode('utf-8')).hexdigest()[:8]
            return Source(label='img-' + digest, origin=value, url=value)
        raise RuntimeError(f'Unsupported URL (not a Wallhaven page or image): {value}')
    raise RuntimeError(f'Cannot resolve source: {value}')


def load_rgb(source: Source) -> Image.Image:
    path = source.path or download_cached(source.url)
    with Image.open(path) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode in ('RGBA', 'LA', 'P'):
            rgba = img.convert('RGBA')
            backdrop = Image.new('RGB', rgba.size, (0, 0, 0))
            backdrop.paste(rgba, mask=rgba.split()[-1])
            img = backdrop
        else:
            img = img.convert('RGB')
        img.thumbnail((180, 180), Image.Resampling.LANCZOS)
        return img.copy()


# ---------------------------------------------------------------------------
# Palette extraction: centre-weighted OKLab histogram + weighted k-means++
# ---------------------------------------------------------------------------


@dataclass
class Cluster:
    L: float
    a: float
    b: float
    weight: float = 0.0

    @property
    def chroma(self) -> float:
        return math.hypot(self.a, self.b)

    @property
    def hue(self) -> float:
        return math.degrees(math.atan2(self.b, self.a)) % 360

    @property
    def hex(self) -> str:
        return oklab_to_hex(self.L, self.a, self.b)


def sample_pixels(img: Image.Image) -> list[tuple[float, float, float, float]]:
    width, height = img.size
    pixels = img.load()
    step = max(1, int(math.sqrt((width * height) / 9000)))
    samples: list[tuple[float, float, float, float]] = []
    for y in range(0, height, step):
        ny = (y + 0.5) / height
        for x in range(0, width, step):
            nx = (x + 0.5) / width
            r, g, b = pixels[x, y]
            L, a, b_ = rgb_to_oklab(r, g, b)
            # Slight centre bias: subjects usually sit in the middle.
            dist2 = (nx - 0.5) ** 2 + (ny - 0.5) ** 2
            centre = 1.0 + 0.55 * math.exp(-dist2 / (2 * 0.34 ** 2))
            samples.append((L, a, b_, centre))
    return samples


def kmeans(samples: list[tuple[float, float, float, float]], seed: int, k: int = 9, iterations: int = 28) -> list[Cluster]:
    points = [(L, a, b) for L, a, b, _ in samples]
    weights = [w for _, _, _, w in samples]
    rng = random.Random(seed)
    n = len(points)
    if n == 0:
        return []
    # Weighted k-means++ seeding.
    centres: list[tuple[float, float, float]] = []
    total_w = sum(weights)
    pick = rng.random() * total_w
    acc = 0.0
    for i, w in enumerate(weights):
        acc += w
        if acc >= pick:
            centres.append(points[i])
            break
    if not centres:
        centres.append(points[0])
    while len(centres) < k:
        distances = []
        for p in points:
            best = min((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2 for c in centres)
            distances.append(best)
        total = sum(d * w for d, w in zip(distances, weights))
        if total <= 1e-12:
            break
        pick = rng.random() * total
        acc = 0.0
        for i, (d, w) in enumerate(zip(distances, weights)):
            acc += d * w
            if acc >= pick:
                centres.append(points[i])
                break
    # Lloyd iterations.
    sums: list[list[float]] = []
    for _ in range(iterations):
        sums = [[0.0, 0.0, 0.0, 0.0] for _ in centres]
        for p, w in zip(points, weights):
            best_i, best_d = 0, 1e9
            for i, c in enumerate(centres):
                d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2
                if d < best_d:
                    best_i, best_d = i, d
            sums[best_i][0] += p[0] * w
            sums[best_i][1] += p[1] * w
            sums[best_i][2] += p[2] * w
            sums[best_i][3] += w
        moved = False
        for i, entry in enumerate(sums):
            if entry[3] > 1e-9:
                cx, cy, cz = entry[0] / entry[3], entry[1] / entry[3], entry[2] / entry[3]
                if abs(cx - centres[i][0]) + abs(cy - centres[i][1]) + abs(cz - centres[i][2]) > 1e-5:
                    moved = True
                centres[i] = (cx, cy, cz)
        if not moved:
            break
    clusters = [Cluster(c[0], c[1], c[2], sums[i][3] / total_w) for i, c in enumerate(centres) if sums[i][3] > 0]
    # Merge clusters that are visually the same colour (Euclid distance in OKLab).
    clusters.sort(key=lambda c: c.weight, reverse=True)
    merged: list[Cluster] = []
    for c in clusters:
        for m in merged:
            if math.dist((c.L, c.a, c.b), (m.L, m.a, m.b)) < 0.055:
                total = m.weight + c.weight
                if total > 0:
                    m.L = (m.L * m.weight + c.L * c.weight) / total
                    m.a = (m.a * m.weight + c.a * c.weight) / total
                    m.b = (m.b * m.weight + c.b * c.weight) / total
                    m.weight = total
                break
        else:
            merged.append(Cluster(c.L, c.a, c.b, c.weight))
    merged.sort(key=lambda c: c.weight, reverse=True)
    return merged


# ---------------------------------------------------------------------------
# Theme generation
# ---------------------------------------------------------------------------


@dataclass
class Seeds:
    primary_h: float
    primary_c: float
    secondary_h: float
    secondary_c: float
    tertiary_h: float
    tertiary_c: float
    tint_h: float
    dominant_h: float
    primary_l: float = 0.70
    secondary_l: float = 0.78
    tertiary_l: float = 0.80
    source: str = 'image'    # 'image' when picked from clusters, 'synth' when built


def choose_seeds(clusters: list[Cluster]) -> Seeds:
    # Tint hue: the overall colour of the picture, from clusters that are
    # clearly colourful. Near-grey clusters are left out, so a black/grey/red
    # picture keeps a red tint and does not drift towards brown or yellow.
    coloured = [(c.hue, c.weight * c.chroma) for c in clusters if c.chroma > 0.06 and 0.15 < c.L < 0.92]
    tint_h = circular_mean(coloured) if coloured else 220.0

    # Primary: the most vivid colour with a real presence. Chroma matters
    # much more than brightness, so a strong red gives a red primary (not a
    # pale pink one) and dull warm greys never win as primary.
    def primary_score(c: Cluster) -> float:
        if c.L < 0.30 or c.L > 0.92 or c.chroma < 0.06:
            return -1.0
        lightness_fit = 1.0 - abs(c.L - 0.62) / 0.45
        presence = min(c.weight, 0.32) * 1.8
        return c.chroma * 3.4 + presence + lightness_fit * 0.25

    primary_candidates = sorted(clusters, key=primary_score, reverse=True)
    best_primary = primary_candidates[0] if primary_candidates and primary_score(primary_candidates[0]) > 0 else None
    if best_primary is not None:
        primary_h = best_primary.hue
        primary_c = clamp(best_primary.chroma, 0.10, 0.20)
        # Keep the primary close to the source colour's lightness, so it
        # stays the same colour family (red stays red, not pink).
        primary_l = clamp(best_primary.L + 0.05, 0.63, 0.76)
    else:
        primary_h = tint_h
        primary_c = 0.12
        primary_l = 0.70

    # Secondary: a calmer partner close to the primary hue, or a soft neutral.
    def secondary_score(c: Cluster) -> float:
        if c is best_primary:
            return -1.0
        if c.chroma < 0.02 or c.L < 0.4:
            return -1.0
        near = 1.0 - hue_distance(c.hue, primary_h) / 180.0
        calm = 1.0 - min(abs(c.chroma - 0.055) / 0.12, 1.0)
        return c.weight * 2.4 + near * 0.8 + calm * 0.5

    second = sorted(clusters, key=secondary_score, reverse=True)
    if second and secondary_score(second[0]) > 0.35:
        secondary_h = second[0].hue
        secondary_c = clamp(second[0].chroma, 0.028, 0.062)
    else:
        secondary_h = primary_h
        secondary_c = clamp(primary_c * 0.42, 0.024, 0.055)
    secondary_l = 0.78

    # Tertiary: a clearly different hue that still appears in the picture.
    def tertiary_score(c: Cluster) -> float:
        if c.L < 0.42 or c.L > 0.93 or c.chroma < 0.04:
            return -1.0
        dist = hue_distance(c.hue, primary_h)
        if dist < 45 or dist > 165:
            return -1.0
        return c.chroma * 2.2 + min(c.weight, 0.25) * 1.8

    third = sorted(clusters, key=tertiary_score, reverse=True)
    if third and tertiary_score(third[0]) > 0:
        tertiary_h = third[0].hue
        tertiary_c = clamp(third[0].chroma, 0.055, 0.125)
    else:
        # Complementary accent: 150 degrees round the hue wheel. For a red
        # primary this gives teal; for blue it gives orange, and so on. This
        # is much nicer than a small rotation, which turns red into yellow.
        tertiary_h = (primary_h + 150.0) % 360
        tertiary_c = clamp(primary_c * 0.62, 0.06, 0.12)
    tertiary_l = 0.80

    return Seeds(
        primary_h=primary_h,
        primary_c=primary_c,
        secondary_h=secondary_h,
        secondary_c=secondary_c,
        tertiary_h=tertiary_h,
        tertiary_c=tertiary_c,
        tint_h=tint_h,
        dominant_h=tint_h,
        primary_l=primary_l,
        secondary_l=secondary_l,
        tertiary_l=tertiary_l,
        source='image' if best_primary is not None else 'synth',
    )


def build_tokens(seeds: Seeds) -> dict[str, str]:
    ph, pc = seeds.primary_h, seeds.primary_c
    sh, sc = seeds.secondary_h, seeds.secondary_c
    th, tc = seeds.tertiary_h, seeds.tertiary_c
    tint_h = seeds.tint_h
    # Keep the surface tint very light: dark surfaces must read as neutral
    # charcoal/slate, not brown. The accent colour carries the wallpaper hue.
    tint = clamp(pc * 0.065, 0.002, 0.011)

    tokens: dict[str, str] = {}
    # Dark surfaces, tinted by the wallpaper's dominant hue. The lightness
    # levels follow the Caelestia scheme in src/styles/tokens.css (OKLab L
    # about .15 for the background up to .34 for the highest surface).
    tokens['bg'] = oklch_to_hex(0.150, tint * 0.9, tint_h)
    tokens['surface-lowest'] = oklch_to_hex(0.138, tint * 0.85, tint_h)
    tokens['surface-low'] = oklch_to_hex(0.186, tint * 0.95, tint_h)
    tokens['surface'] = oklch_to_hex(0.212, tint, tint_h)
    tokens['surface-container'] = oklch_to_hex(0.246, tint * 1.05, tint_h)
    tokens['surface-high'] = oklch_to_hex(0.295, tint * 1.1, tint_h)
    tokens['surface-highest'] = oklch_to_hex(0.340, tint * 1.15, tint_h)

    tokens['on-surface'] = oklch_to_hex(0.915, tint, tint_h)
    tokens['on-surface-variant'] = oklch_to_hex(0.820, tint * 0.8, tint_h)
    tokens['outline'] = oklch_to_hex(0.680, tint * 0.85, tint_h)
    tokens['outline-variant'] = oklch_to_hex(0.450, tint * 0.95, tint_h)

    tokens['primary'] = oklch_to_hex(seeds.primary_l, pc, ph)
    tokens['on-primary'] = oklch_to_hex(0.215, clamp(pc * 0.42, 0.03, 0.07), ph)
    tokens['primary-container'] = oklch_to_hex(0.400, pc * 0.80, ph)
    tokens['on-primary-container'] = oklch_to_hex(0.920, clamp(pc * 0.28, 0.02, 0.05), ph)

    tokens['secondary'] = oklch_to_hex(seeds.secondary_l, sc, sh)
    tokens['on-secondary'] = oklch_to_hex(0.275, clamp(sc * 0.55, 0.02, 0.05), sh)
    tokens['secondary-container'] = oklch_to_hex(0.380, sc * 0.85, sh)
    tokens['on-secondary-container'] = oklch_to_hex(0.930, clamp(sc * 0.28, 0.015, 0.04), sh)

    tokens['tertiary'] = oklch_to_hex(seeds.tertiary_l, tc, th)
    tokens['on-tertiary'] = oklch_to_hex(0.255, clamp(tc * 0.45, 0.025, 0.06), th)
    tokens['tertiary-container'] = oklch_to_hex(0.400, tc * 0.80, th)
    tokens['on-tertiary-container'] = oklch_to_hex(0.920, clamp(tc * 0.25, 0.02, 0.04), th)

    # Error stays a clear red-pink so it is always understood as an error.
    tokens['error'] = oklch_to_hex(0.785, 0.145, 24)
    tokens['on-error'] = oklch_to_hex(0.255, 0.075, 24)
    tokens['error-container'] = oklch_to_hex(0.365, 0.135, 24)
    tokens['on-error-container'] = oklch_to_hex(0.930, 0.045, 24)

    tokens['scrim'] = oklch_to_hex(0.030, 0.0, 0.0)
    tokens['wp-a'] = tokens['primary']
    tokens['wp-b'] = tokens['surface-low']
    tokens['wp-c'] = tokens['tertiary']

    # Contrast repair: nudge any on-* colour until it passes WCAG AA.
    pairs = [
        ('on-surface', 'surface', 7.0, True),
        ('on-surface', 'surface-container', 7.0, True),
        ('on-surface-variant', 'surface', 4.5, True),
        ('on-surface-variant', 'surface-container', 4.5, True),
        ('primary', 'surface', 4.5, True),
        ('primary', 'surface-container', 4.5, True),
        ('secondary', 'surface', 4.5, True),
        ('tertiary', 'surface', 4.5, True),
        ('on-primary', 'primary', 4.5, False),
        ('on-primary-container', 'primary-container', 4.5, True),
        ('on-secondary', 'secondary', 4.5, False),
        ('on-secondary-container', 'secondary-container', 4.5, True),
        ('on-tertiary', 'tertiary', 4.5, False),
        ('on-tertiary-container', 'tertiary-container', 4.5, True),
        ('on-error', 'error', 4.5, False),
        ('on-error-container', 'error-container', 4.5, True),
    ]
    for fg, bg, target, lighten in pairs:
        fixed, _ = ensure_contrast(tokens[fg], tokens[bg], target, lighten)
        tokens[fg] = fixed
    return tokens


def contrast_report(tokens: dict[str, str]) -> dict:
    pairs = [
        ('on-surface', 'surface'), ('on-surface', 'surface-container'),
        ('on-surface-variant', 'surface'), ('on-surface-variant', 'surface-container'),
        ('primary', 'surface'), ('primary', 'surface-container'),
        ('secondary', 'surface'), ('tertiary', 'surface'),
        ('on-primary', 'primary'), ('on-primary-container', 'primary-container'),
        ('on-secondary', 'secondary'), ('on-secondary-container', 'secondary-container'),
        ('on-tertiary', 'tertiary'), ('on-tertiary-container', 'tertiary-container'),
        ('on-error', 'error'), ('on-error-container', 'error-container'),
    ]
    results = {}
    minimum = 99.0
    for fg, bg in pairs:
        ratio = round(contrast_ratio(tokens[fg], tokens[bg]), 2)
        results[f'{fg} on {bg}'] = ratio
        minimum = min(minimum, ratio)
    return {'min': round(minimum, 2), 'passed': minimum >= 4.5, 'pairs': results}


TOKEN_ORDER = [
    'bg', 'surface-lowest', 'surface-low', 'surface', 'surface-container', 'surface-high', 'surface-highest',
    'on-surface', 'on-surface-variant', 'outline', 'outline-variant',
    'primary', 'on-primary', 'primary-container', 'on-primary-container',
    'secondary', 'on-secondary', 'secondary-container', 'on-secondary-container',
    'tertiary', 'on-tertiary', 'tertiary-container', 'on-tertiary-container',
    'error', 'on-error', 'error-container', 'on-error-container',
    'scrim', 'wp-a', 'wp-b', 'wp-c',
]


def theme_name(seeds: Seeds, swatches: list[str]) -> tuple[str, str]:
    L, C, H = oklch_from_hex(swatches[3])
    family = hue_name(H)
    form = 'Dusk' if C > 0.11 else 'Mist' if C > 0.075 else 'Glow'
    name = f'{family} {form}'
    surface_L = oklch_from_hex(swatches[0])[0]
    surface_word = 'obsidian' if surface_L < 0.075 else 'deep slate' if surface_L < 0.11 else 'slate'
    sub = f'{family.lower()} on {surface_word}'
    return name, sub


@dataclass
class Theme:
    id: str
    name: str
    sub: str
    source: Source
    swatches: list[str]
    tokens: dict[str, str]
    analysis: dict
    contrast: dict

    def to_dict(self) -> dict:
        return {
            'id': self.id,
            'scheme': f'wp-{self.id}',
            'name': self.name,
            'sub': self.sub,
            'source': {'origin': self.source.origin, 'url': self.source.url or self.source.path, 'title': self.source.title},
            'swatches': self.swatches,
            'tokens': {key: self.tokens[key] for key in TOKEN_ORDER},
            'analysis': self.analysis,
            'contrast': self.contrast,
        }


def analyse(source: Source, use_full: bool = False) -> Theme:
    img = load_rgb(source)
    samples = sample_pixels(img)
    seed = int(hashlib.sha1((source.label + source.origin).encode('utf-8')).hexdigest()[:8], 16)
    clusters = kmeans(samples, seed)
    seeds = choose_seeds(clusters)
    tokens = build_tokens(seeds)
    swatches = [tokens['bg'], tokens['surface-container'], tokens['surface-high'], tokens['primary'], tokens['tertiary']]
    name, sub = theme_name(seeds, swatches)
    analysis = {
        'pixels_sampled': len(samples),
        'clusters': [
            {'hex': c.hex, 'weight': round(c.weight, 4), 'L': round(c.L, 3), 'C': round(c.chroma, 4), 'H': round(c.hue, 1)}
            for c in clusters[:8]
        ],
        'seeds': {
            'primary': {'H': round(seeds.primary_h, 1), 'C': round(seeds.primary_c, 4), 'from_image': seeds.source == 'image'},
            'secondary': {'H': round(seeds.secondary_h, 1), 'C': round(seeds.secondary_c, 4)},
            'tertiary': {'H': round(seeds.tertiary_h, 1), 'C': round(seeds.tertiary_c, 4)},
            'tint_hue': round(seeds.tint_h, 1),
        },
        'image_size': list(img.size),
    }
    return Theme(
        id=source.label,
        name=name,
        sub=sub,
        source=source,
        swatches=swatches,
        tokens=tokens,
        analysis=analysis,
        contrast=contrast_report(tokens),
    )


# ---------------------------------------------------------------------------
# Output: CSS, JSON, HTML preview
# ---------------------------------------------------------------------------


def css_block(theme: Theme) -> str:
    lines = [
        f"/* {theme.name} - {theme.sub}. From wallpaper: {theme.source.origin} */",
        f"[data-scheme='wp-{theme.id}'] {{",
    ]
    for key in TOKEN_ORDER:
        lines.append(f'  --{key}: {theme.tokens[key]};')
    lines.append('}')
    return '\n'.join(lines)


def write_css(themes: list[Theme], path: str) -> None:
    header = (
        '/* Dynamic themes generated by scripts/wallpaper-theme.py.\n'
        '   Each block matches the colour roles in src/styles/tokens.css, so it\n'
        '   can be appended there and used with <html data-scheme="wp-ID">. */\n\n'
    )
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(header + '\n\n'.join(css_block(theme) for theme in themes) + '\n')


def write_json(themes: list[Theme], path: str) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    payload = {
        'generator': 'scripts/wallpaper-theme.py',
        'generatedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'themeCount': len(themes),
        'themes': [theme.to_dict() for theme in themes],
    }
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=1)


def write_demo(themes: list[Theme], path: str) -> None:
    cards = []
    for theme in themes:
        t = theme.tokens
        image = theme.source.url or ''
        bg = f"background-image:url('{image}');" if image.startswith('http') else ''
        swatch_html = ''.join(
            f'<span class="sw" style="background:{color}" title="{color}"><i>{color}</i></span>' for color in theme.swatches
        )
        bad = '' if theme.contrast['passed'] else ' (contrast warning)'
        cards.append(f"""
  <article class="card" style="background-color:{t['bg']};color:{t['on-surface']}">
    <div class="shot" style="{bg}"></div>
    <div class="body">
      <h2>{theme.name}<small>{theme.sub}</small></h2>
      <div class="ui" style="background:{t['surface-container']};border-color:{t['outline-variant']}">
        <div class="row" style="color:{t['on-surface-variant']}"><b style="color:{t['primary']}">Primary</b> text <span style="color:{t['tertiary']}">tertiary</span></div>
        <div class="row">
          <button style="background:{t['primary']};color:{t['on-primary']}">OK</button>
          <button style="background:{t['secondary-container']};color:{t['on-secondary-container']}">Secondary</button>
          <button style="background:{t['surface-high']};color:{t['on-surface']}">Chip</button>
          <button style="background:{t['error']};color:{t['on-error']}">Error</button>
        </div>
      </div>
      <div class="meta">id: wp-{theme.id} &middot; min contrast {theme.contrast['min']}:1{bad}</div>
      <div class="swatches">{swatch_html}</div>
    </div>
  </article>""")
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Plutonium wallpaper themes</title>
<style>
  body {{ margin: 0; padding: 24px; background: #111; color: #eee; font-family: system-ui, sans-serif; }}
  h1 {{ margin: 0 0 16px; font-size: 18px; }}
  .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }}
  .card {{ border-radius: 16px; overflow: hidden; border: 1px solid #333; display: flex; flex-direction: column; }}
  .shot {{ height: 130px; background-size: cover; background-position: center; background-color: #222; }}
  .body {{ padding: 12px; display: flex; flex-direction: column; gap: 8px; }}
  h2 {{ margin: 0; font-size: 16px; display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }}
  h2 small {{ font-weight: 400; font-size: 11px; opacity: .75; }}
  .ui {{ border: 1px solid; border-radius: 10px; padding: 8px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; }}
  .row {{ display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }}
  button {{ border: 0; border-radius: 999px; padding: 5px 11px; font-size: 11px; font-weight: 600; cursor: default; }}
  .meta {{ font-size: 11px; opacity: .7; }}
  .swatches {{ display: flex; gap: 4px; }}
  .sw {{ flex: 1; height: 30px; border-radius: 7px; display: flex; align-items: flex-end; justify-content: center; border: 1px solid #0004; }}
  .sw i {{ font-style: normal; font-size: 8px; color: #fff; background: #0008; padding: 1px 3px; border-radius: 3px; margin-bottom: 2px; }}
</style>
</head>
<body>
<h1>Plutonium wallpaper themes ({len(themes)})</h1>
<div class="grid">{''.join(cards)}
</div>
</body>
</html>
"""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(html)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description='Generate a 5-colour Plutonium theme from each wallpaper image.',
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument('sources', nargs='*', help='Wallhaven id, Wallhaven page URL, image URL, or local image file')
    parser.add_argument('--list', metavar='FILE', help='text file with one source per line')
    parser.add_argument('--limit', type=int, default=0, help='only process the first N sources')
    parser.add_argument('--full', action='store_true', help='use the full-size Wallhaven image (slower)')
    parser.add_argument('--out-css', default=os.path.join(DEFAULT_OUT_DIR, 'dynamic-themes.css'))
    parser.add_argument('--out-json', default=os.path.join(DEFAULT_OUT_DIR, 'themes.json'))
    parser.add_argument('--demo', default=os.path.join(DEFAULT_OUT_DIR, 'theme-preview.html'), help='HTML preview path')
    parser.add_argument('--no-demo', action='store_true', help='do not write the HTML preview')
    parser.add_argument('--workers', type=int, default=6, help='parallel downloads/analysis (default 6)')
    parser.add_argument('--print', action='store_true', help='print a summary for each theme')
    args = parser.parse_args(argv)

    raw: list[str] = list(args.sources)
    if args.list:
        with open(args.list, 'r', encoding='utf-8') as fh:
            raw.extend(line.strip() for line in fh if line.strip() and not line.strip().startswith('#'))
    if args.limit > 0:
        raw = raw[:args.limit]
    if not raw:
        parser.print_help()
        return 2

    print(f'Resolving {len(raw)} source(s)...', flush=True)
    sources: list[Source] = []
    seen: set[str] = set()
    for value in raw:
        try:
            source = resolve_source(value, use_full=args.full)
        except Exception as error:
            print(f'  skip {value}: {error}', file=sys.stderr)
            continue
        if source.label in seen:
            continue
        seen.add(source.label)
        sources.append(source)

    def work(source: Source) -> tuple[Source, Theme | None, str | None]:
        try:
            return source, analyse(source, use_full=args.full), None
        except Exception as error:  # noqa: BLE001
            return source, None, str(error)

    themes: list[Theme] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for index, (source, theme, error) in enumerate(pool.map(work, sources), start=1):
            if theme is None:
                print(f'  [{index}/{len(sources)}] {source.label}: FAILED - {error}', file=sys.stderr)
                continue
            themes.append(theme)
            status = 'ok' if theme.contrast['passed'] else f"contrast {theme.contrast['min']}"
            print(f"  [{index}/{len(sources)}] wp-{theme.id}: {theme.name} | {' '.join(theme.swatches)} | {status}", flush=True)
            if args.print:
                print(json.dumps(theme.to_dict(), ensure_ascii=False, indent=1))

    if not themes:
        print('No themes were generated.', file=sys.stderr)
        return 1

    write_css(themes, args.out_css)
    write_json(themes, args.out_json)
    if not args.no_demo:
        write_demo(themes, args.demo)
    print(f'Wrote {len(themes)} theme(s):')
    print(f'  CSS:  {args.out_css}')
    print(f'  JSON: {args.out_json}')
    if not args.no_demo:
        print(f'  Demo: {args.demo}')
    failures = [theme.id for theme in themes if not theme.contrast['passed']]
    if failures:
        print('Contrast below 4.5:1 for: ' + ', '.join(failures), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
