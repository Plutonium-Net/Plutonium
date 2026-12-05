# Plutonium Verification

The page behind every Discord verification link. It reads a personal token from the URL, runs a Cloudflare Turnstile check, and asks the Stelena bot to grant access. The page is static; every decision belongs to the bot.

## Run it locally

```bash
node serve.js
```

Open `http://localhost:8080/?t=<a real link token>`. `PORT=9000 node serve.js` uses another port. Any static server works, but it has to be served over HTTP: the page is an ES module and browsers refuse modules from `file://`.

## What happens on the page

1. It reads `t` from the query string. If it is missing, the page says to get a link from Discord and calls nothing.
2. It renders the Turnstile widget. The Verify button stays disabled until the widget returns a token.
3. It signs in anonymously with Firebase, only to obtain an ID token the bot can verify. This does not identify the visitor. The Discord id comes from the signed link token, never from the page.
4. It posts to `<botBaseUrl>/verify/complete` with `{ token, captchaToken }` and the Firebase token as a bearer credential.
5. It shows the answer: verified, expired, already used, captcha failed, role grant failed, and so on.

The page has four states: checking the link, no link, ready, and result.

## Configure it

Everything deploy specific is in `config.js`:

```js
window.VERIFY_CONFIG = {
  botBaseUrl: "https://stelena.example.com",
  turnstileSiteKey: "<your site key>",
  firebase: { /* web config */ }
};
```

| Setting | Where it comes from |
| --- | --- |
| `botBaseUrl` | The deployed bot, without a trailing slash |
| `turnstileSiteKey` | Cloudflare dashboard, Turnstile widget for this hostname |
| `firebase` | Firebase project settings, web app config |

The Firebase web config and the Turnstile site key are public by design. The Turnstile secret and the link signing secret live only in the bot's environment.

`_headers` marks `config.js` as revalidated on every load, so a new bot URL or site key takes effect on the next visit instead of waiting out a cache.

## Before going live

1. **Turnstile.** Create a widget for your verification hostname at `https://dash.cloudflare.com/?to=/:account/turnstile`. Put the site key in `config.js` and the secret on the bot as `TURNSTILE_SECRET_KEY`. Free widgets allow up to 10 hostnames.
2. **Firebase.** In the verification project, enable Authentication, Sign-in method, Anonymous. Add the verification hostname under Authentication, Settings, Authorized domains. `localhost` is already authorised, which is what makes local testing work.
3. **Bot URL.** Point `botBaseUrl` at the deployed bot.
4. **HTTPS.** Firebase will not sign in from an insecure origin other than localhost.

`config.js` ships the production key for `verify.plutoniumnet.work`. A production key only renders on hostnames registered to its widget, so deploying elsewhere needs your own widget. Cloudflare's test key `1x00000000000000000000AA` always passes and is fine for local work, but it must not ship to production.

## Deploying

Upload `index.html`, `app.js`, `styles.css`, `config.js`, `_headers` and `favicon.png` to any static host. The page posts cross-origin to the bot, and the bot reflects the request origin and answers the preflight, so no proxy is needed.

`_headers` is read by Cloudflare Pages and Netlify. On a host that ignores it, set `Cache-Control: no-cache` on `config.js` yourself.

## Notes

- Turnstile tokens are single use and expire after five minutes. Verification links expire after 15 minutes and work once.
- The widget resets after every attempt, so the next try has a fresh token.
- The captcha is checked by the bot. A direct call to `/verify/complete` without a passing token is refused with `403 captcha_failed` when `TURNSTILE_SECRET_KEY` is set.
- The page is marked `noindex`; it is meant to be reached from Discord, not from search.

## Troubleshooting

**The button never enables.** The Turnstile widget did not return a token. Check the site key and that the hostname is allowed on the widget.

**"No link found in this address".** The `t` parameter is missing. Use the link from the verification channel; links are personal and expire.

**Sign-in fails before the request is sent.** Firebase rejected the origin. Add the hostname to Authorized domains, and make sure the page is on HTTPS.

**The bot answers `captcha_failed`.** The site key and secret do not belong to the same Turnstile widget, or the token was already used. Confirm both values come from one widget.
