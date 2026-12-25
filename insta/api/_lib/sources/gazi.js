// Gazi Üniversitesi (Mediko-Sosyal): haftalık/aylık menü tablosu. Uygulamadaki mevcut ayrıştırıcı kullanılır.
import { decodeHtml, safeFetch } from '../http.js';
import { parseMenuHtml } from '../parsers/index.js';
import { makeItem, noMenu } from './common.js';

export const URL_GAZI = process.env.GAZI_MENU_URL || 'https://mediko.gazi.edu.tr/view/page/20412';

export async function load(date) {
  const { resp, buf, finalUrl } = await safeFetch(URL_GAZI, { timeoutMs: 12000 });
  if (!resp.ok) throw Object.assign(new Error(`Gazi Üniversitesi menü sayfası alınamadı (HTTP ${resp.status}).`), { code: 'UPSTREAM' });
  const parsed = parseMenuHtml(decodeHtml(buf, resp.headers.get('content-type') || ''), finalUrl);
  const day = parsed.days.find((d) => d.date === date);
  if (!day || !day.items.length) throw noMenu('Gazi Üniversitesi bu gün için menü yayınlamamış.');
  const items = day.items.map((it, i) => makeItem(it.name, { category: it.category, position: i, total: day.items.length }));
  return {
    source: { label: 'Gazi Üniversitesi SKS', url: URL_GAZI },
    sections: [{ id: 'gazi', label: 'Gazi Üniversitesi', short: 'GÜ', meta: day.calories ? `${day.calories} kcal` : '', items }],
  };
}
