# Plutonium External Games

A host for external browser games used by Plutonium. Everything is static: the game files sit in this branch and are served as plain files. No server code, no database, no build step.

Plutonium's games page loads these libraries and opens a game in a frame. The folder also works on its own if you point a static host at it.

## Layout

```
/
|-- index.html        the External Games page: name, short description and links
|-- ckv/              flat game library: HTML files, assets and covers
|-- ckv/ckv.json      registry for ckv: name, url, image
|-- truffled/         game library with one folder per game
|-- truffled/truffled.json  registry for truffled: name, url, image
|-- seraph/           game library with one folder per game, plus emulator and Flash files
|-- seraph/seraph.json     registry for seraph: name, url, image
`-- ugs/              game library: HTML games, shared assets and folders
```

## Run it

The branch is plain files, so any static server works:

```bash
npx serve . -l 8080
# or
python3 -m http.server 8080
```

Open the address the server prints. Serve it over HTTP rather than opening the files directly; several games use workers, wasm or fetch, and `file://` blocks those.

For production, upload the folder to a CDN or object store. Keep the directory structure intact, because the game and registry paths are relative to the root. Set the usual content types for `.html`, `.js`, `.wasm`, `.json`, `.webp`, `.png`, `.jpg` and `.mp3`; a host that serves everything as `text/plain` will break most games.

## Libraries

| Folder | What it holds | Registry |
| --- | --- | --- |
| `ckv/` | Flat library. Most games are one HTML file under `ckv/ckv/`, with shared styles, scripts and assets next to them. Covers are in `ckv/covers/` | `ckv/ckv.json` |
| `truffled/` | One folder per game under `truffled/truffled/<id>/`, each with its own entry file and assets. Covers are in `truffled/covers/` | `truffled/truffled.json` |
| `seraph/` | One folder per game under `seraph/seraph/<id>/`, with covers in `seraph/covers/`. `seraph/storage/` holds shared `emulatorjs`, `js` and `ruffle` files | `seraph/seraph.json` |
| `ugs/` | Games and shared HTML5 assets under `ugs/ugs/`, with some Unity, Flash and other builds in their own folders | none |

`ckv/ckv.json` uses an object with a `games` list:

```json
{
  "games": [
    {
      "name": "10minutestilldawn",
      "url": "/ckv/10minutestilldawn.html",
      "img": "/covers/10minutestilldawn.jpg"
    }
  ]
}
```

`truffled/truffled.json` uses a plain list:

```json
[
  {
    "name": "2048",
    "url": "/truffled/2048/index.html",
    "img": "/img/placeholder.png"
  }
]
```

`seraph/seraph.json` uses the same list shape as the truffled registry:

```json
[
  {
    "name": "Slope",
    "url": "/seraph/slope/index.html",
    "img": "/img/placeholder.png"
  }
]
```

All three files must be valid JSON. Some entries point to covers with a shared placeholder image; the real covers still sit in the covers folder.

## Adding a game

1. Pick the library and put the game in its folder. Keep all of its assets inside that folder or next to its HTML file so it stays self-contained.
2. Add a cover to the library's covers folder if it has one.
3. Add the entry to the library's registry JSON if it has one. Check older entries for the exact fields.
4. Open the game path directly in the browser and confirm it starts.

Games that were built for a specific origin may hard-code absolute paths. Check the console after adding one; missing assets usually show up as 404s for `/assets/...` rather than for a path inside the game folder.

## Contents

The game folders are third party builds with their own terms and licences. The Plutonium side of this branch is `index.html`, the registries and the README. Keep game credits and licence files that come with a game build.

## Troubleshooting

**A game shows a blank frame.** Open its path directly and read the console. Blank frames are usually a missing asset, a blocked worker or a path that assumes the site root.

**A cover does not load.** Check that the `img` path in the registry matches the file name exactly, including case. Some entries still use the shared placeholder image.

**A game is missing from a library list.** Check that the entry is in the registry JSON and that the JSON parses. A broken registry leaves that list with nothing to show.

**The game loads but assets 404.** Check for absolute paths in the game build. Games with `/assets/...` or `/js/...` paths expect files at the root, not inside the library folder.
