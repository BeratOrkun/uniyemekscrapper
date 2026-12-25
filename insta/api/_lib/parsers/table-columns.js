// Strateji 1: Tablo başlık satırında tarihler, her sütun bir gün.
// (Gazi Üniversitesi ve birçok SKS sayfası bu düzeni kullanır.)
//
//  | 7 Aralık Pzt  | 8 Aralık Salı | ...
//  | Tarhana Ç.    | Mantar Ç.     | ...
//  | ...           | ...           |
import { looksLikeDateCell, parseTrDate } from '../dates.js';
import { elementLines, extractCalories, toItems } from './common.js';

export const name = 'tablo-sutun';

export function parse($) {
  const days = [];
  $('table').each((_, table) => {
    // İç içe tablolarda yalnızca en içteki tabloları işle.
    if ($(table).find('table').length) return;
    const rows = $(table).find('tr').toArray();
    let current = null; // { cols: [{date,label,lines:[],calories}] }
    const flush = () => {
      if (!current) return;
      for (const c of current.cols) {
        days.push({ date: c.date, label: c.label, calories: c.calories, items: toItems(c.lines) });
      }
      current = null;
    };
    for (const tr of rows) {
      const cells = $(tr).children('td,th').toArray();
      if (!cells.length) continue;
      const texts = cells.map((c) => elementLines($, c).join(' '));
      const dateCells = texts.filter(looksLikeDateCell).length;
      if (dateCells >= Math.max(1, Math.ceil(cells.length / 2)) && cells.length >= 1) {
        flush();
        current = {
          cols: texts.map((t) => ({ date: parseTrDate(t), label: t, lines: [], calories: null })),
        };
        continue;
      }
      if (!current) continue;
      // Hücre sayısı başlıktan farklıysa (birleştirilmiş hücre) sırayla eşle.
      cells.forEach((cell, i) => {
        const col = current.cols[i];
        if (!col) return;
        const lines = elementLines($, cell);
        const kcal = extractCalories(lines.join(' '));
        if (kcal) col.calories = kcal;
        col.lines.push(...lines);
      });
    }
    flush();
  });
  return days.filter((d) => d.date);
}
