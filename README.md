# Plutonium Clip

A Chrome extension that records the part of the Plutonium tab you are actually playing or watching. It captures the tab through `tabCapture`, crops every frame to the rectangle the page asks for, and sends the result back to the page. Chrome's screen picker never appears.

Version 1.4.5, Manifest V3, Chrome 116 or newer.

## Install it

For local use, load the folder unpacked:

1. Open `chrome://extensions`.
2. Turn on Developer mode.
3. Choose Load unpacked and select this folder (the one containing `manifest.json`).
4. Reload any open Plutonium tab so the content script attaches.

Pin the toolbar icon if you want it within reach. Clicking it starts or stops a clip for the current tab without using the page controls.

`dist.zip` is a zip of this whole folder, documentation included. It is not the Chrome Web Store package: the store upload is built from the runtime files only by the `pack:extension` script on the app branch. Unpacked installs should use the folder.

## Using it

1. Open a game, a proxied page or any Plutonium surface you want to record.
2. Start a clip from the page, or click the toolbar icon.
3. Stop the clip the same way. The recording is saved to the Clips page inside Plutonium, where it can be trimmed and downloaded.

Recording is scoped to the tab the capture started on. Switching tabs does not record the other tab, and closing the tab while recording ends the clip.

## How it works

- `content.js` listens on the page's private `plutonium-clip` message channel.
- `background.js` asks Chrome for a media stream id for that tab and passes it to an offscreen document.
- `offscreen.js` opens the stream, crops it to the rectangle the page sent, records with `MediaRecorder` and streams the result back in base64 chunks.
- The Plutonium client (on the `Plutonium` branch, `src/lib/clips/`) reassembles the chunks, stores the clip in IndexedDB and shows it in the clips studio.

Nothing is uploaded. Frames go from the tab to the offscreen recorder to the page that asked for them.

## Permissions

| Permission | Why |
| --- | --- |
| `tabCapture` | Capture the tab's own frames |
| `offscreen` | Run the recorder in a document that is not the page |
| `storage` | Remember which tab is mid-recording, so the toolbar icon knows what to do |
| `activeTab`, `scripting` | Re-attach the bridge when the toolbar icon is used |
| Host access (`http://*/*`, `https://*/*`) | Let the bridge run on any host that serves Plutonium, including self-hosted copies |

The content script does nothing on a page that does not speak the `plutonium-clip` channel. It does not read page content, form values or credentials.

## Troubleshooting

**Recording will not start.** Chrome sometimes needs a real user gesture on the extension before tab capture is allowed. Click the Plutonium Clip toolbar icon once for that tab. It records the same target the page would have used.

**"Extension context invalidated" after an update.** A tab that was open during the update still runs the old content script. Reload Plutonium. Clicking the toolbar icon also re-attaches the bridge without a reload.

**The clip is the wrong size.** The page sends the rectangle to capture. If the layout changed after the clip started, stop and restart it so the crop matches the current player.

**Nothing appears in Clips.** Check that the Plutonium tab is the one the capture started on, and that the extension is enabled. Clips are stored per browser profile, so a different profile has an empty library.

**The icon does nothing.** Open `chrome://extensions`, check for errors on the Plutonium Clip card, and confirm the extension is allowed in the current profile and on the current site.

## Privacy

See `PRIVACY.md` for the short version: the extension records only after you start a clip, only the tab you started it on, and sends the recording to the Plutonium page, not to any server.

## Store listing

`STORE.md` holds the description, category and permission justifications used for the Chrome Web Store submission. Keep it in step with `manifest.json` when the version or permissions change.

## Licence

See `LICENSE`.
