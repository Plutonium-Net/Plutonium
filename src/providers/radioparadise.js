export const provider = {
  id: 'radioparadise',
  label: 'Radio Paradise',
  license: 'Curated, listener-supported, no ads, no announcers',
  link: 'https://radioparadise.com/listen/stream-links'
};

/**
 * Each channel carries `chan`, which is both the now-playing API parameter and the
 * stable handle we expose. Stream URLs are AAC on purpose: the FLAC variants do not
 * decode in browsers.
 */
export const channels = [
  {
    id: 'rp:2',
    name: 'RockIt!',
    provider: 'radioparadise',
    genre: 'rock',
    codec: 'aac',
    bitrate: 128,
    url: 'https://stream.radioparadise.com/rock-128',
    tags: ['curated', 'no-ads'],
    chan: 2,
    metadata: 'radioparadise'
  },
  {
    id: 'rp:1',
    name: 'Mellow Mix',
    provider: 'radioparadise',
    genre: 'chill',
    codec: 'aac',
    bitrate: 320,
    url: 'https://stream.radioparadise.com/mellow-320',
    tags: ['mellow', 'no-ads'],
    chan: 1,
    metadata: 'radioparadise'
  },
  {
    id: 'rp:0',
    name: 'Main Mix',
    provider: 'radioparadise',
    genre: 'eclectic',
    codec: 'aac',
    bitrate: 128,
    url: 'https://stream.radioparadise.com/aac-128',
    tags: ['curated', 'no-ads'],
    chan: 0,
    metadata: 'radioparadise'
  },
  {
    id: 'rp:3',
    name: 'The Globe',
    provider: 'radioparadise',
    genre: 'eclectic',
    codec: 'aac',
    bitrate: 320,
    url: 'https://stream.radioparadise.com/world-etc-320',
    tags: ['world', 'no-ads'],
    chan: 3,
    metadata: 'radioparadise'
  }
];

export function nowPlayingUrl(chan) {
  return `https://api.radioparadise.com/api/now_playing?chan=${encodeURIComponent(chan)}`;
}

export default { provider, channels };
