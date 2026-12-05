# Pluto Client

Minecraft 1.12.2 in the browser. This branch is the Eaglercraft 1.12 workspace with Plutonium branding: a TeaVM build of the game client, a desktop runtime for testing the same code in Java, and a branded loader page.

The compiled client runs in a WebGL2 canvas (the loader banner labels it Protocol 775), with the Plutonium title theme, custom main menu, an in-game client menu and a trimmed resource pack.

## Requirements

- Java 17 recommended for the TeaVM JavaScript build
- Java 8 or newer for the desktop runtime
- Java on your `PATH`
- On Windows, the bundled `gradlew.bat` handles Gradle; no separate install is needed

Most Java IDEs can import the folder as a Gradle project. Use IntelliJ or Gradle directly; importing it as an Eclipse project produces build errors that are specific to that importer.

## Build the web client

```bash
./CompileEPK.sh     # pack assets and resources into javascript/assets.epk
./CompileJS.sh      # compile the game to javascript/classes.js
```

On Windows, run `CompileEPK.bat` and `CompileJS.bat`. The Gradle task behind the second step is `generateJavascript`, so running it from the IDE is equivalent:

```bash
./gradlew generateJavascript
```

Both commands write to `javascript/`. Serve that folder over HTTP; opening the files directly does not work because the client loads its asset pack with `fetch`.

`CompileEPK.sh` prefers `desktopRuntime/CompileEPK.jar`. That jar is not included in this repository and is absent from a fresh clone, so the script falls back to `compile-epk.py`, which writes the same EPK v2.0 format.

## Build an offline download

Run the two steps above, then:

```bash
./MakeOfflineDownload.sh
```

This produces two HTML files in `javascript/`, one English and one International. It needs the two jars in `desktopRuntime/` (`MakeOfflineDownload.jar` and `CompileEPK.jar`), so it only works on a checkout that has them.

## Run the desktop runtime

```bash
./gradlew runclient
```

The runtime uses the same sources with LWJGL instead of TeaVM, which makes debugging far easier than in the browser. On Linux, add `desktopRuntime` to `LD_LIBRARY_PATH` for the Java process if the native libraries are not found. The Eclipse run configuration does this automatically; other setups may not.

## The loader page

`site/` holds the branded page that loads the client:

- `site/index.html` sets `window.eaglercraftXOpts` and starts the game.
- Asset packs load in order: `assets.epk`, then `packs.epk`, then `pluto.epk`. Later packs override earlier ones, so the Plutonium theme keeps its font and artwork while pack textures still apply.
- Locale files come from `lang/`, worlds and resource packs are stored in IndexedDB under `worlds` and `resourcePacks`.
- The server list and relay list are in that options object. Replace them with your own servers before deploying.

Copy `javascript/classes.js` and the EPK files beside `site/index.html`, then deploy `site/`. The page also shows an F6 client menu with a creative kit and module list; that menu reads live game state through the client's telemetry bridge.

## Branding assets

The theme is built by scripts in the repository root:

| Script | Purpose |
| --- | --- |
| `make-font.py` | Builds the bundled font |
| `make-logo.py` | Renders `site/pluto-logo.png` from `site/pluto-logo.webp` |
| `make-theme-epk.py` | Packs `pluto.epk` with the theme, font and artwork |
| `patch-logo.py` | Swaps the logo inside the client shell |
| `patch-shell.py` | Patches `site/index.html` with readiness polling and the HUD fallback |

`Inter_24pt-Bold.ttf` and `resourcepacks/BareBones-1.11-1.12.zip` are the sources those scripts use. Re-run the ones you changed, then rebuild the EPK and the JavaScript.

## Multiplayer

The client connects to Eaglercraft servers over WebSocket. To host one, run BungeeCord (or a compatible fork) with the EaglerXBungee plugin, which lets browser clients join a normal Java 1.12.2 server. The plugin is published with the Eaglercraft project.

Configuration is written to `plugins/EaglercraftXBungee`. The plugin prints the BungeeCord build it was tested against at startup; if you see reflection errors after a proxy update, move to a BungeeCord build near that number.

An experimental Velocity plugin exists upstream and is not recommended for public servers. Its configuration is close enough to EaglerXBungee that existing files can be copied and adjusted.

Relays in `site/index.html` are used for LAN worlds and invite codes. They are third-party services; replace them if you run your own.

## Troubleshooting

**`generateJavascript` fails immediately.** Check `java -version`. TeaVM needs Java 17, and the build reads `JAVA_HOME` or whichever Java is first on `PATH`.

**The client loads but the world is black.** The asset pack did not load. Confirm `assets.epk` sits beside the page, that your host returns `application/octet-stream` or a binary type for it, and that the page is served over HTTP.

**The EPK step fails on a fresh clone.** `CompileEPK.sh` should fall back to `compile-epk.py`. Check that Python 3 is available, or drop `CompileEPK.jar` into `desktopRuntime/`.

**The desktop runtime cannot find natives on Linux.** Export `LD_LIBRARY_PATH` with `desktopRuntime` included before starting the JVM.

**The game crashes on start.** The loader page shows the exception in its error overlay. A missing EPK, a blocked WebSocket or a WebGL2 context that failed to initialise are the common causes.

## Licence

The client derives from Eaglercraft by lax1dude and contributors; their licence is in `LICENSE` and applies to the game code. Plutonium branding, theme assets and the loader page belong to Plutonium Network.
