function num(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://plutoniumnet.work',
  'https://www.plutoniumnet.work'
];

export const config = Object.freeze({
  version: '1.0.0',
  port: num(process.env.PORT, 8099),
  origins: (process.env.ORIGINS || DEFAULT_ORIGINS.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  maxStreams: num(process.env.MAX_STREAMS, 64),
  maxSsePerIp: num(process.env.MAX_SSE_PER_IP, 6),
  maxSseTotal: num(process.env.MAX_SSE_TOTAL, 500),
  requestsPerMinute: num(process.env.REQUESTS_PER_MINUTE, 240),
  icyIdleMs: num(process.env.ICY_IDLE_MS, 30000),
  directoryRefreshMs: num(process.env.DIRECTORY_REFRESH_MS, 6 * 60 * 60 * 1000),
  directoryEnabled: process.env.DISABLE_DIRECTORY !== '1',
  userAgent: process.env.USER_AGENT || 'RAPI/1.0 (+https://plutoniumnet.work)',
  nowPlayingWaitMs: 6000,
  healthTtlMs: 5 * 60 * 1000,
  upstreamProbeMs: 5000
});
