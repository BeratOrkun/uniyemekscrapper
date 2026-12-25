// Hem tarayıcıda hem de Vercel fonksiyonlarında kullanılan, bağımlılıksız yardımcılar.
// Yemek adı temizleme, kategori tahmini ve fotoğraf arama sorgusu üretimi.

export const CATEGORIES = {
  corba: 'Çorba',
  ana: 'Ana Yemek',
  vejetaryen: 'Vejetaryen',
  yardimci: 'Yardımcı Yemek',
  tatli: 'Tatlı & Meyve',
  diger: 'Diğer',
};

export const CATEGORY_ORDER = ['corba', 'ana', 'vejetaryen', 'yardimci', 'tatli', 'diger'];

/** Türkçe'ye duyarlı küçük harf + aksan katlama (arama ve karşılaştırma için). */
export function foldTr(s = '') {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/â/g, 'a')
    .replace(/î/g, 'i')
    .replace(/û/g, 'u')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** Ham menü hücresini okunabilir yemek adına çevirir. Türkçe karakterler korunur. */
export function cleanDishName(raw = '') {
  let s = String(raw)
    .replace(/ /g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  const starred = /^\s*[*•·\-–]+\s*/.test(s) && /^\s*\*/.test(s);
  s = s.replace(/^[\s*•·\-–]+/, '').replace(/[\s*]+$/, '');
  // "KıymalıBezelye" -> "Kıymalı Bezelye"
  s = s.replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, '$1 $2');
  s = s.replace(/\s*\/\s*/g, ' / ').replace(/\s*-\s*/g, ' - ').replace(/\s{2,}/g, ' ').trim();
  // "fasülye" gibi küçük harfle başlayan kelimeler: ilk harfi büyüt (Türkçe kurallarıyla).
  s = s
    .split(' ')
    .map((w) => (w.length > 2 && /^[a-zçğıöşü]/.test(w) ? w[0].toLocaleUpperCase('tr-TR') + w.slice(1) : w))
    .join(' ');
  return { name: s, starred };
}

const SMALL_WORDS = new Set(['ve', 'ile', 'ya', 'da', 'de']);

/**
 * "ŞEHRİYELİ PİRİNÇ PİLAVI" -> "Şehriyeli Pirinç Pilavı". Zaten büyük/küçük karışık yazılmış adlara dokunmaz.
 * Bazı menülerdeki kısaltmaları ("Tel Şeh.", "Pat.") da açar.
 */
