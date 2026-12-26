# BAPI

Books and manga backend for Plutonium, running on Node 20 or newer. It has no npm dependencies: it uses the Node standard library, the built-in `fetch` and `node:http`. It answers JSON under `/api/books` and proxies cover and page images.

## Sources

| Source | Used for | Notes |
| --- | --- | --- |
| MangaDex (`api.mangadex.org`) | Manga search, details, chapter lists, chapter pages | Covers, metadata and scanlated chapters. Credit MangaDex and the scanlation groups. No ads or paid access. Honor group removal requests. |
| AniList (`graphql.anilist.co`) | Manga search, trending list, details | Covers and metadata only, no pages. Free for non-commercial use. |
| Jikan (`api.jikan.moe/v4`) | Manga search and details | MyAnimeList metadata only, no pages. |
| aniSearch (`api.anisearch.com`) | Details by aniSearch ID | Metadata only, no title search. Rejects requests without a user agent. Credit aniSearch and link its entry next to any synopsis. |

Chapters and page images come from MangaDex only. The other three sources give catalogue data (title, cover, description, score, chapters, links).

## Run

```bash
node src/server.js
```

Node does not read `.env` by itself. Set the variables in your shell or process manager. Copy `.env.example` for the list. The server listens on `127.0.0.1:2020` by default (`PORT` or `BAPI_PORT` changes the port, `HOST` changes the address).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | `node --watch src/server.js` |
| `npm start` | `node src/server.js` |
| `npm test` | `node --test` |

## API

| Route | What it does |
| --- | --- |
| `GET /` | Status page with live provider state and the route list |
| `GET /health` | Health JSON with configured sources and cache size |
| `GET /api/books/search?q=&limit=&source=` | Search manga. `source` is `all` (default), `mangadex`, `anilist`, `jikan` or `anisearch`. `limit` is 1-25, default 12. `source=anisearch` needs a numeric ID as `q`. |
| `GET /api/books/trending?limit=` | Trending manga from AniList |
| `GET /api/books/browse?source=&limit=&page=` | Popular titles for one source or `all`. `source`: mangadex, anilist, jikan or all. `limit` is 1-25, default 24. `page` is 1-1000, default 1. Each source keeps its own page and total. |
| `GET /api/books/manga/:source/:id` | Manga details. For `mangadex` this also returns `chapters` (`limit` 1-100, default 30, `offset`, `lang`). |
| `GET /api/books/chapter/:id?quality=saver` | MangaDex chapter pages. Each page has its original `url` and a `proxy` link through this server. `quality=saver` (or `dataSaver=1`) uses the smaller images. |
| `GET /api/books/image?u=` | Image proxy for covers and pages. Only https URLs on allowed hosts are fetched, redirects are checked again, size is capped and only `image/*` answers pass. |
| `GET /api/books/source` | Configured sources and the attribution lines |
| `POST /api/books/ping` | Live check of each source with latency |

Manga items use one shape across sources:

```json
{
  "id": "64a93898-3c15-4285-b304-3f23a6d825c6",
  "source": "mangadex",
  "title": "Sousou no Frieren",
  "altTitles": ["Frieren: Beyond Journey's End"],
  "description": "...",
  "cover": "https://uploads.mangadex.org/covers/...",
  "status": "ongoing",
  "year": 2020,
  "chapters": 140,
  "volumes": 14,
  "genres": ["Adventure", "Drama"],
  "authors": ["Yamada Kanehito", "Abe Tsukasa"],
  "score": null,
  "url": "https://mangadex.org/title/...",
  "malId": 126285,
  "rating": "safe"
}
```

`rating` is the source's age content rating when it has one: MangaDex uses `safe`, `suggestive`, `erotica` or `pornographic`; Jikan returns its rating line such as `Everyone`, `Teen` or `Mature`; AniList uses `safe`, `suggestive` or `adult`. It can be null.

`id` and `source` must both be sent back to the manga route. Search answers include a `providers` map with one entry per source (`ok`, `count`, or `error`), so one slow source does not fail the whole search.

## Image proxy

Allowed image hosts:

- `uploads.mangadex.org`
- `*.mangadex.network` (MangaDex page servers)
- `*.anilist.co`
- `*.myanimelist.net`
- `*.anisearch.com`

Add more with `IMAGE_HOSTS=host1,host2`. The proxy only accepts https, refuses credentials in URLs, re-checks every redirect, allows at most three redirects, rejects answers that are not images and stops at `IMAGE_MAX_BYTES` (default 8 MiB).

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` / `BAPI_PORT` | `2020` | Listen port |
| `HOST` | `127.0.0.1` | Listen address |
| `PUBLIC_BASE` | request host | Base URL used in chapter `proxy` links |
| `USER_AGENT` | `Plutonium-BAPI/1.0 (+https://plutoniumnet.work)` | Sent to every source. aniSearch needs one. |
| `MANGADEX_BASE` | `https://api.mangadex.org` | MangaDex API base |
| `ANILIST_BASE` | `https://graphql.anilist.co` | AniList GraphQL endpoint |
| `JIKAN_BASE` | `https://api.jikan.moe/v4` | Jikan API base |
| `ANISEARCH_BASE` | `https://api.anisearch.com` | aniSearch API base |
| `ANISEARCH_TOKEN` | empty | Optional aniSearch API token. Without one, aniSearch allows one request per 10 seconds. |
| `MANGA_LANGUAGES` | `en` | Chapter languages requested from MangaDex |
| `IMAGE_HOSTS` | empty | Extra allowed image hosts |
| `IMAGE_MAX_BYTES` | `8388608` | Largest image the proxy will pass |
| `IMAGE_TIMEOUT_MS` | `20000` | Image fetch timeout |
| `PROVIDER_TIMEOUT_MS` | `12000` | JSON request timeout |
| `JIKAN_TIMEOUT_MS` | `7000` | Jikan timeout; Jikan can be slow or blocked, so it is shorter |
| `SEARCH_TTL_MS` | `120000` | Search cache lifetime |
| `MANGA_TTL_MS` | `300000` | Manga details cache lifetime |
| `CHAPTERS_TTL_MS` | `120000` | Chapter list cache lifetime |
| `PAGES_TTL_MS` | `120000` | Chapter page list cache lifetime |
| `CACHE_MAX_ENTRIES` | `1000` | Largest number of cached JSON answers |

## Rate limits

Every call to a source goes through one queue with a minimum gap, and readable answers are cached in memory.

| Source | Gap between requests | Retries |
| --- | --- | --- |
| MangaDex | 280 ms | 1 on 429 or 503 |
| AniList | 600 ms | 1 on 429 or 503 |
| Jikan | 450 ms | 2 on 429 or 503 |
| aniSearch | 10 s without a token, 5 s with one | none |

## Legal notes

- **MangaDex:** much of its catalogue is fan translation. Credit MangaDex and the scanlation group, keep ads and paid access off any page that shows chapters, and remove chapters when a group asks.
- **AniList:** free for non-commercial use. Do not store or mirror its data in bulk.
- **Jikan:** a public mirror of MyAnimeList. Do not use it for commercial traffic.
- **aniSearch:** credit aniSearch. Put a link to the aniSearch entry next to any synopsis you show.
