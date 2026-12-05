# Example verification site

A drop-in example of the page behind every verification link: it reads the token
from `?t=`, runs a Cloudflare Turnstile check, and calls the bot to actually
grant the role. It is plain static files — no build step, no dependencies to
install — so it can be served from any host. It is meant to live at
`verify.plutoniumnet.work`.

| File | What it is |
| --- | --- |
| `index.html` | The page: four states (checking, no link, ready, result) |
| `app.js` | Link reading, Turnstile widget, Firebase anonymous sign-in, the one POST |
| `styles.css` | Dark card styling |
| `config.js` | Bot URL, Turnstile site key, Firebase web config — **edit this one** |
| `_headers` | Makes `config.js` revalidate on every load, so a deploy can't leave visitors on a stale bot URL or site key |

## Run it locally

```bash
node example/serve.js
# then open http://localhost:8080/?t=<a real link token>
```

`serve.js` is a zero-dependency static server for this folder; `PORT=9000
node example/serve.js` picks another port. Any other static server works too —
the page only needs to be served over HTTP, not opened from `file://`, because it
is an ES module page.

## What it does, in order

1. Reads `t` from the query string. Missing → it tells you to get a link from
   Discord instead, and never calls anything.
2. Renders the Turnstile widget. The Verify button stays disabled until the
   widget hands back a token.
3. Signs in anonymously with Firebase, purely to get an ID token the bot can
   verify. This says nothing about who you are — your Discord id comes from the
   link token, and the bot never takes it from the page.
4. `POST <botBaseUrl>/verify/complete` with `{ token, captchaToken }` and
   `Authorization: Bearer <idToken>`.
5. Renders whatever the bot answered: success, expired, already used, captcha
   failed, roles failed, and so on. Every one of those decisions is the bot's.

## Before deploying for real

1. **Turnstile** — create a widget for `verify.plutoniumnet.work` at
   <https://dash.cloudflare.com/?to=/:account/turnstile>, then put its *site*
   key in `config.js` and its *secret* on the bot as `TURNSTILE_SECRET_KEY`.
   Free widgets allow up to 10 hostnames. Until then the page uses Cloudflare's
   documented test key `1x00000000000000000000AA`, which always passes and works
   on any hostname.
2. **Firebase** — in the `stelenaondiscord` project, enable
   **Authentication → Sign-in method → Anonymous**, and add
   `verify.plutoniumnet.work` to **Authentication → Settings → Authorized
   domains** (`localhost` is already allowed, which is what makes local testing
   work).
3. **`config.js`** — point `botBaseUrl` at the deployed bot. It ships as
   `https://stelena.plutoniumnet.work`.
4. Serve the folder over HTTPS. Firebase refuses to sign in from an insecure
   origin other than localhost.

## Notes

- Nothing in this folder is a secret. The Firebase web config and the Turnstile
  site key are both public by design; the Turnstile secret and the link-signing
  secret live only in the bot's environment.
- Turnstile tokens are single use and expire after five minutes, and verification
  links expire after 15 minutes. The page resets the widget after every attempt
  so the next try always has a fresh token.
- The page talks to the bot cross-origin. The bot reflects the request's
  `Origin` for CORS and answers the preflight, so no proxy is needed.
- The captcha is checked by the bot, not here. Calling the endpoint by hand
  without a captcha is refused with `403 captcha_failed` whenever
  `TURNSTILE_SECRET_KEY` is set.
