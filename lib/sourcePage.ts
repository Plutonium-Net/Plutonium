/**
 * The source test page served at /test/source on the music API.
 *
 * Enter a MAPI base URL (or a proxy base such as the API Worker's /music
 * prefix), and try to load the Rickroll stream through it. On success the
 * page also shows an audio player pointed at the same stream URL.
 */

export const sourceHostTestPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Source playback test · Plutonium Music API</title>
<meta name="theme-color" content="#050505">
<link rel="icon" type="image/png" href="/favicon.png">
<style>
  :root {
    color-scheme: dark;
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

  [hidden] {
    display: none !important;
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

  .top {
    border-bottom: var(--edge);
  }

  .top .wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: 64px;
  }

  .brand {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .top-links {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .top a {
    color: var(--plu-muted);
    font-size: 13px;
    text-decoration: none;
  }

  .top a:hover {
    color: var(--plu-highlight);
  }

  .hero {
    padding: clamp(48px, 10vh, 88px) 0 36px;
    text-align: center;
  }

  .title {
    margin: 0;
    font-size: clamp(36px, 7vw, 56px);
    font-weight: 600;
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .lede {
    margin: 18px auto 0;
    max-width: 58ch;
    font-size: 15px;
    color: var(--plu-muted);
  }

  .panel {
    padding: 0 0 28px;
  }

  .panel-title {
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
    flex: none;
    font-size: 13.5px;
    color: var(--plu-muted);
  }

  .row-value {
    margin: 0;
    min-width: 0;
    font-family: var(--mono);
    font-size: 13px;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .row-value[data-state='down'],
  .row-value[data-state='loading'] {
    color: var(--plu-muted);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 18px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .label {
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--plu-muted);
  }

  input[type='text'] {
    width: 100%;
    height: 42px;
    padding: 0 14px;
    border: var(--edge);
    border-radius: 10px;
    background: var(--plu-base);
    color: var(--plu-highlight);
    font: inherit;
    font-size: 13px;
    font-family: var(--mono);
    outline: none;
  }

  input[type='text']:focus {
    border-color: var(--plu-muted);
  }

  input::placeholder {
    color: var(--plu-muted);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 38px;
    padding: 0 16px;
    border: var(--edge);
    border-radius: 999px;
    background: transparent;
    color: var(--plu-highlight);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    transition: border-color 0.14s ease, background-color 0.14s ease, opacity 0.14s ease;
  }

  .btn:hover {
    border-color: var(--plu-muted);
    background: var(--plu-height-2);
  }

  .btn.primary {
    border-color: var(--plu-highlight);
    background: var(--plu-highlight);
    color: var(--plu-base);
  }

  .btn.primary:hover {
    opacity: 0.82;
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .btn:focus-visible,
  .top a:focus-visible,
  input:focus-visible {
    outline: 1px solid var(--plu-highlight);
    outline-offset: 2px;
  }

  .note {
    margin: 0;
    color: var(--plu-muted);
    font-size: 12.5px;
    line-height: 1.5;
  }

  audio {
    width: min(100%, 440px);
    height: 36px;
  }

  .pre {
    margin: 0;
    padding: 16px 18px;
    border-top: var(--edge);
    max-height: 360px;
    overflow: auto;
    color: var(--plu-muted);
    font-family: var(--mono);
    font-size: 12.5px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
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

  @media (max-width: 560px) {
    .hero {
      padding: 44px 0 28px;
    }

    .row {
      align-items: flex-start;
      flex-direction: column;
      gap: 4px;
      padding: 12px 14px;
    }

    .row-value {
      text-align: left;
    }

    .form {
      padding: 14px;
    }
  }
</style>
</head>
<body>
  <header class="top">
    <div class="wrap">
      <p class="brand">Music</p>
      <nav class="top-links" aria-label="Music pages">
        <a href="/">Status</a>
        <a href="/test">Cookie test</a>
        <a href="https://plutoniumnet.work/">plutoniumnet.work</a>
      </nav>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1 class="title">Source test</h1>
      <p class="lede">Enter a base URL and try to load the Rickroll through it.</p>
    </section>

    <section class="panel" aria-labelledby="url-title">
      <h2 class="panel-title" id="url-title">Source URL</h2>
      <div class="box form">
        <label class="field" for="url">
          <span class="label">Base URL</span>
          <input type="text" id="url" placeholder="https://api.plutoniumnet.work/music" spellcheck="false" autocomplete="off" autocapitalize="off">
        </label>
        <div class="actions">
          <button type="button" class="btn primary" id="run">Load Rickroll</button>
        </div>
        <p class="note">Use a MAPI base such as https://mapi-asia.plutoniumnet.work, or a proxy base such as https://api.plutoniumnet.work/music. The server requests the first 64 KB of the stream for dQw4w9WgXcQ through this URL.</p>
      </div>
    </section>

    <section class="panel" aria-labelledby="result-title">
      <h2 class="panel-title" id="result-title">Test result</h2>
      <div class="box">
        <div class="row">
          <p class="row-label">Status</p>
          <p class="row-value" id="res-status" data-state="loading">Ready</p>
        </div>
        <div class="row">
          <p class="row-label">Time</p>
          <p class="row-value" id="res-time">-</p>
        </div>
        <div class="row" id="res-audio-row" hidden>
          <p class="row-label">Player</p>
          <audio id="res-audio" controls preload="none"></audio>
        </div>
        <pre class="pre" id="res-output">Enter a base URL and press Load Rickroll.</pre>
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap">
      <a href="https://github.com/Plutonium-Net/Plutonium/tree/Wisp">This project is 100% open source.</a>
      <span aria-hidden="true">·</span>
      <a href="https://github.com/Plutonium-Net/Plutonium/blob/License/LICENSE">Plutonium License (PL) v1.0</a>
    </div>
  </footer>

  <script>
    (function () {
      var byId = function (id) { return document.getElementById(id); };
      var urlEl = byId('url');
      var runEl = byId('run');
      var statusEl = byId('res-status');
      var timeEl = byId('res-time');
      var outputEl = byId('res-output');
      var audioRowEl = byId('res-audio-row');
      var audioEl = byId('res-audio');

      function setStatus(text, state) {
        statusEl.textContent = text;
        statusEl.setAttribute('data-state', state || 'loading');
      }

      function hideAudio() {
        try {
          audioEl.pause();
          audioEl.removeAttribute('src');
          audioEl.load();
        } catch (e) {}
        audioRowEl.hidden = true;
      }

      function runTest() {
        var url = urlEl.value.trim();
        if (!url) {
          setStatus('Enter a base URL', 'down');
          hideAudio();
          outputEl.textContent = 'Paste a base URL, for example https://api.plutoniumnet.work/music.';
          return;
        }
        setStatus('Loading...', 'loading');
        timeEl.textContent = '-';
        hideAudio();
        outputEl.textContent = 'Loading the Rickroll through ' + url + '...';
        runEl.disabled = true;
        var started = performance.now();
        fetch('/api/music/source-host/test', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url: url })
        })
          .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
              return data;
            });
          })
          .then(function (data) {
            timeEl.textContent = Math.round(performance.now() - started) + ' ms';
            setStatus(data.ok ? 'Passed' : 'Failed', data.ok ? 'ok' : 'down');
            var lines = [];
            lines.push('Base: ' + data.base);
            lines.push('API: ' + data.apiBase);
            lines.push('Stream: ' + data.streamUrl);
            lines.push('HTTP: ' + (data.status === null ? '-' : data.status) + ' in ' + data.durationMs + ' ms');
            if (data.contentType) lines.push('Content-Type: ' + data.contentType);
            if (data.contentRange) lines.push('Content-Range: ' + data.contentRange);
            if (data.ok) {
              lines.push('Loaded: ' + data.bytes + ' bytes');
              lines.push('', 'The server got audio through this URL. Press play to load the Rickroll through it.');
              audioEl.src = data.streamUrl;
              audioRowEl.hidden = false;
            } else {
              if (data.error) lines.push('', 'Error:', data.error);
              if (data.snippet) lines.push('', 'Response snippet:', data.snippet);
            }
            outputEl.textContent = lines.join(String.fromCharCode(10));
          })
          .catch(function (err) {
            timeEl.textContent = Math.round(performance.now() - started) + ' ms';
            setStatus('Test failed', 'down');
            hideAudio();
            outputEl.textContent = err.message;
          })
          .finally(function () {
            runEl.disabled = false;
          });
      }

      runEl.addEventListener('click', runTest);
      urlEl.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          runTest();
        }
      });
    })();
  </script>
</body>
</html>
`;
