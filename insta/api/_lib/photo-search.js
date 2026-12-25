// Pixabay ve Wikimedia Commons aramaları. Hem /api/pixabay, /api/wikimedia uç noktaları
// hem de otomatik post üreticisi (/api/daily) bu fonksiyonları kullanır.
// Hata durumunda { code, status, message } taşıyan bir Error fırlatılır.

const PIXABAY_PER_PAGE = 20;
const WIKI_LIMIT = 20;
// Wikimedia API politikası, iletişim adresi (site ya da e-posta) içeren tanımlayıcı bir User-Agent ister;
// uymayan istemciler daha sık 429 alır.
const SITE_URL =
  process.env.PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
export const WIKI_UA =
  process.env.WIKIMEDIA_USER_AGENT ||
  `UniMenuStudio/1.0 (${SITE_URL ? `+${SITE_URL}; ` : ''}university cafeteria menu poster generator)`;

const fail = (code, status, message) => Object.assign(new Error(message), { code, status });

async function fetchWithTimeout(url, options, timeoutMs, label) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } catch (e) {
    const aborted = e.name === 'AbortError';
    throw fail(aborted ? 'TIMEOUT' : 'FETCH_FAIL', 504, aborted ? `${label} zamanında yanıt vermedi.` : `${label} servisine bağlanılamadı.`);
  } finally {
    clearTimeout(timer);
  }
}

export function hasPixabayKey() {
  return !!process.env.PIXABAY_API_KEY;
}

/** Pixabay araması (q) ya da tek görsel tazeleme (id). */
export async function searchPixabay({ q = '', lang = 'tr', page = 1, id = '' } = {}) {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) throw fail('NO_KEY', 503, 'Pixabay API anahtarı tanımlı değil (PIXABAY_API_KEY).');
  const query = String(q).trim().slice(0, 100);
  const imageId = /^\d{1,12}$/.test(String(id)) ? String(id) : '';
  if (!imageId && query.length < 2) throw fail('BAD_QUERY', 400, 'Arama sorgusu çok kısa.');
  const pageNum = Math.min(Math.max(parseInt(page, 10) || 1, 1), 10);

  const params = imageId
    ? new URLSearchParams({ key, id: imageId })
    : new URLSearchParams({
        key,
        q: query,
        lang: lang === 'en' ? 'en' : 'tr',
        image_type: 'photo',
        category: 'food',
        safesearch: 'true',
        order: 'popular',
        per_page: String(PIXABAY_PER_PAGE),
        page: String(pageNum),
      });

  const r = await fetchWithTimeout(`https://pixabay.com/api/?${params}`, {}, 8000, 'Pixabay');
  const empty = { source: 'pixabay', query, page: pageNum, totalHits: 0, hasMore: false, hits: [] };
  if (r.status === 429) throw fail('RATE_LIMIT', 429, 'Pixabay istek sınırına ulaşıldı. Lütfen bir dakika sonra tekrar deneyin.');
  if (!r.ok) {
    const text = (await r.text()).slice(0, 200);
    // Pixabay, sayfa sınırının ötesi için 400 döndürür: bu "daha fazla sonuç yok" demektir.
    if (r.status === 400 && /page/i.test(text)) return empty;
    if (/key/i.test(text)) throw fail('BAD_KEY', 503, 'Pixabay API anahtarı geçersiz.');
    throw fail('UPSTREAM', 502, `Pixabay hata döndürdü (HTTP ${r.status}).`);
  }
  const data = await r.json();
  const hits = (data.hits || []).map((h) => ({
    id: `pixabay:${h.id}`,
    source: 'pixabay',
    thumb: h.webformatURL?.replace('_640', '_340') || h.previewURL,
    full: h.largeImageURL || h.webformatURL,
    // Sunucuda afiş üretirken indirilecek boyut (640 px; afişteki kartlar bundan küçük).
    render: h.webformatURL || h.largeImageURL,
    width: h.imageWidth,
    height: h.imageHeight,
    pageUrl: h.pageURL,
    author: h.user,
    authorUrl: h.user && h.user_id ? `https://pixabay.com/users/${encodeURIComponent(h.user)}-${h.user_id}/` : null,
    license: 'Pixabay İçerik Lisansı',
    licenseUrl: 'https://pixabay.com/service/license-summary/',
    licenseOk: true,
    text: h.tags || '',
  }));
  const totalHits = data.totalHits || 0;
  return { ...empty, totalHits, hasMore: pageNum * PIXABAY_PER_PAGE < Math.min(totalHits, 500), hits };
}

