import { Readable } from 'node:stream';
import { json } from './util.js';

/**
 * Pipes the upstream stream to the listener.
 *
 * - `Icy-MetaData` is never sent upstream, so listeners receive clean audio.
 * - Both directions are torn down together: no zombie upstream connection outlives
 *   the listener, and no half-open response outlives the upstream.
 */
export function proxyAudio(req, res, channel, { config, fetchImpl = fetch, cors = {} }) {
  return new Promise((resolve) => {
    const controller = new AbortController();
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    res.on('close', () => {
      controller.abort();
      finish();
    });
    req.on('error', () => controller.abort());

    void (async () => {
      let response;
      const headerTimer = setTimeout(() => controller.abort(), config.upstreamProbeMs);

      try {
        response = await fetchImpl(channel.url, {
          headers: { 'user-agent': config.userAgent, accept: '*/*' },
          signal: controller.signal,
          redirect: 'follow'
        });
      } catch {
        clearTimeout(headerTimer);
        if (!res.headersSent) json(res, 504, { error: 'upstream_timeout', channel: channel.id }, cors);
        finish();
        return;
      }

      clearTimeout(headerTimer);

      if (!response.ok || !response.body) {
        try {
          await response.body?.cancel();
        } catch {
          /* nothing to drain */
        }
        if (!res.headersSent) {
          json(res, 502, { error: 'upstream_error', status: response.status, channel: channel.id }, cors);
        }
        finish();
        return;
      }

      res.writeHead(200, {
        'content-type': response.headers.get('content-type') || 'audio/mpeg',
        'cache-control': 'no-store',
        'accept-ranges': 'none',
        'icy-name': response.headers.get('icy-name') || channel.name,
        ...cors
      });

      const body = Readable.fromWeb(response.body);
      body.on('error', () => {
        controller.abort();
        res.destroy();
      });
      res.on('close', () => {
        body.destroy();
        controller.abort();
      });
      res.on('finish', finish);
      body.pipe(res);
    })();
  });
}
