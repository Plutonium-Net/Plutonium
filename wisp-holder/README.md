# wisp-holder

Holder page for Wisp, the Plutonium tunnel service. It is one Cloudflare Worker
that serves one full-page layout, with a live health strip, and links back to
plutoniumnet.work.

## Preview it

```bash
cd wisp-holder
npm install
npm run dev
```

Open <http://127.0.0.1:8787>. `wrangler dev` runs the Worker locally and reads
`wrangler.toml`.

## Files

| Path | What it is |
| --- | --- |
| `src/index.js` | The Worker, the page markup and styles, and `/health` |
| `public/favicon.png` | The Wisp favicon |
| `wrangler.toml` | Worker name, entry point and static assets directory |

## Endpoints

| Path | What it returns |
| --- | --- |
| `/` (and every other path) | The page |
| `/health`, `/healthz` | JSON: status, region, country, protocols, time |

The health strip on the page reads `/health` every 15 seconds. It shows the
status, the Cloudflare region, the round trip in milliseconds and the time of
the last check. All values are real: nothing is faked.

## Before it can go live

1. Add a DNS record for the host name you want, for example
   `wisp.plutoniumnet.work`, in the Cloudflare dashboard.
2. Uncomment the `[[routes]]` block in `wrangler.toml` and set the pattern to
   that host name.
3. Run `npm run deploy` from this folder, or `wrangler deploy`.

No secrets or bindings are needed: the page has no sign-in.
