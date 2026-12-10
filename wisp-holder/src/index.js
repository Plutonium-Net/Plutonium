/**
 * Wisp holder page.
 *
 * A full-page layout: a header, a centred hero, and a grid of health cards.
 * The cards read /health every 15 seconds, which reports the Worker's status,
 * the Cloudflare edge details and the protocols Wisp will carry. The page
 * scrolls; it is not forced into one screen. No web font is used.
 */

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Wisp — Plutonium Network</title>
<meta name="description" content="Wisp is the tunnel service for Plutonium Network. It carries TCP and UDP streams from the browser over one WebSocket.">
<meta name="theme-color" content="#050505">
<meta property="og:title" content="Wisp — Plutonium Network">
<meta property="og:type" content="website">
<meta property="og:description" content="The tunnel service for Plutonium Network: TCP and UDP streams over one WebSocket.">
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
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --gutter: clamp(20px, 5vw, 56px);
  }

  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  body {
    min-height: 100vh;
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
    flex: none;
    padding: clamp(64px, 11vh, 132px) 0 clamp(52px, 8vh, 92px);
  }

  .hero-inner {
    max-width: 720px;
    margin: 0 auto;
    text-align: center;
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

  /* Health cards */

  .health {
    flex: 1 0 auto;
    padding: clamp(40px, 6vh, 72px) 0 72px;
    border-top: var(--edge);
  }

  .health-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    margin: 0 0 24px;
  }

  .health-title {
    margin: 0;
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--plu-highlight);
  }

  .health-note {
    margin: 0;
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--plu-muted);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
  }

  .card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 142px;
    padding: 20px 20px 18px;
    border: var(--edge);
    border-radius: 14px;
    background: var(--plu-height-1);
    transition: border-color 0.16s ease;
  }

  .card:hover {
    border-color: var(--plu-muted);
  }

  .card-label {
    margin: 0;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .card-value {
    margin: 18px 0 0;
    display: flex;
    align-items: center;
    gap: 9px;
    font-family: var(--mono);
    font-size: 22px;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    color: var(--plu-highlight);
    overflow-wrap: anywhere;
  }

  .card-note {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--plu-muted);
  }

  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    border: 1px solid var(--plu-highlight);
    background: transparent;
  }

  .card-value[data-state='ok'] .dot {
    background: var(--plu-highlight);
  }

  .card-value[data-state='down'] {
    color: var(--plu-muted);
  }

  .card-value[data-state='down'] .dot {
    border-color: var(--plu-muted);
    border-radius: 1px;
  }

  .card-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  /* Footer */

  .foot {
    flex: none;
    border-top: var(--edge);
  }

  .foot .wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 24px;
    padding-top: 20px;
    padding-bottom: 28px;
    font-size: 12px;
    color: var(--plu-muted);
  }

  .foot a {
    color: var(--plu-muted);
    text-decoration: none;
    border-bottom: 1px solid var(--plu-height-2);
  }

  .foot a:hover {
    color: var(--plu-highlight);
  }

  @media (max-width: 900px) {
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 560px) {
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
      padding: 56px 0 44px;
    }

    .actions .action {
      flex: 1 1 100%;
    }

    .cards {
      grid-template-columns: 1fr;
    }

    .card {
      min-height: 0;
      padding: 18px;
    }

    .card-value {
      margin-top: 14px;
      font-size: 20px;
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
        <h1 class="title">Wisp</h1>
        <p class="lede">The tunnel service for Plutonium. Wisp carries <strong>TCP and UDP</strong> streams from the browser over one WebSocket.</p>
        <div class="actions">
          <a class="action" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
          <a class="action ghost" href="/health">Health endpoint</a>
        </div>
      </div>
    </div>
  </main>

  <section class="health" aria-labelledby="health-title">
    <div class="wrap">
      <div class="health-head">
        <h2 class="health-title" id="health-title">Service health</h2>
        <p class="health-note" id="health-note">Checking…</p>
      </div>

      <div class="cards">
        <article class="card">
          <p class="card-label">Status</p>
          <p class="card-value" id="stat-status" data-state="loading"><span class="dot" aria-hidden="true"></span><span id="stat-status-text">Checking</span></p>
          <p class="card-note">Read from /health</p>
        </article>

        <article class="card">
          <p class="card-label">Response time</p>
          <p class="card-value" id="stat-latency">—</p>
          <p class="card-note">Round trip to this Worker</p>
        </article>

        <article class="card">
          <p class="card-label">Edge region</p>
          <p class="card-value" id="stat-region">—</p>
          <p class="card-note">Cloudflare data centre</p>
        </article>

        <article class="card">
          <p class="card-label">Edge location</p>
          <p class="card-value" id="stat-place">—</p>
          <p class="card-note">City and country of the edge</p>
        </article>

        <article class="card">
          <p class="card-label">HTTP version</p>
          <p class="card-value" id="stat-http">—</p>
          <p class="card-note">Protocol of this request</p>
        </article>

        <article class="card">
          <p class="card-label">TLS</p>
          <p class="card-value" id="stat-tls">—</p>
          <p class="card-note">Encryption of the connection</p>
        </article>

        <article class="card">
          <p class="card-label">Protocols</p>
          <p class="card-value">TCP · UDP</p>
          <p class="card-note">What Wisp will carry</p>
        </article>

        <article class="card">
          <p class="card-label">Transport</p>
          <p class="card-value">WebSocket</p>
          <p class="card-note">One socket for all streams</p>
        </article>

        <article class="card">
          <p class="card-label">Last check</p>
          <p class="card-value" id="stat-checked">—</p>
          <p class="card-note">Local time of the last poll</p>
        </article>

        <article class="card">
          <p class="card-label">Checks</p>
          <p class="card-value" id="stat-count">0</p>
          <p class="card-note">Health polls in this session</p>
        </article>
      </div>
    </div>
  </section>

  <footer class="foot">
    <div class="wrap">
      <span>Wisp is a service of Plutonium Network.</span>
      <a href="/health">/health</a>
    </div>
  </footer>

  <script>
    (function () {
      var statusEl = document.getElementById('stat-status');
      var statusText = document.getElementById('stat-status-text');
      var latencyEl = document.getElementById('stat-latency');
      var regionEl = document.getElementById('stat-region');
      var placeEl = document.getElementById('stat-place');
      var httpEl = document.getElementById('stat-http');
      var tlsEl = document.getElementById('stat-tls');
      var checkedEl = document.getElementById('stat-checked');
      var countEl = document.getElementById('stat-count');
      var noteEl = document.getElementById('health-note');
      var checks = 0;

      function pad(n) {
        return n < 10 ? '0' + n : '' + n;
      }

      function setState(state) {
        statusEl.setAttribute('data-state', state);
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
            var edge = data.edge || {};

            setState(data.status === 'ok' ? 'ok' : 'down');
            statusText.textContent = data.status === 'ok' ? 'Operational' : 'Degraded';
            latencyEl.textContent = ms + ' ms';
            regionEl.textContent = edge.colo || '—';
            placeEl.textContent = [edge.city, edge.country].filter(Boolean).join(', ') || '—';
            httpEl.textContent = edge.http_protocol || '—';
            tlsEl.textContent = edge.tls_version || '—';

            var at = new Date(data.time);
            checkedEl.textContent = pad(at.getHours()) + ':' + pad(at.getMinutes()) + ':' + pad(at.getSeconds());

            checks += 1;
            countEl.textContent = checks;
            noteEl.textContent = 'Live · every 15 s';
          })
          .catch(function () {
            setState('down');
            statusText.textContent = 'Unreachable';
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
      const cf = request.cf || {}
      const body = JSON.stringify({
        status: 'ok',
        service: 'wisp',
        stage: 'holder',
        transport: 'websocket',
        protocols: ['tcp', 'udp'],
        edge: {
          colo: cf.colo ?? null,
          city: cf.city ?? null,
          country: cf.country ?? null,
          http_protocol: cf.httpProtocol ?? null,
          tls_version: cf.tlsVersion ?? null,
        },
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
    return new Response(request.method === 'HEAD' ? null : PAGE, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    })
  },
}
