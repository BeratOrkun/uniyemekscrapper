// Ankara Üniversitesi SKS: aylık öğle menüsü Excel (XLSX) dosyası olarak yayınlanıyor.
// Satırlar: A = tarih (Excel seri no), B = çorba, C = ana yemek, D/E = yardımcı / tatlı, F = toplam kalori.
import { safeFetch } from '../http.js';
import { parseTrDate } from '../dates.js';
import { excelSerialToIso, readFirstSheet } from '../xlsx.js';
import { makeItem, noMenu, splitCalories } from './common.js';

export const URL_ANKARA =
  process.env.ANKARA_MENU_URL || 'https://sksbasvuru.ankara.edu.tr/kayit/moduller/yemeklistesi/aylikmenu.php';

const FIXED = { B: 'corba', C: 'ana' };

export function parseAnkaraSheet(rows, date) {
  for (const { cells } of rows) {
    const rowDate = excelSerialToIso(cells.A) || (cells.A && parseTrDate(cells.A, new Date(`${date}T12:00:00Z`)));
    if (rowDate !== date) continue;
    const cols = ['B', 'C', 'D', 'E'].filter((c) => cells[c] && cells[c].trim());
    const items = cols.map((col, i) => {
      const { text, calories } = splitCalories(cells[col]);
      return makeItem(text, { category: FIXED[col], calories, splitSlash: true, position: i, total: cols.length });
    });
    const total = /(\d{3,4})/.exec(cells.F || '')?.[1];
    return { items: items.filter((i) => i.name.length > 1), calories: total ? Number(total) : null };
  }
  return null;
}

export async function load(date) {
  const { resp, buf } = await safeFetch(URL_ANKARA, { timeoutMs: 12000, maxBytes: 4_000_000 });
  if (!resp.ok) throw Object.assign(new Error(`Ankara Üniversitesi menü dosyası alınamadı (HTTP ${resp.status}).`), { code: 'UPSTREAM' });
  const day = parseAnkaraSheet(readFirstSheet(buf), date);
  if (!day || !day.items.length) throw noMenu('Ankara Üniversitesi bu gün için menü yayınlamamış.');
  return {
    source: { label: 'Ankara Üniversitesi SKS', url: 'https://sks.ankara.edu.tr/yemek-hizmetleri-2/' },
    sections: [{ id: 'ankara', label: 'Ankara Üniversitesi', short: 'AÜ', meta: day.calories ? `${day.calories} kcal` : '', items: day.items }],
  };
}