export function titleCaseTr(raw = '') {
  let s = String(raw).replace(/\s+/g, ' ').trim();
  const letters = s.replace(/[^A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû]/g, '');
  const upper = letters.replace(/[^A-ZÇĞİÖŞÜÂÎÛ]/g, '').length;
  if (letters.length && upper / letters.length >= 0.7) {
    s = s
      .toLocaleLowerCase('tr-TR')
      .split(' ')
      .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.replace(/^([("'“]*)(\p{L})/u, (m, p, c) => p + c.toLocaleUpperCase('tr-TR'))))
      .join(' ')
      // "Köfte/turşu", "Köfte+patates", "Domates-salatalık": ayraçtan sonraki kelime de büyük harfle başlar.
      .replace(/([/+\-–])(\p{Ll})/gu, (m, sep, c) => sep + c.toLocaleUpperCase('tr-TR'));
  }
  return s
    .replace(/(^|\s)Şeh\.?(?=\s|$)/g, '$1Şehriyeli')
    .replace(/(^|\s)Pat\.(?=\s|$)/g, '$1Patates')
    .replace(/\s*\+\s*/g, ' + ');
}

const KW = {
  corba: ['corba', 'corbasi', 'tarhana', 'ezogelin', 'yayla', 'iskembe', 'paca', 'sup ', 'sehriye corba'],
  tatli: [
    'baklava', 'keskul', 'sutlac', 'revani', 'asure', 'puding', 'kadayif', 'helva', 'irmik', 'tatli', 'tatlisi',
    'kek', 'pasta', 'muhallebi', 'kazandibi', 'tavuk gogsu', 'supangle', 'trilece', 'profiterol', 'lokma',
    'sekerpare', 'kemalpasa', 'tulumba', 'ekmek kadayifi', 'ayva', 'kabak tatlisi', 'meyve', 'elma', 'portakal',
    'mandalina', 'muz', 'karpuz', 'kavun', 'uzum', 'armut', 'dondurma', 'sup', 'gullac', 'komposto', 'hosaf',
    'cikolata', 'kurabiye', 'brownie', 'magnolia', 'pudingi', 'jole',
  ],
  yardimci: [
    'pilav', 'pilavi', 'makarna', 'eriste', 'sehriye', 'bulgur', 'salata', 'salatasi', 'cacik', 'yogurt',
    'ayran', 'tursu', 'piyaz', 'patates kizartma', 'pure', 'spagetti', 'noodle', 'kuskus', 'mantı', 'manti',
    'borek', 'pogaca', 'gozleme', 'ezme', 'humus', 'haydari', 'lavas', 'coleslaw', 'tarator', 'garnitur',
  ],
};

function hasKw(folded, list) {
  return list.some((k) => {
    const kk = k.trim();
    return new RegExp(`(^|[^a-z])${kk.replace(/ /g, '\\s+')}`).test(folded) || (k.endsWith(' ') && folded === kk);
  });
}

/**
 * Yemek kategorisini tahmin eder. Önce anahtar kelimeler, sonra menüdeki sıra kullanılır.
 * position: menüdeki 0 tabanlı sıra; total: o günkü yemek sayısı.
 */
export function classifyDish(name, { starred = false, position = -1, total = 0 } = {}) {
  const f = foldTr(name);
  if (/corba|tarhana|ezogelin|iskembe/.test(f)) return 'corba';
  if (starred || /^etsiz\b|vejetaryen|vegan/.test(f)) return 'vejetaryen';
  if (/^(sup|meyve)$/.test(f)) return 'tatli';
  // "Fırın Tavuk But / Pat. Kızartma" gibi ana yemekler "yardımcı" sözcük içerse de ana yemektir.
  const isMeat = /tavuk|kofte|et |etli|kebap|kebabi|kavurma|kiyma|kiymali|balik|hamsi|somon|kusbasi|sucuk|sinitzel|snitzel|biftek|guvec|tas kebabi|musakka|karniyarik|dolma|sarma|turlu|bezelye|fasulye|nohut|kabak|patlican|pirasa|ispanak|kuru|taze|sote|yahni|haslama|izgara|firin/.test(
    f + ' '
  );
  if (hasKw(f, KW.tatli) && !/salata/.test(f)) return 'tatli';
  if (hasKw(f, KW.yardimci) && !(isMeat && !/salata|pilav|makarna/.test(f))) return 'yardimci';
  if (isMeat) return position === 0 && total > 3 ? 'corba' : 'ana';
  if (position === 0 && total > 3) return 'corba';
  if (position === 1) return 'ana';
  if (total > 2 && position === total - 1) return 'tatli';
  return position > 1 ? 'yardimci' : 'ana';
}

// ---- Fotoğraf arama sorguları ----

// Statik bir "yemek veritabanı" değil: yalnızca sorguyu İngilizceye çevirmek için kelime sözlüğü.
const TR_EN = {
  corba: 'soup', corbasi: 'soup', mercimek: 'lentil', 'yesil mercimek': 'green lentil', ezogelin: 'red lentil',
  tarhana: 'tarhana', yayla: 'yogurt', domates: 'tomato', mantar: 'mushroom', sebze: 'vegetable', tavuk: 'chicken',
  et: 'meat', etli: 'meat', kofte: 'meatballs', kiyma: 'minced meat', kiymali: 'minced meat', pilav: 'pilaf',
  pilavi: 'pilaf', pirinc: 'rice', 'pirinc pilavi': 'rice pilaf', 'bulgur pilavi': 'bulgur pilaf',
  'mercimek corbasi': 'lentil soup', 'tavuk sote': 'chicken saute', 'etli nohut': 'chickpea stew',
  yemegi: 'dish', yemek: 'dish', 'sehriye pilavi': 'vermicelli rice', bulgur: 'bulgur', makarna: 'pasta', eriste: 'noodles', sehriye: 'vermicelli',
  fasulye: 'beans', 'kuru fasulye': 'white bean stew', 'taze fasulye': 'green beans', nohut: 'chickpea',
  bezelye: 'peas', ispanak: 'spinach', pirasa: 'leek', kabak: 'zucchini', patlican: 'eggplant', patates: 'potato',
  havuc: 'carrot', karnabahar: 'cauliflower', brokoli: 'broccoli', biber: 'pepper', salata: 'salad',
  salatasi: 'salad', yogurt: 'yogurt', yogurtlu: 'with yogurt', cacik: 'tzatziki', ayran: 'ayran', meyve: 'fruit',
  baklava: 'baklava', sutlac: 'rice pudding', keskul: 'almond pudding', revani: 'semolina cake',
  asure: 'ashure pudding', puding: 'pudding', helva: 'halva', kadayif: 'kadaif', tatli: 'dessert',
  tatlisi: 'dessert', balik: 'fish', kebap: 'kebab', kebabi: 'kebab', guvec: 'casserole', turlu: 'vegetable stew',
  dolma: 'stuffed', sarma: 'stuffed grape leaves', borek: 'borek', manti: 'manti dumplings', pure: 'mashed',
  kizartma: 'fried', firin: 'baked', firinda: 'baked', izgara: 'grilled', haslama: 'boiled', sote: 'saute',
  kavurma: 'roasted', yahni: 'stew', musakka: 'moussaka', karniyarik: 'stuffed eggplant', begendi: 'begendi',
  'hunkar begendi': 'hunkar begendi', pancar: 'beetroot', soslu: 'with sauce', peynirli: 'cheese',
  peynir: 'cheese', yumurta: 'egg', menemen: 'menemen', omlet: 'omelette', zeytinyagli: 'olive oil',
  sup: 'chocolate pudding', kek: 'cake', pasta: 'cake', muhallebi: 'milk pudding', irmik: 'semolina',
  elma: 'apple', portakal: 'orange', muz: 'banana', mandalina: 'tangerine', piyaz: 'bean salad',
  cig: 'raw', kofte_: 'meatball', schnitzel: 'schnitzel', snitzel: 'schnitzel', sinitzel: 'schnitzel',
  spagetti: 'spaghetti', anadolu: 'anatolian', yarma: 'wheat', 'kiymali ispanak': 'spinach with minced meat',
  izmir: 'izmir', dalyan: 'meatloaf', melek: 'rice', hamsi: 'anchovy', somon: 'salmon', ciger: 'liver',
  lahana: 'cabbage', bamya: 'okra', enginar: 'artichoke', barbunya: 'borlotti beans', lazanya: 'lasagna',
  pizza: 'pizza', hamburger: 'hamburger', kumpir: 'baked potato', gozleme: 'gozleme', pide: 'pide',
  lahmacun: 'lahmacun', cikolata: 'chocolate', kazandibi: 'kazandibi', gullac: 'gullac', komposto: 'compote',
};

// Arama yaparken anlamı daraltmayan / yanıltan sözcükler.
const NOISE = new Set(['etsiz', 'ozel', 'usulu', 'usul', 'ev', 'yapimi', 'bol', 'kucuk', 'buyuk', 've', 'ile', 'pat.', 'pat', 'adet', 'porsiyon']);

function stripNoise(name) {
  return name
    .replace(/\([^)]*\)/g, ' ') // parantez içi açıklamalar
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\d+\s*(gr|g|ml|kcal|adet)\b/gi, ' ')
    .replace(/[*"'.,:;!?]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOISE.has(foldTr(w)))
    .join(' ')
    .trim();
}

// Türkçe ekleri (iyelik, -li/-lı vb.) atarak sözlükte karşılık arar: "kavurması" -> "kavurma".
function lookupWord(w) {
  if (TR_EN[w]) return TR_EN[w];
  for (const suf of ['leri', 'lari', 'li', 'lu', 'si', 'su', 'i', 'u', 'yi', 'yu']) {
    if (w.length - suf.length >= 3 && w.endsWith(suf) && TR_EN[w.slice(0, -suf.length)]) return TR_EN[w.slice(0, -suf.length)];
  }
  // "yemeği" -> "yemek" gibi ğ/k yumuşaması
  if (/gi$/.test(w) && TR_EN[w.slice(0, -2) + 'k']) return TR_EN[w.slice(0, -2) + 'k'];
  return null;
}

function toEnglish(trName) {
  const words = foldTr(trName).split(/\s+/).filter(Boolean);
  const out = [];
  let known = 0;
  for (let i = 0; i < words.length; i++) {
    const pair = i < words.length - 1 ? `${words[i]} ${words[i + 1]}` : null;
    const hit = !pair || !TR_EN[pair] ? lookupWord(words[i]) : null;
    if (pair && TR_EN[pair]) {
      out.push(TR_EN[pair]);
      known += 2;
      i++;
    } else if (hit) {
      out.push(hit);
      known++;
    } else if (words.length === 1 || /^(baklava|kebap|kebab|dolma|borek|manti|pide|lahmacun|kofte|hunkar|begendi|tarhana|ezogelin)$/.test(words[i])) {
      // Uluslararası bilinen yemek adları olduğu gibi kalır.
      out.push(words[i]);
    }
  }
  // Tek bir İngilizce kelimeye bile dönüşmediyse çeviri anlamsızdır.
  if (!known) return null;
  // Bilinmeyen Türkçe kelimeler İngilizce aramayı daraltmasın diye atılır; tekrarlar silinir.
  return [...new Set(out.join(' ').split(' '))].join(' ');
}

/**
 * Bir yemek adı için en özelden en genele doğru arama sorguları üretir.
 * Örn. "Hünkar Beğendi (Kuzu)" -> ["Hünkar Beğendi (Kuzu)"?, "Hünkar Beğendi", "hunkar begendi"(en), "Beğendi"]
 */
export function buildSearchQueries(rawName) {
  const full = cleanDishName(rawName).name.replace(/\s*\/\s*/g, ' / ');
  const firstPart = full.split(' / ')[0].trim(); // "Fırın Tavuk But / Pat. Kızartma" -> "Fırın Tavuk But"
  const cleaned = stripNoise(firstPart);
  const words = cleaned.split(/\s+/).filter(Boolean);
  const list = [];
  const push = (q, lang, level) => {
    q = (q || '').replace(/\s{2,}/g, ' ').trim();
    if (q.length < 2) return;
    if (list.some((x) => foldTr(x.q) === foldTr(q) && x.lang === lang)) return;
    list.push({ q, lang, level });
  };
  push(cleaned, 'tr', 'tam');
  const en = toEnglish(cleaned);
  if (en) push(en, 'en', 'ingilizce');
  if (words.length > 2) push(words.slice(-2).join(' '), 'tr', 'kısa');
  if (words.length > 1) {
    const last = words[words.length - 1];
    // "Mercimek Çorbası" -> "Çorbası" anlamsız derecede genel: son kelime yalnızca özgünse dene.
    if (last.length >= 5 && !/^(corbasi|corba|yemegi|yemek|salatasi|pilavi|tatlisi|kizartma|sote|haslama)$/.test(foldTr(last))) {
      push(last, 'tr', 'genel');
    }
    const enLast = toEnglish(words.slice(-2).join(' '));
    if (enLast && enLast !== en) push(enLast, 'en', 'genel-en');
  }
  return list;
}

const GENERIC = new Set([
  'corba', 'corbasi', 'soup', 'yemegi', 'yemek', 'salata', 'salatasi', 'salad', 'pilav', 'pilavi', 'pilaf',
  'tatli', 'tatlisi', 'dessert', 'sote', 'saute', 'kizartma', 'kizartmasi', 'fried', 'haslama', 'boiled',
  'firin', 'firinda', 'baked', 'izgara', 'grilled', 'soslu', 'sauce', 'roasted', 'stew', 'casserole',
]);
const IGNORE_EN = new Set(['with', 'dish', 'meat', 'food']);

/**
 * Bir görselin etiket/başlığının yemekle ne kadar ilgili olduğunu puanlar.
 * 0 = alakasız, ≥0.5 = kabul edilebilir, 1+ = güçlü eşleşme (en fazla 1.5).
 */
export function relevanceScore(dishName, text) {
  const hay = foldTr(text || '').split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!hay.length) return 0;
  const base = stripNoise(cleanDishName(dishName).name.split(' / ')[0]);
  const trTokens = foldTr(base).split(/\s+/).filter((w) => w.length > 2);
  const en = toEnglish(base) || '';
  const enTokens = en.split(/\s+/).filter((w) => w.length > 2 && !IGNORE_EN.has(w));
  if (!trTokens.length && !enTokens.length) return 0;
  const match = (t) =>
    hay.some((w) => {
      const stem = t.slice(0, Math.max(4, t.length - 3));
      return w.startsWith(stem) || (w.length >= 4 && t.startsWith(w));
    });
  // "Çorbası", "yemeği", "pilaf" gibi genel kelimeler tek başına eşleşmeyi kanıtlamaz:
  // "Mercimek Çorbası" için bir "domates çorbası" fotoğrafı kabul eşiğinin altında kalır.
  const weight = (t) => (GENERIC.has(t) ? 0.3 : 1);
  const hit = (list) => {
    const total = list.reduce((n, t) => n + weight(t), 0);
    return total ? list.filter(match).reduce((n, t) => n + weight(t), 0) / total : 0;
  };
  // İngilizce çeviri adın yalnızca bir kısmını kapsıyorsa (bilinmeyen kelimeler) güveni düşür.
  const coverage = trTokens.length ? Math.min(1, en.split(/\s+/).filter(Boolean).length / trTokens.length) : 1;
  // Türkçe ve İngilizce aynı anlamı iki kez saydığı için en iyi grubu esas al; ikisi de
  // eşleşiyorsa ya da tam Türkçe ad geçiyorsa (ör. "Pirinç pilavı") sıralamada öne çıkar.
  const trHit = hit(trTokens);
  const enHit = hit(enTokens) * coverage;
  // Türkçe kelimeler metinde art arda geçiyor mu? ("pirinc pilavi")
  const folded = ` ${hay.join(' ')} `;
  const fullPhrase =
    trTokens.length > 1 &&
    trTokens.every((t, i) => {
      const stem = t.slice(0, Math.max(4, t.length - 3));
      return i === 0 ? folded.includes(` ${stem}`) : new RegExp(`${trTokens[i - 1].slice(0, 4)}[a-z]*\\s+${stem}`).test(folded);
    });
  return Math.max(trHit, enHit) + 0.2 * Math.min(trHit, enHit) + (fullPhrase ? 0.3 : 0);
}
