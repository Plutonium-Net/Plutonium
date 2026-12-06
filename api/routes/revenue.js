import { fail, corsHeaders } from '../lib/responses.js';

const TIMEOUT_MS = 10000;

// Some hosts serve real script bytes only to browser user agents, and an empty
// body to everything else, so never fetch upstream as a plain bot.
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

export async function handle(request, env, url, path) {
  if (path !== '') return fail('Not found', 404);

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fail('Method not allowed', 405);
  }

  const configured = String(env.REVENUE_URL || '').trim();
  if (!configured) return fail('REVENUE_URL not configured', 500);

  let target;
  try {
    target = new URL(configured);
  } catch (_) {
    return fail('REVENUE_URL is not a valid URL', 500);
  }

  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    return fail('REVENUE_URL must be an http or https URL', 500);
  }

  target.search = url.search;

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method:  request.method,
      headers: {
        Accept:       request.headers.get('Accept') || '*/*',
        'User-Agent': request.headers.get('User-Agent') || BROWSER_UA,
      },
      signal:  AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (_) {
    return fail('Could not reach REVENUE_URL', 502);
  }

  const body = request.method === 'HEAD' ? null : await upstream.text().catch(() => '');
  const contentType = upstream.headers.get('Content-Type') || 'application/javascript; charset=utf-8';

  // Tracking/script URLs often answer 200 with zero bytes. Serve a comment so the
  // response is still loadable as JavaScript and a direct visit shows why it is empty.
  const empty = body !== null && body.trim() === '';

  return new Response(
    empty
      ? `/* REVENUE_URL returned an empty response (HTTP ${upstream.status}, ${contentType}), so there is no script to mirror. */\n`
      : body,
    {
      status: upstream.status,
      headers: corsHeaders({
        'Content-Type': empty ? 'application/javascript; charset=utf-8' : contentType,
        'Cache-Control': 'no-store',
      }),
    },
  );
}
