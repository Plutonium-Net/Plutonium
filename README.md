# Plutonium GCDN

A catalogue of browser games served as standalone HTML files. Everything is static: one folder per game, a registry the client reads, and optional metadata for the library view. No server, no database, no build step.

Plutonium's games page loads this catalogue and opens a game in a frame or a new tab. It also works on its own if you point a static host at the folder.

## Layout

```
/
|-- config.json       game registry: id, name, path, thumbnail
|-- details.json      per-game description, controls, banner, tags
|-- index.html        a short page describing the catalogue format
|-- js/plustore.js    save storage used by games that opt in
|-- games/            one folder per game, each with index.html
`-- images/           thumbnails and banners
```

## Run it

The catalogue is plain files, so any static server works:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Open `http://localhost:8080`. Serve it over HTTP rather than opening the files directly; several games use workers, wasm or fetch, and `file://` blocks those.

For production, upload the folder to a CDN or object store. Keep the directory structure intact, because `config.json` paths are relative to the root. Set the usual content types for `.html`, `.js`, `.wasm`, `.json`, `.png` and `.mp3`; a host that serves everything as `text/plain` will break most games.

## The registry

`config.json` is the source of truth. Each entry needs:

| Field | Meaning |
| --- | --- |
| `id` | URL-safe slug, matching the game's folder name |
| `name` | Display name |
| `path` | Relative path to the game's HTML file |
| `image` | Relative path to its thumbnail |

```json
{
  "site": {
    "name": "Plutonium GCDN",
    "description": "A collection of browser-playable games.",
    "gamesDir": "games"
  },
  "games": [
    {
      "id": "cookie-clicker",
      "name": "Cookie Clicker",
      "path": "games/cookie-clicker/index.html",
      "image": "images/cookie-clicker.png"
    }
  ]
}
```

`details.json` is keyed by the same ids and holds what the library card shows:

```json
{
  "basket-random": {
    "description": "Ragdoll basketball for one or two players.",
    "controls": [{ "keys": "W A S D", "action": "Move" }],
    "banner": "images/basket-random.png",
    "cloudSync": true,
    "tags": ["2 Player", "Sports"]
  }
}
```

Both files are read by the client, so they need to be valid JSON. A trailing comma takes the whole catalogue down on the games page.

## Adding a game

1. Put the game in `games/<game-id>/` with `index.html` as its entry point. Keep its assets inside that folder so it stays self-contained.
2. Add the thumbnail to `images/`.
3. Add the registry entry to `config.json`.
4. Add a metadata entry to `details.json` if the game should have a description, controls or tags.
5. Open the catalogue and confirm the card loads and the game starts.

Games that were built for a specific origin may hard-code absolute paths. Check the console after adding one; missing assets usually show up as 404s for `/assets/...` rather than for a path inside the game folder.

## Saves

`js/plustore.js` is a text save layer for games that want portable progress instead of engine internals. A game loads it before initialising, calls `PluStore.configure({ game: 'my-game' })`, and then reads and writes one text document through `get()`, `set()` and `getValue()`.

The document is readable and can be copied between browsers. `STORAGE.md` has the format, the contract and a worked example using Unity's `PlayerPrefs`, which is the case it was written for.

If a game keeps its own saves, leave it alone. PluStore is opt-in and one game using it does not affect another.

## Contents

`GAMES.md` lists the games in the catalogue. The folders under `games/` are third-party builds, each under its own licence; `config.json` and `details.json` are the Plutonium side of the catalogue.

## Troubleshooting

**A game shows a blank frame.** Open it directly at its `games/<id>/index.html` path and read the console. Blank frames are usually a missing asset, a blocked worker or a path that assumes the site root.

**A thumbnail 404s.** The `image` path in `config.json` must match the file name exactly, including case.

**Saves do not persist.** Check that `js/plustore.js` loads before the game starts and that `configure()` runs before the game reads its save. Private browsing can also clear storage between sessions.

**The catalogue is empty.** `config.json` failed to parse. Validate it, then reload; the client has nothing to show without it.
