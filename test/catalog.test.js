import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalog } from '../src/catalog.js';
import { config } from '../src/config.js';

const testConfig = { ...config, directoryEnabled: false };

test('exposes the curated catalogue with unique ids and no upstream urls', () => {
  const catalog = createCatalog({ config: testConfig });
  const { channels, total } = catalog.list({ limit: 100 });

  assert.ok(total >= 20, `expected the curated set, got ${total}`);
  assert.equal(new Set(channels.map((channel) => channel.id)).size, channels.length);
  assert.ok(channels.every((channel) => channel.streamUrl.startsWith('/v1/channels/')));
  assert.ok(channels.every((channel) => !('url' in channel)));
  assert.ok(channels.every((channel) => channel.providerLabel));
});

test('filters by genre, provider and free text', () => {
  const catalog = createCatalog({ config: testConfig });

  const country = catalog.list({ genre: 'country' });
  assert.ok(country.channels.length >= 5);
  assert.ok(country.channels.every((channel) => channel.genre === 'country'));

  const paradise = catalog.list({ provider: 'radioparadise' });
  assert.ok(paradise.channels.length >= 4);
  assert.ok(paradise.channels.every((channel) => channel.provider === 'radioparadise'));

  const fipRock = catalog.list({ q: 'fip rock' });
  assert.ok(fipRock.channels.some((channel) => channel.id === 'fip:rock'));

  const nothing = catalog.list({ genre: 'polka' });
  assert.equal(nothing.total, 0);
});

test('pages with an opaque cursor', () => {
  const catalog = createCatalog({ config: testConfig });
  const first = catalog.list({ limit: 5 });

  assert.equal(first.channels.length, 5);
  assert.equal(first.nextCursor, '5');

  const second = catalog.list({ limit: 5, cursor: first.nextCursor });
  assert.equal(second.channels.length, 5);
  assert.notEqual(second.channels[0].id, first.channels[0].id);
});

test('returns an empty page past the end', () => {
  const catalog = createCatalog({ config: testConfig });
  const page = catalog.list({ limit: 10, cursor: '9999' });
  assert.equal(page.channels.length, 0);
  assert.equal(page.nextCursor, null);
});

test('looks up channels by id and reports unknown ones', () => {
  const catalog = createCatalog({ config: testConfig });
  const channel = catalog.get('rp:2');

  assert.equal(channel.name, 'RockIt!');
  assert.equal(channel.metadata, 'radioparadise');
  assert.equal(catalog.get('nope:1'), null);
});

test('counts genres and providers', () => {
  const catalog = createCatalog({ config: testConfig });
  const genres = catalog.genres();
  const providers = catalog.providers();

  assert.ok(genres.some((entry) => entry.genre === 'rock'));
  assert.equal(providers.length, 4);
  assert.ok(providers.every((provider) => provider.channels > 0));
});
