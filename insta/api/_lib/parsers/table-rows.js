// Strateji 2: Her satır bir gün. İlk hücrede tarih, diğer hücrelerde yemekler.
//
//  | 07.12.2026 | Mercimek Çorbası | Tavuk Sote | Pilav | Ayran |
//  | 08.12.2026 | ...
// Ya da tek hücrede "07.12.2026<br>Mercimek Çorbası<br>..." biçimi.
import { looksLikeDateCell, parseTrDate } from '../dates.js';
import { elementLines, extractCalories, toItems } from './common.js';

export const name = 'tablo-satir';

export function parse($) {
  const days = [];
  $('table').each((_, table) => {
    if ($(table).find('table').length) return;
    $(table)
      .find('tr')
      .each((__, tr) => {
        const cells = $(tr).children('td,th').toArray();
        if (!cells.length) return;
        const first = elementLines($, cells[0]);
        // Tarih ilk hücrenin ilk satırlarından birinde olmalı.
        const dateIdx = first.slice(0, 3).findIndex(looksLikeDateCell);
        if (dateIdx === -1) return;
        const date = parseTrDate(first[dateIdx]);
        const dateLabel = first.slice(0, dateIdx + 1).join(' ');
        // Yanındaki gün adı satırını ("Pazartesi") atla.
        const rest = first.slice(dateIdx + 1).filter((l) => !/^(pazar|pazartesi|sal[ıi]|[çc]ar[şs]amba|per[şs]embe|cuma|cumartesi)$/i.test(l));
        const lines = [...rest];
        for (const c of cells.slice(1)) lines.push(...elementLines($, c));
        // Satırdaki diğer hücrelerden birinde de tarih varsa bu bir başlık satırıdır (strateji 1'in işi).
        if (cells.slice(1).some((c) => looksLikeDateCell(elementLines($, c).join(' ')))) return;
        days.push({ date, label: dateLabel, calories: extractCalories(lines.join(' ')), items: toItems(lines) });
      });
  });
  return days;
}
