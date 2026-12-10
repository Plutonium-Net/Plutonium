/**
 * Wisp holder page.
 *
 * The layout copies the Plutonium client shell: an 8px page edge, a 46px
 * rounded bar at the top with read-outs, one bordered frame that scrolls, and
 * a dock of pills at the bottom. The frame holds the centred hero and the
 * health cards. No web font is used.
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
    --pad: 8px;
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
    height: 100vh;
    height: 100dvh;
    margin: 0;
    padding: var(--pad);
    display: flex;
    flex-direction: column;
    gap: var(--pad);
    background: var(--plu-base);
    color: var(--plu-highlight);
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }

  /* Top bar: one row of rounded zones, as in the client. */

  .bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--pad);
  }

  .zone {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 46px;
    min-width: 0;
    padding: 0 14px;
    border: var(--edge);
    border-radius: 12px;
    background: var(--plu-height-1);
  }

  .zone--logo {
    flex: 0 0 auto;
  }

  .logo {
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .logo-sep {
    width: 1px;
    height: 14px;
    background: var(--plu-height-2);
  }

  .logo-org {
    font-size: 10.5px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
    white-space: nowrap;
  }

  .zone--path {
    flex: 2 1 0;
    gap: 6px;
    font-size: 12.5px;
    color: var(--plu-muted);
    overflow: hidden;
    white-space: nowrap;
  }

  .path-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 2px;
    background: var(--plu-muted);
  }

  .path-here {
    color: var(--plu-highlight);
  }

  .path-tag {
    margin-left: 4px;
    padding: 1px 6px;
    border: 1px solid var(--plu-height-2);
    border-radius: 4px;
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .readouts {
    flex: 0 0 auto;
    display: flex;
    gap: var(--pad);
  }

  .zone--readout {
    flex: 0 0 auto;
    gap: 8px;
    padding: 0 12px;
  }

  .ro-label {
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .ro-value {
    font-family: var(--mono);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    color: var(--plu-highlight);
    white-space: nowrap;
  }

  .zone--readout[data-state='down'] .ro-value {
    color: var(--plu-muted);
  }

  /* Frame: one rounded panel, the only thing that scrolls. */

  .frame {
    flex: 1 1 auto;
    min-height: 0;
    border: var(--edge);
    border-radius: 12px;
    background: var(--plu-base);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: var(--plu-height-2) transparent;
  }

  .frame::-webkit-scrollbar {
    width: 10px;
  }

  .frame::-webkit-scrollbar-thumb {
    border: 3px solid var(--plu-base);
    border-radius: 999px;
    background: var(--plu-height-2);
  }

  .pad {
    width: 100%;
    max-width: 1120px;
    margin: 0 auto;
    padding: 0 clamp(20px, 4vw, 44px);
  }

  /* Hero */

  .hero {
    padding: clamp(56px, 10vh, 112px) 0 clamp(44px, 7vh, 76px);
    text-align: center;
  }

  .hero-inner {
    max-width: 700px;
    margin: 0 auto;
  }

  .title {
    margin: 0;
    font-size: clamp(44px, 8vw, 88px);
    font-weight: 600;
    line-height: 0.98;
    letter-spacing: -0.045em;
  }

  .lede {
    margin: 24px auto 0;
    max-width: 52ch;
    font-size: clamp(14px, 1.5vw, 16px);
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
    gap: var(--pad);
    margin: 32px 0 0;
  }

  /* Buttons are dark pills with a line, like the client's Sign in button. */
  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    padding: 0 20px;
    border: var(--edge);
    border-radius: 999px;
    background: var(--plu-height-1);
    color: var(--plu-highlight);
    font-size: 13px;
    font-weight: 500;
    text-decoration: none;
    transition: border-color 0.16s ease, background-color 0.16s ease;
  }

  .action:hover {
    border-color: var(--plu-muted);
    background: var(--plu-height-2);
  }

  .action.is-solid {
    border-color: var(--plu-highlight);
    background: var(--plu-highlight);
    color: var(--plu-base);
    font-weight: 600;
  }

  .action.is-solid:hover {
    opacity: 0.9;
  }

  .action:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 3px;
  }

  /* Health cards */

  .health {
    padding-bottom: clamp(48px, 8vh, 88px);
  }

  .health-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    margin: 0 0 14px;
  }

  .health-title {
    margin: 0;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .health-note {
    margin: 0;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--plu-muted);
  }

  .cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--pad);
  }

  .card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 128px;
    padding: 16px 16px 14px;
    border: var(--edge);
    border-radius: 12px;
    background: var(--plu-height-1);
    transition: border-color 0.16s ease, background-color 0.16s ease;
  }

  .card:hover {
    border-color: var(--plu-muted);
  }

  .card-label {
    margin: 0;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 400;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .card-value {
    margin: 14px 0 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 21px;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    color: var(--plu-highlight);
    overflow-wrap: anywhere;
  }

  .card-note {
    margin: 6px 0 0;
    font-size: 11.5px;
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

  .card-value[data-state='ok'] .dot,
  .zone--readout[data-state='ok'] .dot {
    background: var(--plu-highlight);
  }

  .card-value[data-state='down'],
  .card-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  .card-value[data-state='down'] .dot {
    border-color: var(--plu-muted);
    border-radius: 1px;
  }

  /* Dock */

  .dock {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--pad);
  }

  .dock-group {
    display: flex;
    align-items: center;
    gap: var(--pad);
    min-width: 0;
  }

  .dock-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 34px;
    padding: 0 12px;
    border: var(--edge);
    border-radius: 10px;
    background: var(--plu-height-1);
    color: var(--plu-highlight);
    font-size: 12.5px;
    font-weight: 500;
    text-decoration: none;
    white-space: nowrap;
    transition: border-color 0.16s ease, background-color 0.16s ease;
  }

  a.dock-pill:hover {
    border-color: var(--plu-muted);
    background: var(--plu-height-2);
  }

  .dock-pill:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 2px;
  }

  .dock-note {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--plu-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dock-note b {
    font-weight: 400;
    color: var(--plu-highlight);
  }

  @media (max-width: 1020px) {
    .zone--path {
      display: none;
    }

    .zone--logo {
      flex: 1 1 0;
    }
  }

  @media (max-width: 900px) {
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 720px) {
    .zone--readout:last-child {
      display: none;
    }

    .dock-note {
      display: none;
    }
  }

  @media (max-width: 560px) {
    .logo-org,
    .logo-sep {
      display: none;
    }

    .zone--readout {
      display: none;
    }

    .zone--logo {
      flex: 1 1 auto;
    }

    .hero {
      padding: 44px 0 36px;
    }

    .cards {
      grid-template-columns: 1fr;
    }

    .card {
      min-height: 0;
      padding: 14px;
    }

    .card-value {
      margin-top: 10px;
      font-size: 19px;
    }

    .actions .action {
      flex: 1 1 100%;
    }

    .dock-group .dock-pill {
      padding: 0 10px;
      font-size: 12px;
    }
  }
</style>
</head>
<body>
  <header class="bar">
    <div class="zone zone--logo">
      <span class="logo">Wisp</span>
      <span class="logo-sep" aria-hidden="true"></span>
      <span class="logo-org">Plutonium Network</span>
    </div>

    <div class="zone zone--path">
      <span class="path-dot" aria-hidden="true"></span>
      <span>plutoniumnet.work</span>
      <span>/</span>
      <span class="path-here">wisp</span>
      <span class="path-tag">holder</span>
    </div>

    <div class="readouts">
      <div class="zone zone--readout" id="bar-status" data-state="loading">
        <span class="dot" aria-hidden="true"></span>
        <span class="ro-value" id="bar-status-text">Checking</span>
      </div>
      <div class="zone zone--readout">
        <span class="ro-label">RTT</span>
        <span class="ro-value" id="bar-latency">—</span>
      </div>
      <div class="zone zone--readout">
        <span class="ro-label">Edge</span>
        <span class="ro-value" id="bar-region">—</span>
      </div>
    </div>
  </header>

  <main class="frame">
    <div class="pad">
      <section class="hero">
        <div class="hero-inner">
          <h1 class="title">Wisp</h1>
          <p class="lede">The tunnel service for Plutonium. Wisp carries <strong>TCP and UDP</strong> streams from the browser over one WebSocket.</p>
          <div class="actions">
            <a class="action is-solid" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
            <a class="action" href="/health">Health endpoint</a>
          </div>
        </div>
      </section>

      <section class="health" aria-labelledby="health-title">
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
      </section>
    </div>
  </main>

  <footer class="dock">
    <div class="dock-group">
      <span class="dock-pill"><span class="dot" aria-hidden="true"></span>TCP · UDP · WebSocket</span>
      <span class="dock-note">Wisp holder</span>
    </div>
    <div class="dock-group">
      <span class="dock-note">Build: <b>wisp-holder</b></span>
      <a class="dock-pill" href="https://plutoniumnet.work/">plutoniumnet.work</a>
      <a class="dock-pill" href="/health">/health</a>
    </div>
  </footer>

  <script>
    (function () {
      var barStatus = document.getElementById('bar-status');
      var barStatusText = document.getElementById('bar-status-text');
      var barLatency = document.getElementById('bar-latency');
      var barRegion = document.getElementById('bar-region');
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
            var ok = data.status === 'ok';

            barStatus.setAttribute('data-state', ok ? 'ok' : 'down');
            statusEl.setAttribute('data-state', ok ? 'ok' : 'down');
            barStatusText.textContent = ok ? 'Operational' : 'Degraded';
            statusText.textContent = ok ? 'Operational' : 'Degraded';

            barLatency.textContent = ms + ' ms';
            latencyEl.textContent = ms + ' ms';
            barRegion.textContent = edge.colo || '—';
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
            barStatus.setAttribute('data-state', 'down');
            statusEl.setAttribute('data-state', 'down');
            barStatusText.textContent = 'Offline';
            statusText.textContent = 'Unreachable';
            barLatency.textContent = '—';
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
