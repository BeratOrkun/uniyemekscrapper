// Ortak HTTP yardımcıları (Vercel Serverless Functions).
// "_" ile başlayan dosyalar Vercel tarafından fonksiyon olarak yayınlanmaz.

import dns from 'node:dns/promises';
import net from 'node:net';

export const USER_AGENT =
  process.env.SCRAPER_USER_AGENT ||
  'Mozilla/5.0 (compatible; UniMenuStudio/1.0; +https://vercel.com)';

export function sendJson(res, status, body, { cacheSeconds = 0 } = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheSeconds > 0 && status === 200) {
    // Vercel CDN önbelleği: aynı sorgu 24 saat boyunca tekrar API'ye gitmez.
    res.setHeader(
      'Cache-Control',
      `public, max-age=${Math.min(cacheSeconds, 3600)}, s-maxage=${cacheSeconds}, stale-while-revalidate=600`
    );
  } else {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.end(JSON.stringify(body));
}

export function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code, message } });
}

export function getQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const u = new URL(req.url, 'http://localhost');
  return Object.fromEntries(u.searchParams.entries());
}

export function onlyGet(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Yalnızca GET istekleri desteklenir.');
    return false;
  }
  return true;
}

// ---- SSRF koruması: yalnızca herkese açık internet adreslerine istek atılır ----

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return (
    v === '::1' ||
    v === '::' ||
    v.startsWith('fc') ||
    v.startsWith('fd') ||
    v.startsWith('fe80')
  );
}

export async function assertPublicUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Object.assign(new Error('Geçersiz URL.'), { code: 'BAD_URL', status: 400 });
  }
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw Object.assign(new Error('Yalnızca http ve https adresleri desteklenir.'), { code: 'BAD_URL', status: 400 });
  }
  if (u.port && !['80', '443'].includes(u.port)) {
    throw Object.assign(new Error('Standart dışı port kullanılamaz.'), { code: 'BAD_URL', status: 400 });
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw Object.assign(new Error('Bu adrese erişilemez.'), { code: 'BLOCKED_HOST', status: 400 });
  }
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) {
    throw Object.assign(new Error('Alan adı çözümlenemedi.'), { code: 'DNS_FAIL', status: 400 });
  }
  if (addrs.some((a) => isPrivateIp(a.address))) {
    throw Object.assign(new Error('Bu adrese erişilemez.'), { code: 'BLOCKED_HOST', status: 400 });
  }
  return u;
}

/**
 * Zaman aşımlı, boyut sınırlı ve yönlendirmeleri tek tek doğrulayan fetch.
 */
export async function safeFetch(rawUrl, { timeoutMs = 9000, maxBytes = 3_000_000, headers = {}, maxRedirects = 5 } = {}) {
  let current = rawUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    const u = await assertPublicUrl(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let resp;
    try {
      resp = await fetch(u, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.6', ...headers },
      });
    } catch (e) {
      clearTimeout(timer);
      const aborted = e.name === 'AbortError';
      throw Object.assign(new Error(aborted ? 'Sayfa zamanında yanıt vermedi.' : 'Sayfaya bağlanılamadı.'), {
        code: aborted ? 'TIMEOUT' : 'FETCH_FAIL',
        status: 502,
      });
    }
    if ([301, 302, 303, 307, 308].includes(resp.status) && resp.headers.get('location')) {
      clearTimeout(timer);
      current = new URL(resp.headers.get('location'), u).toString();
      continue;
    }
    try {
      const buf = await readLimited(resp, maxBytes);
      return { resp, buf, finalUrl: u.toString() };
    } finally {
      clearTimeout(timer);
    }
  }
  throw Object.assign(new Error('Çok fazla yönlendirme.'), { code: 'TOO_MANY_REDIRECTS', status: 502 });
}

async function readLimited(resp, maxBytes) {
  if (!resp.body) return Buffer.alloc(0);
  const chunks = [];
  let total = 0;
  for await (const chunk of resp.body) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Yanıt çok büyük.'), { code: 'TOO_LARGE', status: 502 });
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Türkçe siteler sık sık windows-1254 / iso-8859-9 kullanır: doğru çöz. */
export function decodeHtml(buf, contentType = '') {
  let charset = /charset=([\w-]+)/i.exec(contentType)?.[1];
  if (!charset) {
    const head = buf.subarray(0, 4096).toString('latin1');
    charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  }
  charset = (charset || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(charset).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}
