// Strateji 3 (yedek): Tablo yoksa sayfa metnini satır satır tara.
// Tarih içeren kısa bir satır yeni bir gün başlatır; sonraki kısa satırlar yemek kabul edilir.
import { looksLikeDateCell, parseTrDate } from '../dates.js';
import { elementLines, extractCalories, isJunkLine, toItems } from './common.js';

export const name = 'metin';

export function parse($) {
  const root = $('main').length ? $('main') : $('body');
  root.find('nav,header,footer,script,style,noscript,form,aside').remove();
  const lines = elementLines($, root);
  const days = [];
  let cur = null;
  let misses = 0;
  const flush = () => {
    if (cur) days.push({ date: cur.date, label: cur.label, calories: cur.calories, items: toItems(cur.lines) });
    cur = null;
  };
  for (const line of lines) {
    if (looksLikeDateCell(line)) {
      flush();
      cur = { date: parseTrDate(line), label: line, lines: [], calories: null };
      misses = 0;
      continue;
    }
    if (!cur) continue;
    const kcal = extractCalories(line);
    if (kcal) {
      cur.calories = kcal;
      continue;
    }
    if (isJunkLine(line)) {
      // Art arda uzun/alakasız satırlar gelirse menü bloğu bitmiştir.
      if (++misses >= 3) flush();
      continue;
    }
    misses = 0;
    if (cur.lines.length < 12) cur.lines.push(line);
  }
  flush();
  return days.filter((d) => d.items.length >= 2);
}
