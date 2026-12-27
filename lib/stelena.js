/*
 * Ask Stelena whether a new short link should show a warning page.
 *
 * The call goes through the STELENA service binding (the existing API Worker)
 * to POST /ai/chat, with the caller's own Authorization header. When no
 * binding or URL is set, or the answer fails, the result is null and the
 * link follows only the user's own choice.
 */
const SYSTEM = [
  'You are Stelena, the Plutonium assistant.',
  'You decide if a short link needs a warning page before it redirects.',
  'A warning page shows the full target URL and a Continue button, so people can see where a link goes.',
  'Answer with one word only: YES if the link should have a warning page, or NO if it can redirect directly.',
].join(' ');

const TIMEOUT_MS = 8000;

/** Read the first YES or NO in an answer. Anything else is null. */
export function toWarningDecision(text) {
  const match = String(text || '').toLowerCase().match(/\b(yes|no)\b/);
  if (!match) return null;
  return match[1] === 'yes';
}

export async function askStelena(env, request, target) {
  const endpoint = String(env.STELENA_ENDPOINT || '/ai/chat');
  const body = JSON.stringify({
    model: env.STELENA_MODEL || 'openai/gpt-oss-20b',
    system: SYSTEM,
    messages: [{ role: 'user', content: `Short link target: ${target}` }],
  });

  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const auth = request.headers.get('Authorization');
  if (auth) headers.Authorization = auth;

  try {
    let res;
    if (env.STELENA && typeof env.STELENA.fetch === 'function') {
      res = await env.STELENA.fetch(`https://stelena.internal${endpoint}`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } else if (env.STELENA_URL) {
      const origin = String(env.STELENA_URL).replace(/\/+$/, '');
      res = await fetch(`${origin}${endpoint}`, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } else {
      return null;
    }
    if (!res || !res.ok) return null;
    const data = await res.json().catch(() => null);
    return toWarningDecision(data?.content ?? '');
  } catch (_) {
    return null;
  }
}