const stripHtml = (s = '') =>
  String(s)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

export function isAcceptableLicense(short = '') {
  const s = short.toLowerCase();
  if (!s) return false;
  if (/\bnc\b|non-?commercial|\bnd\b|no-?deriv|fair use|copyrighted/.test(s)) return false;
  return /^(cc0|public domain|pd\b|pd-|no restrictions|cc[- ]by(-sa)?(\s|$|-?\d)|cc by|attribution)/.test(s);
}

/** Wikimedia Commons dosya araması: yalnızca serbest lisanslı (CC0, Kamu Malı, CC BY, CC BY-SA) görseller. */
export async function searchWikimedia({ q = '', offset = 0 } = {}) {
  const query = String(q).trim().slice(0, 100);
  if (query.length < 2) throw fail('BAD_QUERY', 400, 'Arama sorgusu çok kısa.');
  const off = Math.min(Math.max(parseInt(offset, 10) || 0, 0), 500);

  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: String(WIKI_LIMIT),
    gsroffset: String(off),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    // Wikimedia yalnızca standart küçük resim genişliklerini sunar (330, 500, 960, 1280…).
    iiurlwidth: '960',
    iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ImageDescription|ObjectName|Categories|AttributionRequired',
    iiextmetadatalanguage: 'tr',
  });

  const r = await fetchWithTimeout(
    `https://commons.wikimedia.org/w/api.php?${params}`,
    { headers: { 'User-Agent': WIKI_UA, 'Api-User-Agent': WIKI_UA } },
    8000,
    'Wikimedia'
  );
  if (r.status === 429) {
    const e = fail('RATE_LIMIT', 429, 'Wikimedia Commons istek sınırına ulaşıldı.');
    e.retryAfter = Number(r.headers.get('retry-after')) || 0;
    throw e;
  }
  if (!r.ok) throw fail('UPSTREAM', 502, `Wikimedia Commons hata döndürdü (HTTP ${r.status}).`);
  const data = await r.json();
  // MediaWiki hataları HTTP 200 ile gövdede gelir: "cirrussearch-too-busy-error", "ratelimited", "maxlag"…
  if (data.error) {
    const code = String(data.error.code || '');
    if (/too-busy|ratelimit|maxlag|toomany/i.test(code)) {
      const e = fail('RATE_LIMIT', 429, 'Wikimedia Commons araması şu an çok yoğun. Biraz sonra tekrar deneyin.');
      e.retryAfter = 2;
      throw e;
    }
    throw fail('UPSTREAM', 502, `Wikimedia Commons hata döndürdü (${code || 'bilinmeyen'}).`);
  }
  const pages = (data.query?.pages || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  let rejected = 0;
  const hits = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii || !/^image\/(jpeg|png|webp)$/.test(ii.mime)) continue;
    if (ii.width < 400 || ii.height < 300) continue;
    const md = ii.extmetadata || {};
    const license = stripHtml(md.LicenseShortName?.value);
    if (!isAcceptableLicense(license)) {
      rejected++;
      continue;
    }
    const title = p.title.replace(/^File:|^Dosya:/, '').replace(/\.[a-z]+$/i, '');
    hits.push({
      id: `wikimedia:${p.pageid}`,
      source: 'wikimedia',
      thumb: ii.thumburl?.replace(/\/\d+px-/, '/330px-') || ii.url,
      full: ii.thumburl || ii.url,
      render: ii.thumburl?.replace(/\/\d+px-/, '/500px-') || ii.thumburl || ii.url,
      width: ii.width,
      height: ii.height,
      pageUrl: ii.descriptionurl,
      author: stripHtml(md.Artist?.value).slice(0, 120) || 'Bilinmiyor',
      authorUrl: null,
      license,
      licenseUrl: md.LicenseUrl?.value || null,
      licenseOk: true,
      attributionRequired: md.AttributionRequired?.value !== 'false',
      text: [title, stripHtml(md.ObjectName?.value), stripHtml(md.ImageDescription?.value).slice(0, 300), md.Categories?.value]
        .filter(Boolean)
        .join(' | '),
    });
  }
  const next = data.continue?.gsroffset;
  return { source: 'wikimedia', query, offset: off, nextOffset: next ?? null, hasMore: next != null, rejected, hits };
}
