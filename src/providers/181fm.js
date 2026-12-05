const BASE = 'https://listen.181fm.com';

export const provider = {
  id: '181fm',
  label: '181.FM',
  license: 'Automated music channels; station IDs and occasional ads',
  link: 'https://www.181.fm/codes'
};

function station(slug, key, name, genre, tags = []) {
  return {
    id: `181:${key}`,
    name,
    provider: '181fm',
    genre,
    codec: 'mp3',
    bitrate: 128,
    url: `${BASE}/181-${slug}_128k.mp3`,
    tags
  };
}

export const channels = [
  station('rock', 'rock', 'Rock 181', 'rock', ['guitars']),
  station('eagle', 'eagle', 'The Eagle', 'rock', ['classic rock']),
  station('hardrock', 'hardrock', 'The Rock!', 'rock', ['hard rock']),
  station('buzz', 'buzz', 'The Buzz', 'rock', ['alternative']),

  station('kickincountry', 'kickin', "Kickin' Country", 'country', ['modern country']),
  station('realcountry', 'realcountry', 'Real Country', 'country', ['classics']),
  station('highway', 'highway', 'Highway 181', 'country', ["today's country"]),
  station('80scountry', '80scountry', '80s Country', 'country', ['80s']),
  station('frontporch', 'frontporch', 'Front Porch', 'country', ['bluegrass']),

  station('chilled', 'chilled', 'Chilled Out', 'chill', ['downtempo'])
];

export default { provider, channels };
