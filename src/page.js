/**
 * Stelena holder page.
 *
 * One page: a small header, a centred hero, and one bordered box of four
 * health rows. The rows read /health every 15 seconds. The styles and markup
 * follow the Wisp holder page. The file is CommonJS because the bot runs as
 * CommonJS on Node.
 */

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Plutonium Network Stelena API</title>
<meta name="theme-color" content="#050505">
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
    max-width: 820px;
    margin: 0 auto;
    padding: 0 24px;
  }

  /* Header */

  .top {
    border-bottom: var(--edge);
  }

  .top .wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 64px;
  }

  .brand {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .top a {
    color: var(--plu-muted);
    font-size: 13px;
    text-decoration: none;
  }

  .top a:hover {
    color: var(--plu-highlight);
  }

  /* Hero */

  .hero {
    padding: clamp(64px, 14vh, 128px) 0 clamp(56px, 10vh, 96px);
    text-align: center;
  }

  .title {
    margin: 0;
    font-size: clamp(40px, 8vw, 64px);
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .lede {
    margin: 20px auto 0;
    max-width: 54ch;
    font-size: 15px;
    color: var(--plu-muted);
  }

  .lede strong {
    color: var(--plu-highlight);
    font-weight: 500;
    white-space: nowrap;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 42px;
    margin: 32px 0 0;
    padding: 0 20px;
    border: var(--edge);
    border-radius: 999px;
    background: var(--plu-height-1);
    color: var(--plu-highlight);
    font-size: 13px;
    text-decoration: none;
    transition: border-color 0.16s ease;
  }

  .action:hover {
    border-color: var(--plu-muted);
  }

  .action:focus-visible,
  .top a:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 3px;
  }

  /* Health */

  .health {
    padding: 0 0 72px;
  }

  .health-title {
    margin: 0 0 10px;
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  .box {
    border: var(--edge);
    border-radius: 12px;
    background: var(--plu-height-1);
    overflow: hidden;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 18px;
    border-top: var(--edge);
  }

  .row:first-child {
    border-top: 0;
  }

  .row-label {
    margin: 0;
    font-size: 13.5px;
    color: var(--plu-muted);
  }

  .row-value {
    margin: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 13.5px;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    border: 1px solid var(--plu-highlight);
    background: transparent;
  }

  .row-value[data-state='ok'] .dot {
    background: var(--plu-highlight);
  }

  .row-value[data-state='down'] {
    color: var(--plu-muted);
  }

  .row-value[data-state='down'] .dot {
    border-color: var(--plu-muted);
    border-radius: 1px;
  }

  .row-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  .foot {
    margin-top: auto;
    border-top: var(--edge);
  }

  .foot .wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px 10px;
    padding-top: 20px;
    padding-bottom: 24px;
    font-size: 12.5px;
    color: var(--plu-muted);
    text-align: center;
  }

  .foot a {
    color: var(--plu-muted);
    text-decoration: none;
    border-bottom: 1px solid var(--plu-height-2);
  }

  .foot a:hover {
    color: var(--plu-highlight);
    border-color: var(--plu-muted);
  }

  .foot a:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 2px;
  }

  .foot .sep {
    color: var(--plu-height-2);
    user-select: none;
  }

  @media (max-width: 520px) {
    .hero {
      padding: 56px 0 48px;
    }

    .row {
      padding: 13px 14px;
    }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="wrap">
      <p class="brand">Stelena</p>
      <a href="https://plutoniumnet.work/">plutoniumnet.work</a>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1 class="title">Stelena</h1>
      <p class="lede">Discord bot for Plutonium Network, with a small <strong>HTTP API</strong> for status and verification.</p>
      <a class="action" href="https://plutoniumnet.work/">Back to plutoniumnet.work</a>
    </section>

    <section class="health" aria-labelledby="health-title">
      <h2 class="health-title" id="health-title">Service health</h2>
      <div class="box">
        <div class="row">
          <p class="row-label">Status</p>
          <p class="row-value" id="stat-status" data-state="loading"><span class="dot" aria-hidden="true"></span><span id="stat-status-text">Checking</span></p>
        </div>
        <div class="row">
          <p class="row-label">Response time</p>
          <p class="row-value" id="stat-latency">-</p>
        </div>
        <div class="row">
          <p class="row-label">Uptime</p>
          <p class="row-value" id="stat-uptime">-</p>
        </div>
        <div class="row">
          <p class="row-label">Last check</p>
          <p class="row-value" id="stat-checked">-</p>
        </div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap">
      <a href="https://github.com/Plutonium-Net/Plutonium/tree/Wisp">This project is 100% open source.</a>
      <span class="sep" aria-hidden="true">·</span>
      <a href="https://github.com/Plutonium-Net/Plutonium/blob/License/LICENSE">Plutonium License (PL) v1.0</a>
    </div>
  </footer>

  <script>
    (function () {
      var statusEl = document.getElementById('stat-status');
      var statusText = document.getElementById('stat-status-text');
      var latencyEl = document.getElementById('stat-latency');
      var uptimeEl = document.getElementById('stat-uptime');
      var checkedEl = document.getElementById('stat-checked');

      function pad(n) {
        return n < 10 ? '0' + n : '' + n;
      }

      function uptime(seconds) {
        if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '-';
        var total = Math.floor(seconds);
        var days = Math.floor(total / 86400);
        var hours = Math.floor((total % 86400) / 3600);
        var minutes = Math.floor((total % 3600) / 60);
        if (days > 0) return days + 'd ' + pad(hours) + 'h';
        if (hours > 0) return hours + 'h ' + pad(minutes) + 'm';
        return minutes + 'm ' + pad(total % 60) + 's';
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
            var ok = data.status === 'ok';

            statusEl.setAttribute('data-state', ok ? 'ok' : 'down');
            statusText.textContent = ok ? 'Operational' : (data.status === 'starting' ? 'Starting' : 'Degraded');
            latencyEl.textContent = ms + ' ms';
            uptimeEl.textContent = uptime(data.uptime_s);

            var at = new Date(data.time);
            checkedEl.textContent = pad(at.getHours()) + ':' + pad(at.getMinutes()) + ':' + pad(at.getSeconds());
          })
          .catch(function () {
            statusEl.setAttribute('data-state', 'down');
            statusText.textContent = 'Unreachable';
          });
      }

      check();
      setInterval(check, 15000);
    })();
  </script>
</body>
</html>
`

function renderPage() {
  return PAGE
}

module.exports = { renderPage }
