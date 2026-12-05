const BASE = 'https://icecast.radiofrance.fr';

export const provider = {
  id: 'fip',
  label: 'FIP',
  license: 'Radio France public streams; ad-free, brief French station IDs',
  link: 'https://www.radiofrance.fr/fip'
};

function station(slug, key, name, genre, tags = []) {
  return {
    id: `fip:${key}`,
    name,
    provider: 'fip',
    genre,
    codec: 'mp3',
    bitrate: 128,
    url: `${BASE}/${slug}-midfi.mp3?id=radiofrance`,
    tags
  };
}

export const channels = [
  station('fiprock', 'rock', 'FIP Rock', 'rock', ['curated']),
  station('fipjazz', 'jazz', 'FIP Jazz', 'eclectic', ['jazz', 'bossa']),
  station('fipmetal', 'metal', 'FIP Metal', 'eclectic', ['metal']),
  station('fippop', 'pop', 'FIP Pop', 'eclectic', ['indie', 'synth-wave']),
  station('fipgroove', 'groove', 'FIP Groove', 'chill', ['funk', 'disco']),
  station('fipelectro', 'electro', 'FIP Electro', 'chill', ['electronic'])
];

export default { provider, channels };
