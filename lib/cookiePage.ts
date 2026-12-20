/**
 * The quick cookie test page served at /test on the music API.
 *
 * Paste a cookie source, save it on this server, and run yt-dlp with it.
 * Styled like the status page: same five colours, no web fonts.
 */

export const cookieTestPage = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Cookie test · Plutonium Music API</title>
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

  .row-value[data-state='down'] {
    color: var(--plu-muted);
  }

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

  textarea,
  input[type='text'] {
    width: 100%;
    padding: 12px 14px;
    border: var(--edge);
    border-radius: 10px;
    background: var(--plu-base);
    color: var(--plu-highlight);
    font: inherit;
    font-size: 13px;
    outline: none;
  }

  textarea {
    min-height: 180px;
    resize: vertical;
    font-family: var(--mono);
    line-height: 1.5;
  }

  input[type='text'] {
    height: 42px;
  }

  textarea:focus,
  input[type='text']:focus {
    border-color: var(--plu-muted);
  }

  textarea::placeholder,
  input::placeholder {
    color: var(--plu-muted);
  }

  .file-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    color: var(--plu-muted);
    font-size: 12.5px;
  }

  input[type='file'] {
    max-width: 100%;
    color: var(--plu-muted);
    font: inherit;
    font-size: 12.5px;
  }

  input[type='file']::file-selector-button {
    height: 34px;
    margin-right: 10px;
    padding: 0 12px;
    border: var(--edge);
    border-radius: 999px;
    background: transparent;
    color: var(--plu-highlight);
    font: inherit;
    font-size: 12.5px;
    cursor: pointer;
  }

  input[type='file']::file-selector-button:hover {
    border-color: var(--plu-muted);
  }

  .check {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    color: var(--plu-muted);
    font-size: 13px;
    cursor: pointer;
  }

  .check input {
    margin-top: 3px;
    accent-color: var(--plu-highlight);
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

  .btn:focus-visible,
  .top a:focus-visible,
  textarea:focus-visible,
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
        <a href="/test/source">Source host</a>
        <a href="https://plutoniumnet.work/">plutoniumnet.work</a>
      </nav>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <h1 class="title">Cookie test</h1>
      <p class="lede">Paste a YouTube cookie source, save it on this server, and test yt-dlp with the saved cookies.</p>
    </section>

    <section class="panel" aria-labelledby="server-title">
      <h2 class="panel-title" id="server-title">Server</h2>
      <div class="box">
        <div class="row">
          <p class="row-label">Cookie file</p>
          <p class="row-value" id="cookie-path">-</p>
        </div>
        <div class="row">
          <p class="row-label">Cookies saved</p>
          <p class="row-value" id="cookie-count">-</p>
        </div>
        <div class="row">
          <p class="row-label">yt-dlp</p>
          <p class="row-value" id="ytdlp">-</p>
        </div>
        <div class="row">
          <p class="row-label">YTM base</p>
          <p class="row-value" id="ytm-base">-</p>
        </div>
      </div>
    </section>

    <section class="panel" aria-labelledby="source-title">
      <h2 class="panel-title" id="source-title">Cookie source</h2>
      <div class="box form">
        <label class="field" for="source">
          <span class="label">Paste cookies</span>
          <textarea id="source" rows="9" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="Cookie header: SID=...; HSID=...;&#10;&#10;Or paste a Netscape cookies.txt file, or a JSON cookie export."></textarea>
        </label>
        <div class="file-row">
          <input type="file" id="file" accept=".txt,.json,text/plain,application/json">
          <span>Loads the file into the box above.</span>
        </div>
        <label class="field" for="target">
          <span class="label">Test target</span>
          <input type="text" id="target" value="dQw4w9WgXcQ" placeholder="Video ID, YouTube URL, or search query" spellcheck="false" autocomplete="off" autocapitalize="off">
        </label>
        <label class="check">
          <input type="checkbox" id="download">
          <span>Download the audio for the test (slower, proves the bytes work)</span>
        </label>
        <div class="actions">
          <button type="button" class="btn primary" id="save-test">Save and test</button>
          <button type="button" class="btn" id="save">Save cookies</button>
          <button type="button" class="btn" id="test">Test saved</button>
          <button type="button" class="btn" id="clear">Clear cookies</button>
        </div>
        <p class="note">Cookies are saved in Netscape format, which yt-dlp reads. Raw Cookie headers and JSON exports are converted for .youtube.com.</p>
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
        <div class="row" id="res-file-row" hidden>
          <p class="row-label">Audio file</p>
          <a class="btn primary" id="res-download" download>Download</a>
        </div>
        <pre class="pre" id="res-output">Paste a cookie source and press Save and test.</pre>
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
      var sourceEl = byId('source');
      var targetEl = byId('target');
      var downloadEl = byId('download');
      var statusEl = byId('res-status');
      var timeEl = byId('res-time');
      var outputEl = byId('res-output');
      var fileRowEl = byId('res-file-row');
      var resDownloadEl = byId('res-download');

      function setStatus(text, state) {
        statusEl.textContent = text;
        statusEl.setAttribute('data-state', state || 'loading');
      }

      function hideDownload() {
        fileRowEl.hidden = true;
        resDownloadEl.removeAttribute('href');
        resDownloadEl.textContent = 'Download';
      }

      function paintServer(data) {
        if (!data) return;
        byId('cookie-path').textContent = data.path || '-';
        if (!data.exists) {
          byId('cookie-count').textContent = 'None';
        } else {
          var when = data.updatedAt ? ' · ' + new Date(data.updatedAt).toLocaleString() : '';
          byId('cookie-count').textContent = data.count + ' saved' + when;
        }
        if (data.ytdlp !== undefined) byId('ytdlp').textContent = data.ytdlp || 'Not found';
        if (data.ytmBase !== undefined) byId('ytm-base').textContent = data.ytmBase || 'Not set';
      }

      function refresh() {
        return fetch('/api/music/cookies', { cache: 'no-store' })
          .then(function (res) { return res.json(); })
          .then(paintServer)
          .catch(function () {});
      }

      function request(method, url, body) {
        var init = { method: method };
        if (body) {
          init.headers = { 'content-type': 'application/json' };
          init.body = JSON.stringify(body);
        }
        return fetch(url, init).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
            return data;
          });
        });
      }

      byId('file').addEventListener('change', function (event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          sourceEl.value = String(reader.result || '');
          setStatus('Loaded ' + file.name, 'ok');
        };
        reader.onerror = function () { setStatus('Could not read that file', 'down'); };
        reader.readAsText(file);
      });

      byId('save').addEventListener('click', function () {
        var source = sourceEl.value;
        if (!source.trim()) {
          setStatus('Paste a cookie source first', 'down');
          return;
        }
        setStatus('Saving...', 'loading');
        request('POST', '/api/music/cookies', { source: source })
          .then(function (data) {
            paintServer(data);
            setStatus('Saved ' + data.count + ' cookies', 'ok');
            outputEl.textContent = 'Saved ' + data.count + ' cookies to ' + data.path;
          })
          .catch(function (err) {
            setStatus('Save failed', 'down');
            outputEl.textContent = err.message;
          });
      });

      function runTest(withSource) {
        var source = sourceEl.value;
        var body = { target: targetEl.value, download: downloadEl.checked };
        if (withSource) {
          if (!source.trim()) {
            setStatus('Paste a cookie source first', 'down');
            return;
          }
          body.source = source;
        }
        setStatus('Testing...', 'loading');
        timeEl.textContent = '-';
        hideDownload();
        outputEl.textContent = 'Running yt-dlp...';
        var started = performance.now();
        request('POST', '/api/music/cookies/test', body)
          .then(function (data) {
            refresh();
            paintServer({ path: data.cookiePath, exists: data.cookies > 0, count: data.cookies, updatedAt: null });
            timeEl.textContent = Math.round(performance.now() - started) + ' ms';
            setStatus(data.ok ? 'Passed' : 'Failed', data.ok ? 'ok' : 'down');
            var lines = [];
            lines.push('Target: ' + data.target);
            lines.push('Used saved cookies: ' + (data.usedCookies ? 'yes' : 'no') + ' (' + data.cookies + ' cookies)');
            if (data.timedOut) lines.push('yt-dlp timed out.');
            if (data.output) lines.push('', 'Output:', data.output);
            if (data.error) lines.push('', 'Error:', data.error);
            if (data.files && data.files.length) {
              lines.push('', 'Downloaded: ' + data.files.map(function (f) {
                return f.name + ' (' + f.bytes + ' bytes)';
              }).join(', '));
            }
            if (data.downloadUrl) {
              lines.push('', 'The file is kept for 10 minutes. Press Download to save it.');
              resDownloadEl.textContent = 'Download ' + (data.downloadName || 'audio file');
              resDownloadEl.href = data.downloadUrl;
              fileRowEl.hidden = false;
            }
            outputEl.textContent = lines.join(String.fromCharCode(10));
          })
          .catch(function (err) {
            timeEl.textContent = Math.round(performance.now() - started) + ' ms';
            setStatus('Test failed', 'down');
            hideDownload();
            outputEl.textContent = err.message;
          });
      }

      byId('save-test').addEventListener('click', function () { runTest(true); });
      byId('test').addEventListener('click', function () { runTest(false); });
      byId('clear').addEventListener('click', function () {
        setStatus('Clearing...', 'loading');
        hideDownload();
        request('DELETE', '/api/music/cookies')
          .then(function (data) {
            paintServer(data);
            setStatus('Cleared', 'ok');
            outputEl.textContent = 'Removed ' + data.path;
          })
          .catch(function (err) {
            setStatus('Clear failed', 'down');
            outputEl.textContent = err.message;
          });
      });

      refresh();
    })();
  </script>
</body>
</html>
`;
