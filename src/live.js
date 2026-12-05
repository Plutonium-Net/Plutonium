import { createIcyParser } from './icy.js';
import { nowPlayingUrl } from './providers/radioparadise.js';
import { delay } from './util.js';

const POLL_MS = 15000;
const RETRY_MS = 5000;

function emptyState(channel) {
  return {
    channel: channel.id,
    supported: true,
    source: null,
    artist: null,
    title: null,
    album: null,
    year: null,
    cover: null,
    raw: null,
    endsIn: null,
    updatedAt: Date.now()
  };
}

export function normalizeIcyTitle(raw, channel) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const match = /^(.{1,200}?)\s+-\s+(.{1,200})$/.exec(text);
  return {
    ...emptyState(channel),
    source: 'icy',
    raw: text,
    artist: match ? match[1].trim() : null,
    title: match ? match[2].trim() : text || null
  };
}

export function normalizeRadioParadiseNowPlaying(data, channel) {
  const rawCover = typeof data?.cover_med === 'string' ? data.cover_med : data?.cover;
  const cover = typeof rawCover === 'string' && rawCover
    ? (/^https?:\/\//i.test(rawCover) ? rawCover : `https://${rawCover}`)
    : null;

  return {
    ...emptyState(channel),
    source: 'radioparadise',
    artist: data?.artist || null,
    title: data?.title || null,
    album: data?.album || null,
    year: data?.year ? String(data.year) : null,
    cover,
    endsIn: typeof data?.time === 'number' ? data.time : null
  };
}

export function createLive({ config, fetchImpl = fetch }) {
  const listeners = new Map();
  const states = new Map();
  const sessions = new Map();
  const idle = new Map();

  function publish(id, state) {
    states.set(id, state);
    const set = listeners.get(id);
    if (!set) return;
    for (const callback of set) {
      try {
        callback(state);
      } catch {
        /* a dead subscriber must not stop the others */
      }
    }
  }

  function startRp(channel) {
    const session = { kind: 'radioparadise', stopped: false, timer: null };
    sessions.set(channel.id, session);

    const tick = async () => {
      if (session.stopped) return;
      try {
        const response = await fetchImpl(nowPlayingUrl(channel.chan), {
          headers: { 'user-agent': config.userAgent, accept: 'application/json' }
        });
        if (!response.ok) throw new Error(`now-playing answered ${response.status}`);
        const data = await response.json();
        publish(channel.id, normalizeRadioParadiseNowPlaying(data, channel));
      } catch (error) {
        publish(channel.id, {
          ...emptyState(channel),
          source: 'radioparadise',
          error: error instanceof Error ? error.message : 'unreachable'
        });
      }
    };

    void tick();
    session.timer = setInterval(tick, POLL_MS);
    if (typeof session.timer.unref === 'function') session.timer.unref();
  }

  function startIcy(channel) {
    const controller = new AbortController();
    const session = { kind: 'icy', stopped: false, controller };
    sessions.set(channel.id, session);

    void (async () => {
      while (!session.stopped && !controller.signal.aborted) {
        try {
          const response = await fetchImpl(channel.url, {
            headers: {
              'user-agent': config.userAgent,
              'icy-metadata': '1',
              accept: '*/*'
            },
            signal: controller.signal,
            redirect: 'follow'
          });

          if (!response.ok || !response.body) throw new Error(`stream answered ${response.status}`);

          const metaint = Number(response.headers.get('icy-metaint') || 0);
          if (!metaint) {
            publish(channel.id, { ...emptyState(channel), supported: false });
            break;
          }

          const parser = createIcyParser(metaint);
          for await (const chunk of response.body) {
            if (session.stopped) break;
            for (const title of parser.push(Buffer.from(chunk))) {
              publish(channel.id, normalizeIcyTitle(title, channel));
            }
          }
        } catch {
          /* aborted or the upstream dropped; retried below */
        }

        if (session.stopped || controller.signal.aborted) break;
        await delay(RETRY_MS, controller.signal);
      }
    })();
  }

  function ensure(channel) {
    if (sessions.has(channel.id)) return;
    if (channel.metadata === 'radioparadise') startRp(channel);
    else startIcy(channel);
  }

  function stop(id) {
    const session = sessions.get(id);
    if (session) {
      session.stopped = true;
      if (session.controller) session.controller.abort();
      if (session.timer) clearInterval(session.timer);
      sessions.delete(id);
    }
    const timer = idle.get(id);
    if (timer) {
      clearTimeout(timer);
      idle.delete(id);
    }
  }

  function subscribe(channel, callback) {
    if (!listeners.has(channel.id)) listeners.set(channel.id, new Set());
    const set = listeners.get(channel.id);
    set.add(callback);

    const pending = idle.get(channel.id);
    if (pending) {
      clearTimeout(pending);
      idle.delete(channel.id);
    }

    ensure(channel);

    const cached = states.get(channel.id);
    if (cached) {
      queueMicrotask(() => {
        if (!set.has(callback)) return;
        try {
          callback(cached);
        } catch {
          /* ignore */
        }
      });
    }

    return function unsubscribe() {
      const current = listeners.get(channel.id);
      if (!current) return;
      current.delete(callback);
      if (current.size > 0) return;

      const timer = setTimeout(() => {
        idle.delete(channel.id);
        if ((listeners.get(channel.id)?.size || 0) === 0) stop(channel.id);
      }, config.icyIdleMs);
      if (typeof timer.unref === 'function') timer.unref();
      idle.set(channel.id, timer);
    };
  }

  function state(id) {
    return states.get(id) || null;
  }

  function count() {
    let total = 0;
    for (const set of listeners.values()) total += set.size;
    return total;
  }

  function stopAll() {
    for (const id of [...sessions.keys()]) stop(id);
    for (const timer of idle.values()) clearTimeout(timer);
    idle.clear();
    listeners.clear();
  }

  return { subscribe, state, count, stop, stopAll };
}
