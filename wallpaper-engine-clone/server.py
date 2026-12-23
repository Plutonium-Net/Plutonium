"""Small server for the Wallpaper Engine clone.

Serves the static files in this folder and proxies the Wallhaven API at
/api/wallhaven/search so the browser can call it without CORS problems.

Run:  python server.py  (listens on 127.0.0.1:5190)
"""

import http.server
import json
import os
import time
import urllib.parse
import urllib.request

HOST = '127.0.0.1'
PORT = 5190
ROOT = os.path.dirname(os.path.abspath(__file__))
CACHE_TTL = 300  # seconds
CACHE = {}


def simplify(item):
    res = item.get('resolution') or ''
    width = height = 0
    try:
        parts = res.lower().split('x')
        width, height = int(parts[0]), int(parts[1])
    except (ValueError, IndexError):
        pass
    if height >= 2160:
        quality = '4K UHD'
    elif height >= 1400:
        quality = '1440p QHD'
    elif height >= 1080:
        quality = 'Full HD'
    else:
        quality = 'HD'
    thumbs = item.get('thumbs') or {}
    preview = thumbs.get('large') or thumbs.get('original') or item.get('path')
    return {
        'id': item.get('id'),
        'title': 'Wallhaven #' + str(item.get('id', '')),
        'preview': preview,
        'full': item.get('path'),
        'page': item.get('url'),
        'resolution': f'{width} x {height}' if width and height else res,
        'quality': quality,
        'category': str(item.get('category') or 'general').capitalize(),
        'purity': str(item.get('purity') or 'sfw').upper(),
        'colors': item.get('colors') or [],
    }


def wallhaven_search(query, page):
    params = {
        'sorting': 'toplist',
        'categories': '111',
        'purity': '100',
        'atleast': '1920x1080',
        'ratios': '16x9',
        'page': str(page),
    }
    if query:
        params['q'] = query
    url = 'https://wallhaven.cc/api/v1/search?' + urllib.parse.urlencode(params)
    cache_key = url
    now = time.time()
    if cache_key in CACHE and now - CACHE[cache_key][0] < CACHE_TTL:
        return CACHE[cache_key][1]
    request = urllib.request.Request(url, headers={'User-Agent': 'PlutoniumWallpaperClone/1.0'})
    with urllib.request.urlopen(request, timeout=20) as response:
        raw = json.loads(response.read().decode('utf-8'))
    meta = raw.get('meta') or {}
    payload = {
        'page': meta.get('current_page', page),
        'lastPage': meta.get('last_page', page),
        'total': meta.get('total', 0),
        'items': [simplify(item) for item in raw.get('data') or []],
    }
    CACHE[cache_key] = (now, payload)
    return payload


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_json(self, status, payload):
        body = json.dumps(payload).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == '/api/wallhaven/search':
            query_params = urllib.parse.parse_qs(parsed.query)
            q = (query_params.get('q') or [''])[0].strip()[:64]
            try:
                page = max(1, int((query_params.get('page') or ['1'])[0]))
            except ValueError:
                page = 1
            try:
                self.send_json(200, wallhaven_search(q, page))
            except Exception as error:  # network or Wallhaven error
                self.send_json(502, {'error': 'Wallhaven request failed', 'detail': str(error)})
            return
        super().do_GET()

    def log_message(self, fmt, *args):
        print('%s - %s' % (self.address_string(), fmt % args), flush=True)


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == '__main__':
    with Server((HOST, PORT), Handler) as httpd:
        print(f'Wallpaper Engine clone on http://{HOST}:{PORT}/', flush=True)
        httpd.serve_forever()
