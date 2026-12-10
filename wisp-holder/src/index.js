/**
 * Wisp holder page.
 *
 * A full-page layout: a header, a short hero, and a live health strip.
 * The strip reads /health, which reports the Worker's status, Cloudflare
 * region and the protocols Wisp will carry. No web font: the page uses the
 * system sans stack, with monospace for the numbers.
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
  :root {
    color-scheme: dark;

    /* The same five colours as the Plutonium client. */
    --plu-base: #050505;
    --plu-height-1: #111111;
    --plu-height-2: #1d1d1d;
    --plu-muted: #4e4e4e;
    --plu-highlight: #fafafa;

    --edge: 1px solid var(--plu-height-2);
    --gutter: clamp(20px, 5vw, 56px);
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
    display: flex;
    flex-direction: column;
    background: var(--plu-base);
    color: var(--plu-highlight);
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 15px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }

  .wrap {
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: 0 var(--gutter);
  }

  /* Header */

  .top {
    flex: none;
    border-bottom: var(--edge);
  }

  .top .wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    min-height: 76px;
  }

  .brand {
    display: flex;
    align-items: baseline;
    gap: 12px;
    min-width: 0;
  }

  .brand-name {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .brand-org {
    font-size: 12px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .top-link {
    font-size: 13.5px;
    color: var(--plu-highlight);
    text-decoration: none;
    border-bottom: 1px solid var(--plu-height-2);
    padding-bottom: 2px;
    transition: border-color 0.16s ease;
  }

  .top-link:hover {
    border-color: var(--plu-highlight);
  }

  /* Hero */

  .hero {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    padding: clamp(40px, 8vh, 96px) 0;
  }

  .hero-inner {
    max-width: 720px;
    margin: 0 auto;
    text-align: center;
  }

  .tag {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 28px;
    padding: 5px 12px;
    border: var(--edge);
    border-radius: 999px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .tag::before {
    content: '';
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: var(--plu-highlight);
    opacity: 0.8;
  }

  .title {
    margin: 0;
    font-size: clamp(46px, 9vw, 96px);
    font-weight: 600;
    line-height: 0.98;
    letter-spacing: -0.045em;
  }

  .lede {
    margin: 26px auto 0;
    max-width: 52ch;
    font-size: clamp(15px, 1.6vw, 17px);
    line-height: 1.65;
    color: var(--plu-muted);
  }

  .lede strong {
    color: var(--plu-highlight);
    font-weight: 500;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
    margin: 36px 0 0;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 46px;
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

  .action.ghost {
    background: transparent;
    color: var(--plu-highlight);
    border-color: var(--plu-height-2);
  }

  .action.ghost:hover {
    opacity: 1;
    border-color: var(--plu-highlight);
  }

  .action:focus-visible,
  .top-link:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 3px;
  }

  /* Health strip */

  .health {
    flex: none;
    border-top: var(--edge);
    background: var(--plu-height-1);
  }

  .health-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    padding: 18px 0 0;
    font-size: 12px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .health-note {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    letter-spacing: 0.04em;
    text-transform: none;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin: 16px 0 0;
    border-top: var(--edge);
    border-left: var(--edge);
  }

  .stat {
    padding: 18px 18px 22px;
    border-right: var(--edge);
    border-bottom: var(--edge);
    min-width: 0;
  }

  .stat-label {
    margin: 0 0 8px;
    font-size: 11px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .stat-value {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
    color: var(--plu-highlight);
    overflow-wrap: anywhere;
  }

  .pill-dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    border: 1px solid var(--plu-highlight);
    background: transparent;
  }

  .stat-value[data-state='ok'] .pill-dot {
    background: var(--plu-highlight);
  }

  .stat-value[data-state='down'] {
    color: var(--plu-muted);
  }

  .stat-value[data-state='down'] .pill-dot {
    border-color: var(--plu-muted);
    border-radius: 1px;
  }

  .stat-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  @media (max-width: 860px) {
    .stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 480px) {
    body {
      font-size: 14.5px;
    }

    .top .wrap {
      min-height: 68px;
    }

    .brand-org {
      display: none;
    }

    .hero {
      padding: 48px 0 56px;
    }

    .actions .action {
      flex: 1 1 100%;
    }

    .stats {
      grid-template-columns: 1fr;
    }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="wrap">
      <div class="brand">
        <p class="brand-name">Wisp</p>
        <span class="brand-org">Plutonium Network</span>
      </div>
      <a class="top-link" href="https://plutoniumnet.work/">plutoniumnet.work</a>
    </div>
  </header>

  <main class="hero">
    <div class="wrap">
      <div class="hero-inner">
        <p class="tag">Coming soon</p>
        <h1 class="title">Wisp</h1>
        <p class="lede">The tunnel service for Plutonium. Wisp carries <strong>TCP and UDP</strong> streams from the browser over one WebSocket.</p>
        <div class="actions">
          <a class="action" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
          <a class="action ghost" href="/health">Health endpoint</a>
        </div>
      </div>
    </div>
  </main>

  <section class="health" aria-label="Service health">
    <div class="wrap">
      <div class="health-head">
        <span>Service health</span>
        <span class="health-note" id="health-note">Checking…</span>
      </div>
      <div class="stats">
        <div class="stat">
          <p class="stat-label">Status</p>
          <p class="stat-value" id="stat-status" data-state="loading"><span class="pill-dot" aria-hidden="true"></span><span id="stat-status-text">Checking</span></p>
        </div>
        <div class="stat">
          <p class="stat-label">Region</p>
          <p class="stat-value" id="stat-region">—</p>
        </div>
        <div class="stat">
          <p class="stat-label">Round trip</p>
          <p class="stat-value" id="stat-latency">—</p>
        </div>
        <div class="stat">
          <p class="stat-label">Protocols</p>
          <p class="stat-value">TCP · UDP</p>
        </div>
        <div class="stat">
          <p class="stat-label">Checked</p>
          <p class="stat-value" id="stat-checked">—</p>
        </div>
      </div>
    </div>
  </section>

  <script>
    (function () {
      var statusEl = document.getElementById('stat-status');
      var statusText = document.getElementById('stat-status-text');
      var regionEl = document.getElementById('stat-region');
      var latencyEl = document.getElementById('stat-latency');
      var checkedEl = document.getElementById('stat-checked');
      var noteEl = document.getElementById('health-note');

      function setState(el, state) {
        el.setAttribute('data-state', state);
      }

      function pad(n) {
        return n < 10 ? '0' + n : '' + n;
      }

      function check() {
        var started = performance.now();
        fetch('/health', { cache: 'no-store', headers: { accept: 'application/json' } })
          .then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function (data) {
            var ms = Math.round(performance.now() - started);
            setState(statusEl, 'ok');
            statusText.textContent = data.status === 'ok' ? 'Operational' : 'Degraded';
            setState(statusEl, data.status === 'ok' ? 'ok' : 'down');

            var region = data.region || '—';
            regionEl.textContent = data.country ? region + ' · ' + data.country : region;
            latencyEl.textContent = ms + ' ms';

            var at = new Date(data.time);
            checkedEl.textContent = pad(at.getHours()) + ':' + pad(at.getMinutes()) + ':' + pad(at.getSeconds());
            noteEl.textContent = 'Live · every 15s';
          })
          .catch(function () {
            setState(statusEl, 'down');
            statusText.textContent = 'Unreachable';
            latencyEl.textContent = '—';
            noteEl.textContent = 'Last check failed · retrying';
          });
      }

      check();
      setInterval(check, 15000);
    })();
  </script>
</body>
</html>
`

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'public, max-age=300',
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url)

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed\n', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' },
      })
    }

    if (pathname === '/health' || pathname === '/healthz') {
      const body = JSON.stringify({
        status: 'ok',
        service: 'wisp',
        stage: 'holder',
        transport: 'websocket',
        protocols: ['tcp', 'udp'],
        coming_soon: true,
        region: request.cf?.colo ?? null,
        country: request.cf?.country ?? null,
        time: new Date().toISOString(),
      })

      return new Response(request.method === 'HEAD' ? null : body + '\n', {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'access-control-allow-origin': '*',
        },
      })
    }

    // One page only. /favicon.png is served by the static assets before this
    // handler runs, so every other path gets the page.
    return new Response(request.method === 'HEAD' ? null : PAGE, { headers: PAGE_HEADERS })
  },
}
