// Türkçe menü sayfalarındaki tarih ifadelerini ISO (YYYY-MM-DD) biçimine çevirir.
import { foldTr } from '../../js/food-utils.js';

const MONTHS = {
  ocak: 1, subat: 2, mart: 3, nisan: 4, mayis: 5, haziran: 6, temmuz: 7, agustos: 8, eylul: 9, ekim: 10,
  kasim: 11, aralik: 12,
  oca: 1, sub: 2, mar: 3, nis: 4, may: 5, haz: 6, tem: 7, agu: 8, eyl: 9, eki: 10, kas: 11, ara: 12,
};
const MONTH_RE = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');

const pad = (n) => String(n).padStart(2, '0');

function iso(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

function guessYear(m, d, ref = new Date()) {
  // Yıl yazılmamışsa referans tarihe en yakın yılı seç (Aralık -> Ocak geçişi için).
  const y = ref.getFullYear();
  const candidates = [y - 1, y, y + 1].map((yy) => ({ yy, t: Date.UTC(yy, m - 1, d) }));
  candidates.sort((a, b) => Math.abs(a.t - ref.getTime()) - Math.abs(b.t - ref.getTime()));
  return candidates[0].yy;
}

/** Metin içindeki ilk tarihi bulur. Bulamazsa null. */
export function parseTrDate(text, ref = new Date()) {
  if (!text) return null;
  const t = foldTr(String(text));
  let m;
  // 2026-12-07
  if ((m = /\b(20\d{2})[-./](\d{1,2})[-./](\d{1,2})\b/.exec(t))) return iso(+m[1], +m[2], +m[3]);
  // 07.12.2026 / 7/12/26
  if ((m = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(t))) return iso(+m[3], +m[2], +m[1]);
  // 7 Aralık 2026 (Pazartesi)
  const re = new RegExp(`\\b(\\d{1,2})\\s*(${MONTH_RE})[a-z]*\\.?\\s*(\\d{4})?`);
  if ((m = re.exec(t))) {
    const mon = MONTHS[m[2]];
    const day = +m[1];
    const year = m[3] ? +m[3] : guessYear(mon, day, ref);
    return iso(year, mon, day);
  }
  // 07.12 (yılsız)
  if ((m = /\b(\d{1,2})[./](\d{1,2})\b/.exec(t))) {
    const mon = +m[2];
    const day = +m[1];
    if (mon <= 12 && day <= 31) return iso(guessYear(mon, day, ref), mon, day);
  }
  return null;
}

export function looksLikeDateCell(text) {
  const t = foldTr(text || '').trim();
  if (!t || t.length > 60) return false;
  return !!parseTrDate(t) && (/\d/.test(t));
}

const DAYS = ['pazar', 'pazartesi', 'sali', 'carsamba', 'persembe', 'cuma', 'cumartesi'];
export function isDayNameOnly(text) {
  return DAYS.includes(foldTr(text || '').trim());
}

const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const TR_WEEKDAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

/** "2026-12-24" -> { day: 24, month: 'Aralık', year: 2026, weekday: 'Perşembe', long: '24 Aralık 2026 Perşembe' } */
export function trDateParts(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const weekday = TR_WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const month = TR_MONTHS[mo - 1];
  return { day: d, month, year: y, weekday, long: `${d} ${month} ${y} ${weekday}` };
}

/** Türkiye saatine göre bugünün tarihi (Vercel sunucuları UTC çalışır). */
export function todayIstanbul(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function isIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return !!m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === s;
}
