// Hacettepe Üniversitesi Beslenme Bilgi Sistemi: ?date=YYYY-MM-DD&location_id=1 (1 = Beytepe).
// Öğle menüsü <section id="ogle"> içindeki .menu-card öğelerinde data-title / data-cal / data-category olarak durur.
import * as cheerio from 'cheerio';
import { decodeHtml, safeFetch } from '../http.js';
import { foldTr } from '../../../js/food-utils.js';
import { makeItem, noMenu, sumCalories } from './common.js';

const BASE = process.env.HACETTEPE_MENU_URL || 'https://beslenme.hacettepe.edu.tr/';
const LOCATION = process.env.HACETTEPE_LOCATION_ID || '1';

const CATEGORY = { corba: 'corba', anayemek: 'ana', 'ana yemek': 'ana', vejetaryen: 'vejetaryen', tatli: 'tatli', meyve: 'tatli' };

export function parseHacettepe(html, date, meal = 'ogle') {
  const $ = cheerio.load(html);
  const shown = $('input[name="date"]').first().attr('value');
  if (shown && shown !== date) return null;
  const cards = $(`section#${meal} .menu-card`).toArray();
  const items = cards.map((el, i) => {
    const $el = $(el);
    const cat = foldTr($el.attr('data-category') || '').trim();
    const garnish = $el.find('.garnitur-inline span').first().text().replace(/[()]/g, '').split('·')[0].trim();
    const name = ($el.attr('data-title') || $el.find('.meal-title').text()).trim();
    const it = makeItem(name, {
      category: CATEGORY[cat] || (/(salata|pilav|makarna|borek|yogurt|ayran|cacik)/.test(cat) ? 'yardimci' : undefined),
      calories: Number($el.attr('data-cal')) || null,
      position: i,
      total: cards.length,
    });
    if (garnish && !it.note) it.note = `+ ${garnish}`;
    if (garnish) it.full = `${it.full} (${garnish})`;
    return it;
  });
  return items.filter((i) => i.name.length > 1);
}

export async function load(date) {
  const url = `${BASE}?date=${encodeURIComponent(date)}&location_id=${encodeURIComponent(LOCATION)}`;
  const { resp, buf } = await safeFetch(url, { timeoutMs: 12000 });
  if (!resp.ok) throw Object.assign(new Error(`Hacettepe menü sayfası alınamadı (HTTP ${resp.status}).`), { code: 'UPSTREAM' });
  const items = parseHacettepe(decodeHtml(buf, resp.headers.get('content-type') || ''), date);
  if (!items || !items.length) throw noMenu('Hacettepe Üniversitesi bu gün için öğle menüsü yayınlamamış.');
  const kcal = sumCalories(items);
  return {
    source: { label: 'Hacettepe Üniversitesi Beslenme Bilgi Sistemi', url: 'https://beslenme.hacettepe.edu.tr' },
    sections: [{ id: 'hacettepe', label: 'Hacettepe Üniversitesi', short: 'HÜ', meta: kcal ? `${kcal} kcal` : '', items }],
  };
}
