export const provider = {
  id: 'radiobrowser',
  label: 'Radio Browser',
  license: 'Public-domain directory; per-station rights vary',
  link: 'https://www.radio-browser.info'
};

const SEARCH = 'https://de1.api.radio-browser.info/json/stations';

/**
 * The two static lofi stations are a resilience floor: if the directory is down or
 * every fetched station fails its health check, the shelf still has something real.
 */
export const channels = [
  {
    id: 'rb:fluxfm',
    name: 'Lofi ChillHop',
    provider: 'radiobrowser',
    genre: 'lofi',
    codec: 'mp3',
    bitrate: 320,
    url: 'https://fluxfm.streamabc.net/flx-chillhop-mp3-320-1595440',
    tags: ['lofi', 'chillhop', 'fallback']
  },
  {
    id: 'rb:cliamp',
    name: 'CLIAMP Lofi',
    provider: 'radiobrowser',
    genre: 'lofi',
    codec: 'mp3',
    bitrate: 256,
    url: 'https://radio.cliamp.stream/lofi/stream',
    tags: ['lofi', 'hip hop', 'fallback']
  }
];

export function directoryUrl({ tag = 'lofi', limit = 24 } = {}) {
  const params = new URLSearchParams({
    limit: String(limit),
    order: 'clickcount',
    reverse: 'true',
    hidebroken: 'true'
  });
  return `${SEARCH}/bytag/${encodeURIComponent(tag)}?${params.toString()}`;
}

/** Directory rows are untrusted: normalise, drop http streams and duplicate names. */
export function toChannels(rows, { limit = 16 } = {}) {
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const out = [];
  for (let index = 0; index < rows.length && out.length < limit; index += 1) {
    const row = rows[index];
    if (!row) continue;
    const url = row.url_resolved || row.url;
    if (!url || !/^https:\/\//i.test(url)) continue;
    const name = String(row.name || '')
      .split('|')[0]
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const uuid = String(row.stationuuid || index).replace(/[^a-z0-9-]/gi, '').slice(0, 36);
    out.push({
      id: `rb:${uuid}`,
      name,
      provider: 'radiobrowser',
      genre: 'lofi',
      codec: row.codec ? String(row.codec).toLowerCase() : null,
      bitrate: Number(row.bitrate) || null,
      url,
      tags: String(row.tags || '')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 4)
    });
  }
  return out;
}

export default { provider, channels, directoryUrl, toChannels };
