// Station artwork shipped with RAPI so the clients never hotlink a stock photo host.
// File names follow <genre>-<station>.jpg.
const ART = {
  '181:rock': 'rock-181.jpg',
  '181:eagle': 'rock-the-eagle.jpg',
  '181:hardrock': 'rock-the-rock.jpg',
  '181:buzz': 'rock-the-buzz.jpg',
  'rp:2': 'rock-rockit.jpg',
  'fip:rock': 'rock-fip-rock.jpg',
  '181:kickin': 'country-kickin.jpg',
  '181:realcountry': 'country-real-country.jpg',
  '181:highway': 'country-highway-181.jpg',
  '181:80scountry': 'country-80s.jpg',
  '181:frontporch': 'country-front-porch.jpg',
  'rb:fluxfm': 'lofi-chillhop.jpg',
  'rb:cliamp': 'lofi-cliamp.jpg',
  'rb:24163c48-89c6-4d34-99b7-a3c2e9d4cadd': 'lofi-yojosuknam.jpg',
  'rb:15d870bb-86aa-4f97-8360-b586f71886d4': 'lofi-digital-malayali.jpg',
  'rb:4c5259b6-fd0d-48a7-977a-cae49695be66': 'lofi-0r-lo-fi.jpg',
  'rb:fa88d4ee-82ba-4531-aacd-6b4a58cec56e': 'lofi-4you-fm.jpg',
  'rb:37404e52-c3de-497d-b528-8a7ea897f266': 'lofi-litt-live.jpg',
  'rb:9467b580-dd8b-44d6-b99a-6ac688a50786': 'lofi-isekoi-radio.jpg',
  'rb:2df8d43a-3950-4596-b854-cd8aa1c2c236': 'lofi-neverland.jpg',
  'rb:c1484aa5-b758-47a1-b098-69db58d6fb78': 'lofi-i-love-chillhop.jpg',
  'rb:bad4945f-cd86-42be-8ef4-72e0db167b45': 'lofi-retro-chiptune.jpg',
  'rb:e44b3091-c21e-435a-aaef-88bbbe2a6ce5': 'lofi-hunter-fm-lo-fi.jpg',
  'rb:e35e3676-58e2-48ba-94bf-e32cc024b7cb': 'lofi-nightwave-plaza.jpg',
  'rb:a7c9d8fc-2100-42f3-a08b-2e8469966b62': 'lofi-hunter-fm-high.jpg',
  'rb:49aedf08-6425-4491-a96c-f598e29aaf00': 'lofi-cliamp-lofi-hip-hop-radio.jpg',
  'rb:2bcc90cc-55d3-4852-8644-6df52d642bef': 'lofi-fmv-fit-radio-focus.jpg',
  'rb:c81f0dfe-0497-4c53-b8a0-36e8494ee207': 'lofi-low-key-infinite-mixtapes.jpg',
  '181:chilled': 'chill-chilled-out.jpg',
  'rp:1': 'chill-mellow-mix.jpg',
  'fip:groove': 'chill-fip-groove.jpg',
  'fip:electro': 'chill-fip-electro.jpg',
  'rp:0': 'eclectic-main-mix.jpg',
  'rp:3': 'eclectic-the-globe.jpg',
  'fip:jazz': 'eclectic-fip-jazz.jpg',
  'fip:metal': 'eclectic-fip-metal.jpg',
  'fip:pop': 'eclectic-fip-pop.jpg',
}

const FILES = new Set(Object.values(ART));

export function isArtFile(name) {
  return FILES.has(name);
}

export function artFile(id) {
  return ART[id] || null;
}

export function artUrl(id) {
  const file = artFile(id);
  return file ? `/art/${file}` : null;
}
