import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';

async function start(options = {}) {
  const app = createApp({
    config: {
      ...config,
      directoryEnabled: false,
      requestsPerMinute: 10000,
      ...options
    }
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();

  return {
    ...app,
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => app.server.close(resolve))
  };
}

test('lists channels with cache and CORS headers', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels?limit=5`, {
      headers: { origin: 'http://localhost:5173' }
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.channels.length, 5);
    assert.ok(body.total >= 20);
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    assert.match(response.headers.get('cache-control'), /max-age/);
  } finally {
    await app.close();
  }
});

test('omits CORS for an origin that is not allowed', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels`, {
      headers: { origin: 'https://evil.example' }
    });
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  } finally {
    await app.close();
  }
});

test('answers preflight', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels`, {
      method: 'OPTIONS',
      headers: { origin: 'http://localhost:5173' }
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  } finally {
    await app.close();
  }
});

test('returns one channel by encoded id', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels/rp%3A2`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.channel.id, 'rp:2');
    assert.equal(body.channel.name, 'RockIt!');
    assert.equal(body.channel.streamUrl, '/v1/channels/rp%3A2/stream');
  } finally {
    await app.close();
  }
});

test('serves station art and advertises it on channels', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels/181%3Arock`);
    const body = await response.json();
    assert.equal(body.channel.image, '/art/rock-181.jpg');

    const art = await fetch(`${app.base}${body.channel.image}`);
    assert.equal(art.status, 200);
    assert.equal(art.headers.get('content-type'), 'image/jpeg');
    assert.match(art.headers.get('cache-control'), /max-age=604800/);
    assert.ok((await art.arrayBuffer()).byteLength > 5000);

    const missing = await fetch(`${app.base}/art/not-a-file.jpg`);
    assert.equal(missing.status, 404);
  } finally {
    await app.close();
  }
});

test('404s an unknown channel', async () => {
  const app = await start();
  try {
    const response = await fetch(`${app.base}/v1/channels/nope%3A1`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error, 'unknown_channel');
  } finally {
    await app.close();
  }
});

test('lists genres and providers', async () => {
  const app = await start();
  try {
    const genres = await (await fetch(`${app.base}/v1/genres`)).json();
    const providers = await (await fetch(`${app.base}/v1/providers`)).json();

    assert.ok(genres.genres.some((entry) => entry.genre === 'lofi'));
    assert.equal(providers.providers.length, 4);
  } finally {
    await app.close();
  }
});

test('answers healthz at the root and at /healthz', async () => {
  const app = await start();
  try {
    const root = await fetch(`${app.base}/`);
    const rootBody = await root.json();
    assert.equal(root.status, 200);
    assert.equal(rootBody.ok, true);
    assert.equal(rootBody.service, 'rapi');
    assert.ok(rootBody.channels >= 20);

    const health = await fetch(`${app.base}/healthz`);
    assert.equal(health.status, 200);

    const status = await (await fetch(`${app.base}/v1/status`)).json();
    assert.equal(status.ok, true);
    assert.equal(status.streams.max, config.maxStreams);
    assert.ok(status.channels.total >= 20);
  } finally {
    await app.close();
  }
});

test('rejects unknown routes and methods', async () => {
  const app = await start();
  try {
    const missing = await fetch(`${app.base}/v1/nothing`);
    assert.equal(missing.status, 404);

    const method = await fetch(`${app.base}/v1/channels`, { method: 'POST' });
    assert.equal(method.status, 405);
  } finally {
    await app.close();
  }
});
