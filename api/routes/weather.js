import { json, fail } from '../lib/responses.js';

const CACHE_SECS  = 600;
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';

// Keyless geolocation providers, tried in order. Cloudflare's egress addresses
// are shared, so a single provider can answer 429; the next one usually can.
const GEO_PROVIDERS = [
  {
    name: 'ipwho.is',
    url:  ip => `https://ipwho.is/${ip}`,
    normalize: (data, ip) => {
      if (data.success === false) return null;
      return {
        ip:           data.ip || ip,
        city:         data.city || null,
        region:       data.region || null,
        region_code:  data.region_code || null,
        country:      data.country || null,
        country_code: data.country_code || null,
        postal:       data.postal || null,
        latitude:     Number(data.latitude),
        longitude:    Number(data.longitude),
        timezone:     data.timezone?.id || null,
      };
    },
  },
  {
    name: 'freeipapi',
    url:  ip => `https://free.freeipapi.com/api/v1/json/${ip}`,
    normalize: (data, ip) => {
      if (!data || !data.countryCode) return null;
      return {
        ip:           data.ipAddress || ip,
        city:         data.cityName || null,
        region:       data.regionName || null,
        region_code:  data.regionCode || null,
        country:      data.countryName || null,
        country_code: data.countryCode || null,
        postal:       data.zipCode || null,
        latitude:     Number(data.latitude),
        longitude:    Number(data.longitude),
        timezone:     null,
      };
    },
  },
];

const CURRENT_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
  'is_day',
].join(',');

// WMO weather interpretation codes, as used by Open-Meteo.
const WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

export async function handle(request, env, url, path) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail('Method not allowed', 405);
  }

  const ip = pickIp(url, path, request);
  if (!ip) return fail('A valid IPv4 address is required, e.g. /weather?ip=98.60.236.102', 400);

  const cache   = safeCache();
  const cacheKey = cache && new Request(`https://weather.cache/current?ip=${ip}`);
  if (cacheKey) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) return hit;
  }

  const geo = await locate(ip);
  if (!geo) return fail('Could not locate that IP address', 502);

  const lat = Number(geo.latitude);
  const lon = Number(geo.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return fail('Geolocation returned no coordinates for that IP address', 502);
  }

  const weatherUrl = new URL(WEATHER_URL);
  weatherUrl.searchParams.set('latitude', String(lat));
  weatherUrl.searchParams.set('longitude', String(lon));
  weatherUrl.searchParams.set('current', CURRENT_FIELDS);
  weatherUrl.searchParams.set('temperature_unit', 'fahrenheit');
  weatherUrl.searchParams.set('wind_speed_unit', 'mph');
  weatherUrl.searchParams.set('precipitation_unit', 'inch');
  weatherUrl.searchParams.set('timezone', 'auto');

  const weatherRes = await fetch(weatherUrl.toString(), {
    headers: { Accept: 'application/json' },
  });
  const weatherBody = await weatherRes.json().catch(() => ({}));

  if (!weatherRes.ok || !weatherBody.current) {
    return fail(weatherBody.reason || 'Weather lookup failed', weatherRes.status === 200 ? 502 : weatherRes.status);
  }

  const current = weatherBody.current;
  const code    = Number(current.weather_code);

  const payload = {
    ip: geo.ip || ip,
    location: {
      city:         geo.city,
      region:       geo.region,
      region_code:  geo.country_code === 'US' ? geo.region_code : null,
      country:      geo.country,
      country_code: geo.country_code,
      postal:       geo.postal,
      latitude:     lat,
      longitude:    lon,
      timezone:     geo.timezone || weatherBody.timezone || null,
    },
    weather: {
      condition:        WEATHER_CODES[code] || 'Unknown',
      weather_code:     code,
      temperature_f:    current.temperature_2m,
      feels_like_f:     current.apparent_temperature,
      humidity_pct:     current.relative_humidity_2m,
      precipitation_in: current.precipitation,
      wind_mph:         current.wind_speed_10m,
      wind_direction:   current.wind_direction_10m,
      is_day:           Boolean(current.is_day),
      observed_at:      current.time,
      units:            weatherBody.current_units || null,
    },
  };

  const response = json(payload, 200, {
    'Cache-Control': `public, max-age=${CACHE_SECS}`,
  });

  if (cache && cacheKey) {
    await cache.put(cacheKey, response.clone()).catch(() => {});
  }

  return response;
}

async function locate(ip) {
  for (const provider of GEO_PROVIDERS) {
    try {
      const res = await fetch(provider.url(ip), {
        headers: { Accept: 'application/json' },
        signal:  AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;

      const data   = await res.json().catch(() => null);
      const result = data ? provider.normalize(data, ip) : null;
      if (result && Number.isFinite(result.latitude) && Number.isFinite(result.longitude)) {
        return result;
      }
    } catch (_) {
    }
  }
  return null;
}

function safeCache() {
  try {
    return caches.default;
  } catch (_) {
    return null;
  }
}

// Accepts /weather?ip=1.2.3.4, /weather/1.2.3.4, or falls back to the caller's
// own address as reported by Cloudflare.
function pickIp(url, path, request) {
  const fromPath = String(path || '').replace(/^\/+/, '').split('/')[0];
  const candidates = [url.searchParams.get('ip'), fromPath, request.headers.get('CF-Connecting-IP')];

  for (const candidate of candidates) {
    const trimmed = String(candidate || '').trim();
    if (trimmed && isIPv4(trimmed)) return trimmed;
  }
  return null;
}

export function isIPv4(value) {
  const parts = String(value).split('.');
  if (parts.length !== 4) return false;
  return parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}
