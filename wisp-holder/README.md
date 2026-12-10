# wisp-holder

Holder page for Wisp, the Plutonium tunnel service. It is one Cloudflare Worker
that serves one screen and links back to plutoniumnet.work.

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
| `src/index.js` | The Worker and the page markup and styles |
| `public/fonts/plutonium.otf` | The Plutonium display font, copied from the Plutonium branch |
| `public/favicon.png` | The Wisp favicon |
| `wrangler.toml` | Worker name, entry point and static assets directory |

## Before it can go live

1. Add a DNS record for the host name you want, for example
   `wisp.plutoniumnet.work`, in the Cloudflare dashboard.
2. Uncomment the `[[routes]]` block in `wrangler.toml` and set the pattern to
   that host name.
3. Run `npm run deploy` from this folder, or `wrangler deploy`.

No secrets or bindings are needed: the page has no sign-in and makes no
requests.
