// Belediyenin sayfası sunuculardan gelen istekleri kabul etmiyor (403). Haftalık menü, sayfadaki
// "Bu haftanın menüsü" bölümü kopyalanıp insta/genclik-menu.txt dosyasına yapıştırılarak verilir.
const AY = { ocak: 1, şubat: 2, mart: 3, nisan: 4, mayıs: 5, haziran: 6, temmuz: 7, ağustos: 8, eylül: 9, ekim: 10, kasım: 11, aralık: 12 };
const DATE = /(\d{1,2})\s*(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)(?:\s+20\d{2})?/iu;
const RANGE = /\d\s*\p{L}*\s*[–—-]\s*\d{1,2}\s*\p{L}+/u; // "21 Aralık – 25 Aralık 2026"
const DAY = /(pazartesi|salı|çarşamba|perşembe|cumartesi|cuma|pazar)(?!\p{L})/giu;

/** Metindeki günleri okur: { "2026-12-21": ["Domates Çorbası", …] }. Yıl, bugüne en yakın olan seçilir. */
export function parseGenclikText(text, today) {
  const days = {};
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#') || RANGE.test(line)) continue;
    const m = DATE.exec(line.replace(/I/g, 'ı').replace(/İ/g, 'i'));
    if (m) {
      const y = Number(today.slice(0, 4));
      const md = `${String(AY[m[2].toLocaleLowerCase('tr')]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      cur = [y - 1, y, y + 1].map((n) => `${n}-${md}`).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(today)) - Math.abs(Date.parse(b) - Date.parse(today)))[0];
      days[cur] ||= [];
      line = line.slice(m.index + m[0].length);
    }
    line = line.replace(DAY, '').replace(/^[\s:,.–-]+/, '').trim();
    if (!cur || !line) continue;
    days[cur].push(...line.split(/[·•|;,]/).map((s) => s.trim()).filter((s) => s.length > 1));
  }
  // Eksik ya da sayfanın başka yerinden metin karışmış gün kullanılmaz.
  return Object.fromEntries(Object.entries(days).filter(([, l]) => l.length >= 3 && l.length <= 8 && l.every((s) => s.length <= 60)));
}
