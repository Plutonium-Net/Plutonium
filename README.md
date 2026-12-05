# Plutonium Network about page

This branch holds the public about page for Plutonium Network: one static page that explains what the platform offers, who runs it, and where to go next. It is plain HTML, CSS and JavaScript with no build step, no package manager and no server code.

## Run it

Any static file server works. From this directory:

```bash
npx serve .
# or
python3 -m http.server 8080
```

Open `http://localhost:8080`. Opening `index.html` straight from disk also works, because the page fetches nothing at runtime.

## What is on the page

- A hero with the rotating logo, the platform tagline and three links (open Plutonium, meet the team, join Discord).
- A card for each of the five services: games, internet, AI, media and virtual machines.
- A quote block about the project's approach to censorship.
- The team section with two members, avatars and profile links.
- A list of what an account syncs across devices.
- A technology credit list (Ultraviolet, Scramjet, Groq, Cloudflare and others).
- A FAQ with four entries and a footer.

The background changes every ten seconds. Thirteen themes are defined in `script.js`; each one pairs a logo, an accent colour and a background image from `img/backgrounds/`. A pixel wipe covers the change, and a canvas layer draws drifting particles behind the content.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | All page markup, metadata and structured data |
| `style.css` | Layout, theme variables and the light/dark treatments |
| `script.js` | Theme rotation, pixel transition and canvas background |
| `img/` | Logo variants, team photos and background artwork |
| `fa/` | A trimmed Font Awesome build (CSS and three webfonts) |
| `fonts/curly.otf` | Display font used for headings |

## Editing the content

Most changes are in `index.html`:

- Links in `.cta-row` point to the app, the Discord invite and the team section.
- Team cards live in `#team`; each one has an avatar, a name, a role and up to two links.
- The service cards and the FAQ are plain markup, so copy can be rewritten in place.
- The head carries the canonical URL, Open Graph and Twitter tags, and a `WebSite` JSON-LD block. Update all of them together if the site moves.

To change the theme rotation, edit the `themes` array at the top of `script.js`. Each entry needs a label, a hex colour, the matching `r,g,b` triple, a logo path and a background path. Keep the colour and the RGB triple in step; the canvas reads `--accent-rgb`.

If you replace a background or logo, either keep the existing file name or update both `script.js` and any `src` attributes in `index.html`.

## Deploying

The page is static, so any host that serves files will do. On Cloudflare Pages, GitHub Pages or Netlify, leave the build command empty and use `/` as the output directory. Serve it over HTTPS in production; the canonical and Open Graph URLs currently point at `https://plutoniumnet.work/`.

The page has no analytics, cookies or third-party scripts. Font Awesome is served locally from `fa/`, so the only external requests are the links a visitor chooses to follow.

## Notes

- The page is one file per concern and has no templating. If you need it in more than one place, deploy the directory as it is.
- Brand assets, copy and photography belong to Plutonium Network. See the `License` branch for the project licence.
