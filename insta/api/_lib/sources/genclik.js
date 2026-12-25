// Ankara Büyükşehir Belediyesi Gençlik Sofraları (100. Yıl, Sıhhiye, Anıttepe, Gazi): dört noktada aynı menü.
// Haftalık menü sosyalhizmetler.ankara.bel.tr sayfasında <li><span class="hz-gs-gun">Gün<small>21 Aralık</small></span>
// <span class="hz-gs-yemekler">A · B · C</span></li> biçiminde yayınlanıyor.
import * as cheerio from 'cheerio';
import { decodeHtml, safeFetch } from '../http.js';
import { parseTrDate } from '../dates.js';
import { makeItem, noMenu } from './common.js';

export const URL_GENCLIK =
  process.env.GENCLIK_MENU_URL || 'https://sosyalhizmetler.ankara.bel.tr/hizmetler/100-yil-genclik-sofrasi';

export function parseGenclik(html, date) {
  const $ = cheerio.load(html);
  const ref = new Date(`${date}T12:00:00Z`);
  const year = /(20\d{2})/.exec($('.hz-gs-hafta-not').first().text())?.[1] || '';
  for (const li of $('.hz-gs-gun').closest('li').toArray()) {
    const dayText = $(li).find('.hz-gs-gun small').text() || $(li).find('.hz-gs-gun').text();
    if (parseTrDate(`${dayText} ${year}`.trim(), ref) !== date) continue;
    const parts = $(li)
      .find('.hz-gs-yemekler')
      .text()
      .split('·')
      .map((s) => s.trim())
      .filter((s) => s.length > 1);
    return parts.map((p, i) => makeItem(p, { position: i, total: parts.length }));
  }
  return null;
}

export async function load(date) {
  const { resp, buf } = await safeFetch(URL_GENCLIK, { timeoutMs: 12000 });
  if (!resp.ok) throw Object.assign(new Error(`Gençlik Sofrası sayfası alınamadı (HTTP ${resp.status}).`), { code: 'UPSTREAM' });
  const items = parseGenclik(decodeHtml(buf, resp.headers.get('content-type') || ''), date);
  if (!items || !items.length) throw noMenu('Gençlik Sofrası bu gün için menü yayınlamamış (hafta sonu ya da tatil olabilir).');
  return {
    source: { label: 'Ankara Büyükşehir Belediyesi Sosyal Hizmetler', url: 'https://sosyalhizmetler.ankara.bel.tr/hizmetler/genclik-sofralari' },
    sections: [{ id: 'genclik', label: 'Gençlik Sofrası', short: 'GS', meta: 'Akşam 17.00–20.00', items }],
  };
}
