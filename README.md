# Plutonium Network about page

The public about page for Plutonium Network: a single page that explains what the platform does,
who runs it, and where to go next. It is a React app built with Vite and plain CSS, with no server
code. Four React Bits components (CardNav, GlassSurface, MagicBento and LogoLoop) provide the
navigation, the refractive glass panels, the feature grid and the technology marquee.

## Run it

```bash
npm install
npm run dev
```

The dev server runs at `http://127.0.0.1:5173`. For a production build:

```bash
npm run build
npm run preview
```

The build lands in `dist/`, which can be uploaded to any static host. Serve it from the root of its
origin, because assets are referenced with absolute paths (`/img/...`, `/fa/...`).

## What is on the page

- A floating card navigation with grouped section links and the app call to action.
- A hero with the rotating logo on refractive glass and links to the app, the GitHub repo and
  Discord.
- A filterable MagicBento grid of what Plutonium does: the shell, proxy engines, virtual machines,
  games, built-in playables, cloud gaming, Minecraft, media, radio, Stelena AI, clips, encrypted
  chat, file transfer, themes and performance mode.
- A proxy section covering Ultraviolet, Scramjet and Compaxy, plus the US, Europe and Asia servers.
- Cloud sync, including the note that clips stay on the instance they were recorded on.
- Customisation and performance mode.
- The team, a looping technology marquee, an FAQ and a closing call to action in a glass panel.

The background rotates through thirteen themes every ten seconds. Each theme pairs a logo, an
accent colour and a wallpaper from `public/img/backgrounds/`, and a pixel wipe covers the change.
`prefers-reduced-motion` turns the rotation off.

## Structure

| Path | Purpose |
| --- | --- |
| `index.html` | Metadata, social tags, JSON-LD and the React entry |
| `src/App.jsx` | Page composition |
| `src/components/` | One component per section, plus the backdrop, navigation and reveal helpers |
| `src/components/reactbits/` | The four React Bits components with their stylesheets |
| `src/data/content.js` | All copy: features, engines, sync list, team, credits, FAQ |
| `src/data/themes.js` | The rotating themes |
| `src/hooks/useThemeRotation.js` | Theme timing, pixel wipe and CSS variable updates |
| `src/styles.css` | Layout, glass panels, wallpapers and responsive rules |
| `src/styles-bits.css` | Placement and section styling for the React Bits components |
| `public/img/` | Logo variants, team photos and background artwork |
| `public/fa/` | A trimmed Font Awesome build (CSS and four webfonts) |
| `public/fonts/curly.otf` | Display font used for headings |

Most copy changes belong in `src/data/content.js`; layout changes belong in the relevant component.
Team links, the app URL, GitHub and Discord live in `LINKS` at the top of that file. The navigation
cards and their links live in `src/components/SiteNav.jsx`; the short feature lines used by the
bento cards are the `short` field of each entry in `FEATURES`.

## React Bits

The components in `src/components/reactbits/` are copied from [React Bits](https://reactbits.dev)
and kept close to their source, so they can be updated independently of the page. CardNav and
MagicBento use `@hugeicons/react` and `@hugeicons/core-free-icons`; the other two have no extra
dependencies. Placement styles live in `src/styles-bits.css` rather than in the components.

## Deploying

`npm run build`, then serve `dist/` from any static host. The page has no analytics, cookies or
third-party scripts: Font Awesome and the fonts are served locally, so the only external requests
are links a visitor chooses to follow.

Brand assets, copy and photography belong to Plutonium Network. See the `License` branch of the main
repository for the project licence.
