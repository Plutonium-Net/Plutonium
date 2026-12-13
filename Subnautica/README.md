# Plutonium Subnautica

Subnautica 1.22.83031 in a browser tab. This branch is the Unity WebGL build of the game: the player, the Addressables bundles and the FMOD audio. There is no server code, so any static file host can serve it.

The build needs about 3 GB and a browser with WebGL. The first load downloads the data and the wasm, which are 140 MB together, then the bundles as the game asks for them.

## Requirements

- A browser with WebGL and enough memory for the game
- A static file server that serves the files as they are stored
- About 3 GB of disk for the checkout and the served files

## Run it

```bash
python3 -m http.server 8080
```

Or with a package runner:

```bash
npx serve .
```

Open the address the server prints, for example `http://127.0.0.1:8080/`. The page loads its files with `fetch`, so opening `index.html` from disk does not work.

The page caps the render scale to keep the frame rate up:

- `?quality=high` uses the full device resolution.
- `?quality=low` uses half of it.
- With no setting the page uses 0.75 of the device resolution.

## Split files

GitHub refuses a file over 100 MB, so the data, the wasm and the seven largest bundles are stored in parts and joined in the browser:

| File | Parts |
| --- | --- |
| `Build/SubnauticaPort.data` | 4 |
| `Build/SubnauticaPort.wasm` | 4 |
| Seven bundles in `StreamingAssets/aa/WebGL/` | 2 or 3 |

`TemplateData/splitfetch.js` wraps `window.fetch`. When the game asks for `Build/SubnauticaPort.data`, the script sends one ranged request for each part, joins them, and gives the game one response with the size the manifest records. It holds that manifest itself, so a host must keep the part names and must serve the part files byte for byte.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | Page markup and the script that starts the Unity loader |
| `TemplateData/` | Splash images, styles and `splitfetch.js` |
| `Build/SubnauticaPort.loader.js` | The Unity loader script |
| `Build/SubnauticaPort.framework.js` | The engine runtime |
| `Build/SubnauticaPort.data.part1` to `.part4` | The game data, in parts |
| `Build/SubnauticaPort.wasm.part1` to `.part4` | The wasm code, in parts |
| `StreamingAssets/aa/` | The Addressables catalog, settings and WebGL bundles |
| `StreamingAssets/SNWeb/` | The game's streaming files, one manifest and hashed files under `o/` |
| `StreamingAssets/FmodWeb/` | The FMOD audio banks and their manifest |
| `StreamingAssets/AssetBundles/logos` | The logo bundle |

`StreamingAssets/SNWeb/manifest.json` lists each file with its path, size and hash, and `StreamingAssets/FmodWeb/manifest.json` does the same for the audio.

## Adding a new build

Replace the contents of `Build/`, `StreamingAssets/` and `TemplateData/` with the output of a new Unity WebGL build. Then split the files over 100 MB again, and update the manifest in `TemplateData/splitfetch.js` with the path, part count and total size of each split file. Keep `index.html` pointing at the same `buildUrl`.

## Credits

Unknown Worlds - making the game

slqnt - porting the game

(niche slant ports markdown throwback)
