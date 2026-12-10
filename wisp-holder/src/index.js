/**
 * Wisp holder page.
 *
 * One screen: the Wisp name, two lines about the service and a link back to
 * plutoniumnet.work. It borrows the Plutonium client look: near-black base,
 * one bordered card, the Plutonium display face for the name, and a white pill
 * for the action. The font and the favicon come from ./public.
 */

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Wisp — Plutonium Network</title>
<meta name="description" content="Wisp is the tunnel service for Plutonium Network. It carries TCP and UDP streams from the browser over one WebSocket. Coming soon.">
<meta name="theme-color" content="#050505">
<meta property="og:title" content="Wisp — Plutonium Network">
<meta property="og:type" content="website">
<meta property="og:description" content="The tunnel service for Plutonium Network: TCP and UDP streams over one WebSocket. Coming soon.">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/png" href="/favicon.png">
<style>
  @font-face {
    font-family: 'Plutonium';
    src: url('/fonts/plutonium.otf') format('opentype');
    font-weight: normal;
    font-style: normal;
    font-display: swap;
  }

  :root {
    color-scheme: dark;

    /* The same five colours as the Plutonium client. */
    --plu-base: #050505;
    --plu-height-1: #111111;
    --plu-height-2: #1d1d1d;
    --plu-muted: #4e4e4e;
    --plu-highlight: #fafafa;
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  html {
    height: 100%;
  }

  body {
    min-height: 100%;
    margin: 0;
    display: grid;
    place-items: center;
    padding: 24px;
    background: var(--plu-base);
    background-image: radial-gradient(circle at 50% 40%, var(--plu-height-2) 0%, var(--plu-base) 65%);
    color: var(--plu-highlight);
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .holder {
    width: min(100%, 460px);
  }

  .card {
    padding: 36px 32px 32px;
    border: 1px solid var(--plu-height-2);
    border-radius: 18px;
    background: var(--plu-height-1);
    box-shadow: 0 30px 80px -32px rgba(0, 0, 0, 0.95);
    text-align: center;
  }

  .eyebrow {
    margin: 0 0 14px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.42em;
    text-indent: 0.42em;
    text-transform: uppercase;
    color: var(--plu-highlight);
    opacity: 0.55;
    user-select: none;
  }

  .mark {
    margin: 0;
    font-family: 'Plutonium', ui-sans-serif, system-ui, sans-serif;
    font-size: min(76px, 19vw);
    font-weight: 400;
    line-height: 1;
    color: var(--plu-highlight);
    user-select: none;
  }

  .lede {
    margin: 18px auto 0;
    max-width: 34ch;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--plu-highlight);
    opacity: 0.72;
  }

  .status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 22px 0 26px;
    padding: 6px 14px;
    border: 1px solid var(--plu-height-2);
    border-radius: 999px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .status .dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--plu-highlight);
    opacity: 0.7;
  }

  .action {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 48px;
    padding: 0 22px;
    border: 1px solid var(--plu-highlight);
    border-radius: 999px;
    background: var(--plu-highlight);
    color: var(--plu-base);
    font-size: 13.5px;
    font-weight: 600;
    text-decoration: none;
    transition: opacity 0.16s ease;
  }

  .action:hover {
    opacity: 0.85;
  }

  .action:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 3px;
  }

  @media (max-width: 480px) {
    body {
      padding: 16px;
    }

    .card {
      padding: 28px 22px 24px;
      border-radius: 16px;
    }

    .eyebrow {
      letter-spacing: 0.34em;
      text-indent: 0.34em;
    }
  }
</style>
</head>
<body>
  <main class="holder">
    <section class="card">
      <p class="eyebrow">Plutonium Network</p>
      <h1 class="mark">Wisp</h1>
      <p class="lede">The tunnel service for Plutonium. Wisp carries TCP and UDP streams from the browser over one WebSocket.</p>
      <p class="status"><span class="dot" aria-hidden="true"></span>Coming soon</p>
      <a class="action" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
    </section>
  </main>
</body>
</html>
`

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed\n', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' },
      })
    }

    // One page only. /favicon.png and /fonts/plutonium.otf are served by the
    // static assets before this handler runs, so every other path gets the page.
    return new Response(request.method === 'HEAD' ? null : PAGE, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    })
  },
}
