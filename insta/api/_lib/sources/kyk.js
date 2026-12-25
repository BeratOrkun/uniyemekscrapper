// KYK yurt menüsü (Ankara): kepce.org açık API'si.
// Kullanım şartı: ticari olmayan kullanım, hız sınırına uyma (tanımlı User-Agent ile saatte 30 istek)
// ve görünür biçimde "kepce.org" bağlantısı verme. Bu proje günde 1 istek atar.
import { safeFetch } from '../http.js';
import { foldTr } from '../../../js/food-utils.js';
import { makeItem, noMenu } from './common.js';

const API = 'https://kepce.org/api/v1/menus/range';
const CITY = process.env.KYK_CITY || 'ankara';
const MEALS = [
  { key: 'breakfast', id: 'kahvalti', label: 'Kahvaltı' },
  { key: 'dinner', id: 'aksam', label: 'Akşam Yemeği' },
];

// Her gün aynı olan, fotoğrafı anlamsız kalemler afişe konmaz.
const FILLER = /^((\d+\s*ml\s*)?su|(çeyrek |yarım |tam )?ekmek( \(.*\))?|çay|bitki çayı|çay \/ bitki çayı)$/i;

function userAgent() {
  const site = process.env.PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  return `UniMenuStudio/1.0 (+${site || 'https://vercel.com'})`;
}

export function parseKepce(json, date) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
  const sections = [];
  for (const meal of MEALS) {
    const entry = list.find(
      (e) => e?.meal_type === meal.key && String(e?.serve_date || '').slice(0, 10) === date && (!e.status || e.status === 'approved')
    );
    if (!entry) continue;
    const slots = new Map();
    (entry.items || []).forEach((it, pos) => {
      const name = String(it?.raw_name || it?.name || '').trim();
      if (!name || FILLER.test(name.toLocaleLowerCase('tr-TR'))) return;
      const order = Number.isFinite(it.order_index) ? it.order_index : 1000 + pos;
      if (!slots.has(order)) slots.set(order, []);
      slots.get(order).push({ name, alt: it.is_alternative === true, calories: it.calories });
    });
    const groups = [...slots.entries()].sort(([a], [b]) => a - b).map(([, g]) => g.sort((a, b) => Number(a.alt) - Number(b.alt)));
    const items = groups.map((g, i) =>
      makeItem(g[0].name, {
        alts: g.slice(1).map((x) => x.name),
        calories: Number(g[0].calories) || null,
        // Kahvaltı kalemleri çorba/ana yemek sınıflandırmasına uymaz.
        category: meal.key === 'breakfast' ? 'kahvalti' : undefined,
        position: i,
        total: groups.length,
      })
    );
    const lo = entry.calorie_range_min;
    const hi = entry.calorie_range_max;
    const meta = lo && hi && lo !== hi ? `${lo}–${hi} kcal` : hi || lo ? `${hi || lo} kcal` : '';
    if (items.length) sections.push({ id: meal.id, label: meal.label, short: meal.label[0], meta, items });
  }
  return sections;
}

export async function load(date) {
  const url = `${API}?city=${encodeURIComponent(CITY)}&start_date=${date}&end_date=${date}&dietary_type=normal`;
  const { resp, buf } = await safeFetch(url, { timeoutMs: 12000, headers: { 'User-Agent': userAgent(), Accept: 'application/json' } });
  if (resp.status === 429) throw Object.assign(new Error('kepce.org istek sınırına ulaşıldı.'), { code: 'RATE_LIMIT' });
  if (!resp.ok) throw Object.assign(new Error(`kepce.org menüsü alınamadı (HTTP ${resp.status}).`), { code: 'UPSTREAM' });
  const sections = parseKepce(JSON.parse(buf.toString('utf8')), date);
  if (!sections.length) throw noMenu('kepce.org bu gün için onaylı KYK menüsü yayınlamamış.');
  const city = CITY.charAt(0).toLocaleUpperCase('tr-TR') + CITY.slice(1);
  return { source: { label: 'kepce.org', url: 'https://kepce.org' }, sections, city: foldTr(city) === 'ankara' ? 'Ankara' : city };
}
