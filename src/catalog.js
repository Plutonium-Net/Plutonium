import { config as defaultConfig } from './config.js';
import { PROVIDERS, PROVIDER_BY_ID, STATIC_CHANNELS, radiobrowser } from './providers/index.js';
import { artUrl } from './art.js';

const GENRE_ORDER = ['rock', 'country', 'lofi', 'chill', 'eclectic'];

function rank(channel) {
  const index = GENRE_ORDER.indexOf(channel.genre);
  return index === -1 ? GENRE_ORDER.length : index;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(null).map(async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export function createCatalog(options = {}) {
  const config = options.config || defaultConfig;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now || (() => Date.now());

  const channels = new Map();
  const health = new Map();
  const inflight = new Map();
  const directory = { refreshedAt: 0, ok: false, count: 0, error: null };
  let timer = null;

  function add(channel) {
    channels.set(channel.id, { tags: [], codec: null, bitrate: null, ...channel, healthy: true });
  }

  for (const channel of options.staticChannels || STATIC_CHANNELS) add(channel);

  function view(channel) {
    const provider = PROVIDER_BY_ID.get(channel.provider);
    return {
      id: channel.id,
      name: channel.name,
      provider: channel.provider,
      providerLabel: provider ? provider.label : channel.provider,
      genre: channel.genre,
      tags: channel.tags,
      codec: channel.codec,
      bitrate: channel.bitrate,
      healthy: channel.healthy !== false,
      image: artUrl(channel.id),
      streamUrl: `/v1/channels/${encodeURIComponent(channel.id)}/stream`,
      eventsUrl: `/v1/events?channel=${encodeURIComponent(channel.id)}`,
      nowPlayingUrl: `/v1/channels/${encodeURIComponent(channel.id)}/now-playing`
    };
  }

  function list({ genre, provider, q, limit = 40, cursor = 0 } = {}) {
    const needle = String(q || '').trim().toLowerCase();
    const matches = [...channels.values()].filter((channel) => {
      if (genre && channel.genre !== genre) return false;
      if (provider && channel.provider !== provider) return false;
      if (needle) {
        const haystack = `${channel.name} ${channel.genre} ${channel.provider} ${(channel.tags || []).join(' ')}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });

    matches.sort((a, b) => rank(a) - rank(b));

    const size = Math.min(Math.max(Number(limit) || 40, 1), 100);
    const start = Math.min(Math.max(Number(cursor) || 0, 0), matches.length);
    const page = matches.slice(start, start + size).map(view);
    const next = start + page.length;

    return {
      channels: page,
      total: matches.length,
      nextCursor: next < matches.length ? String(next) : null,
      generatedAt: new Date(now()).toISOString()
    };
  }

  function get(id) {
    return channels.get(id) || null;
  }

  function genres() {
    const counts = new Map();
    for (const channel of channels.values()) counts.set(channel.genre, (counts.get(channel.genre) || 0) + 1);
    return [...counts.entries()]
      .sort((a, b) => rank({ genre: a[0] }) - rank({ genre: b[0] }))
      .map(([genre, count]) => ({ genre, count }));
  }

  function providers() {
    const counts = new Map();
    for (const channel of channels.values()) counts.set(channel.provider, (counts.get(channel.provider) || 0) + 1);
    return PROVIDERS.map((provider) => ({
      id: provider.id,
      label: provider.label,
      license: provider.license,
      link: provider.link,
      channels: counts.get(provider.id) || 0
    }));
  }

  async function probe(url) {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), config.upstreamProbeMs);
    try {
      const response = await fetchImpl(url, {
        headers: { 'user-agent': config.userAgent, accept: '*/*', 'icy-metadata': '1' },
        signal: controller.signal,
        redirect: 'follow'
      });
      const ok = response.ok;
      try {
        await response.body?.cancel();
      } catch {
        /* the body of a live stream does not need draining */
      }
      return ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timerId);
    }
  }

  async function checkHealth(channel, { force = false } = {}) {
    const cached = health.get(channel.id);
    if (!force && cached && now() - cached.checkedAt < config.healthTtlMs) return cached;

    const pending = inflight.get(channel.id);
    if (pending) return pending;

    const task = (async () => {
      const ok = await probe(channel.url);
      const result = { ok, checkedAt: now() };
      health.set(channel.id, result);
      const entry = channels.get(channel.id);
      if (entry) entry.healthy = ok;
      return result;
    })();

    inflight.set(channel.id, task);
    try {
      return await task;
    } finally {
      inflight.delete(channel.id);
    }
  }

  async function refreshDirectory() {
    if (!config.directoryEnabled) return directory;

    try {
      const response = await fetchImpl(radiobrowser.directoryUrl({ tag: 'lofi', limit: 24 }), {
        headers: { 'user-agent': config.userAgent, accept: 'application/json' }
      });
      if (!response.ok) throw new Error(`directory answered ${response.status}`);

      const rows = await response.json();
      const candidates = radiobrowser.toChannels(rows, { limit: 16 });
      const checked = await mapLimit(candidates, 6, async (channel) => ((await probe(channel.url)) ? channel : null));
      const alive = checked.filter(Boolean);

      for (const [id, channel] of [...channels]) {
        if (channel.provider === 'radiobrowser' && !channel.tags.includes('fallback')) channels.delete(id);
      }
      for (const channel of alive) add(channel);

      Object.assign(directory, {
        refreshedAt: now(),
        ok: true,
        count: alive.length,
        error: alive.length ? null : 'no_stations_passed_health_check'
      });
    } catch (error) {
      Object.assign(directory, {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    }

    return directory;
  }

  function start() {
    if (!config.directoryEnabled) return;
    void refreshDirectory();
    timer = setInterval(() => {
      void refreshDirectory();
    }, config.directoryRefreshMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function stats() {
    return {
      total: channels.size,
      directory: { ...directory },
      health: health.size
    };
  }

  return { list, view, get, genres, providers, checkHealth, refreshDirectory, start, stop, stats };
}
