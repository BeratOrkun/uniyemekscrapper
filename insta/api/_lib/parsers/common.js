// Ayrıştırıcıların ortak yardımcıları.
import { cleanDishName, classifyDish, foldTr } from '../../../js/food-utils.js';

const BLOCK_TAGS = 'br,p,div,li,tr,h1,h2,h3,h4,h5,h6,td,th,section,article,table,ul,ol,dd,dt';

/** Bir cheerio elemanını satırlara bölünmüş metne çevirir (<br>, <p> vb. satır sonu olur). */
export function elementLines($, el) {
  const clone = $(el).clone();
  clone.find('script,style,noscript').remove();
  clone.find(BLOCK_TAGS).each((_, n) => {
    $(n).prepend('\n').append('\n');
  });
  return clone
    .text()
    .replace(/ /g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const JUNK =
  /(kalori|kcal|enerji|afiyet|beslenme|alerji|gluten|laktoz|men[uü]\s|g[uü]ncelleme|tercih eden|vejetaryen yemek|^not\b|^\*+$|^-+$|^\d+$|tatil|resmi|bayram|yemek (verilmeyecek|yoktur)|kapal[ıi])/i;

export function isJunkLine(line) {
  const t = line.trim();
  if (t.length < 2 || t.length > 70) return true;
  if (t.split(/\s+/).length > 8) return true;
  // Tek başına gün adı ("Pazartesi") yemek değildir.
  if (/^(pazar|pazartesi|sal[ıi]|[çc]ar[şs]amba|per[şs]embe|cuma|cumartesi|pzt|sal|[çc]ar|per|cum|cmt|paz)\.?$/i.test(t)) return true;
  return JUNK.test(t);
}

export function extractCalories(text) {
  const m = /(?:kalori|enerji|kcal)\s*[:\-]?\s*(\d{3,4})|(\d{3,4})\s*(?:kcal|kalori)/i.exec(text || '');
  return m ? Number(m[1] || m[2]) : null;
}

/** Ham satırları kategori atanmış yemek nesnelerine çevirir. */
export function toItems(lines) {
  const cleaned = [];
  for (const line of lines) {
    if (isJunkLine(line)) continue;
    const { name, starred } = cleanDishName(line);
    if (!name || name.length < 2) continue;
    if (cleaned.some((c) => foldTr(c.name) === foldTr(name))) continue;
    cleaned.push({ name, starred });
  }
  return cleaned.map((c, i) => ({
    name: c.name,
    category: classifyDish(c.name, { starred: c.starred, position: i, total: cleaned.length }),
  }));
}

export function countItems(days) {
  return days.reduce((n, d) => n + d.items.length, 0);
}

/** Aynı tarihli günleri birleştirir ve tarihe göre sıralar. */
export function mergeDays(days) {
  const map = new Map();
  for (const d of days) {
    if (!d.items.length) continue;
    const key = d.date || d.label;
    if (!map.has(key)) map.set(key, { ...d, items: [...d.items] });
    else {
      const t = map.get(key);
      for (const it of d.items) if (!t.items.some((x) => foldTr(x.name) === foldTr(it.name))) t.items.push(it);
      t.calories ??= d.calories;
    }
  }
  return [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
