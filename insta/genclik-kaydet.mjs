// GitHub kaydındaki (issue) menüyü doğrulayıp insta/genclik-menu.txt dosyasına yazar.
import fs from 'node:fs/promises';
import { parseGenclikText } from './genclik-metin.mjs';
import { todayIstanbul } from './api/_lib/dates.js';

const days = parseGenclikText(process.env.MENU || '', todayIstanbul());
const dates = Object.keys(days).sort();
if (!dates.length) { console.error('Metinde geçerli menü yok.'); process.exit(1); }
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
await fs.writeFile(new URL('./genclik-menu.txt', import.meta.url),
  dates.map((d) => `${Number(d.slice(8))} ${AY[Number(d.slice(5, 7)) - 1]}: ${days[d].join(' · ')}`).join('\n') + '\n');
console.log(dates.join(', '));
