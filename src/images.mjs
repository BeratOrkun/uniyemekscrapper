// Yemek görselleri — ortak yardımcılar (bağımlılık yok).
//
// Görseller bir kez Wikimedia'dan indirilip docs/img/yemek/ altında BU REPODA
// saklanır; uygulama onları GitHub Pages'ten alır. Çalışma anında hiçbir dış
// görsel servisine istek atılmaz (sınırsız, ücretsiz, kalıcı).
//
//   docs/img/yemek/<slug>.webp   192×192 kare, WebP
//   docs/img/yemek/index.json    yemek anahtarı → dosya + lisans/yazar bilgisi
//   images/overrides.json        elle düzeltmeler (yanlış görseli değiştir / kaldır)
//
// Menü JSON'larında her yemeğe "image": "img/yemek/<slug>.webp" eklenir
// (yalnızca görseli olanlara). Yol docs/ köküne göredir.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const IMG_DIR_REL = "img/yemek";
export const IMAGE_PATH_RE = /^img\/yemek\/[a-z0-9-]{1,80}\.webp$/;

const TR_MAP = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

// "Ekmek (50 gr)" → "ekmek", "Tavuk  Sote*" → "tavuk sote"
export function dishKey(name) {
  return String(name ?? "")
    .toLocaleLowerCase("tr")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b\d+([.,]\d+)?\s*(gr|g|gram|ml|cl|lt|l|adet|kg|porsiyon|dilim)\b/g, " ")
    .replace(/[^a-zçğıöşüâîû\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(key) {
  return dishKey(key)
    .replace(/[çğıöşüâîû]/g, (c) => TR_MAP[c] || c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

// Türkçe tamlama eki → sözlük biçimi (yalnızca son kelime, yalnızca bilinenler).
// "mercimek çorbası" → "mercimek çorba" değil; bu yalnızca TEK kelimeye
// indirilmiş genel aramada kullanılır: "çorbası" → "çorba".
const HEAD_FORMS = {
  "çorbası": "çorba", "pilavı": "pilav", "kebabı": "kebap", "salatası": "salata",
  "yemeği": "yemek", "tatlısı": "tatlı", "böreği": "börek", "köftesi": "köfte",
  "dolması": "dolma", "helvası": "helva", "kızartması": "kızartma", "sarması": "sarma",
  "turşusu": "turşu", "keki": "kek", "kavurması": "kavurma", "güveci": "güveç",
  "tavası": "tava", "musakkası": "musakka", "makarnası": "makarna", "püresi": "püre",
  "sütlacı": "sütlaç", "muhallebisi": "muhallebi", "lokması": "lokma", "baklavası": "baklava",
  "revanisi": "revani", "kadayıfı": "kadayıf", "mantısı": "mantı", "şiş": "şiş",
  "pidesi": "pide", "tostu": "tost", "omleti": "omlet", "menemeni": "menemen",
  "sosu": "sos", "piyazı": "piyaz", "cacığı": "cacık", "ayranı": "ayran", "suyu": "meyve suyu"
};

// Genel aramada tek başına anlamsız kelimeler
const STOP_WORDS = new Set(["yemek", "yemeği", "usulü", "soslu", "sos", "ızgara", "fırın", "fırında",
  "kremalı", "etli", "etsiz", "tavuklu", "sebzeli", "peynirli", "kıymalı", "zeytinyağlı", "haşlanmış",
  "taze", "kuru", "mevsim", "karışık", "özel", "ev", "ve", "ile", "alternatif", "vegan", "porsiyon"]);

// Arama varyantları: [{ q, kind }] — önce tam ad, sonra baştan kelime düşürülmüş
// ("kremalı mantar çorbası" → "mantar çorbası" → "çorba"). Türkçede baş isim sondadır.
// "Hamburger / Turşu", "Fırın Tavuk But/Pat. Kızartma", "Ispanak-Yoğurt", "Tavuk Izgara +Püre"
// → asıl yemek ilk parçadır; yan ürün (turşu, yoğurt, ketçap) görsel seçiminde yok sayılır.
export function mainDish(name) {
  const first = String(name ?? "").split(/\s*[\/+]\s*|\s+-\s+|(?<=[a-zçğıöşü])-(?=[a-zçğıöşü])/i)[0];
  return dishKey(first) ? first : String(name ?? "");
}

export function searchVariants(name) {
  const key = dishKey(mainDish(name));
  const words = key.split(" ").filter(Boolean);
  const out = [{ q: key, kind: "tam" }];
  for (let i = 1; i < words.length; i++) {
    const tail = words.slice(i);
    if (tail.length === 1) {
      const w = HEAD_FORMS[tail[0]] || tail[0];
      if (w.length >= 3 && !STOP_WORDS.has(w)) out.push({ q: w, kind: "genel" });
    } else {
      out.push({ q: tail.join(" "), kind: "genel" });
    }
  }
  if (words.length === 1 && HEAD_FORMS[words[0]]) out.push({ q: HEAD_FORMS[words[0]], kind: "genel" });
  const seen = new Set();
  return out.filter((v) => v.q && !seen.has(v.q) && seen.add(v.q));
}

export async function loadImageIndex(docsDir) {
  try {
    const idx = JSON.parse(await readFile(path.join(docsDir, IMG_DIR_REL, "index.json"), "utf8"));
    if (idx && typeof idx.items === "object") return idx;
  } catch { /* ilk çalıştırma */ }
  return { schemaVersion: 1, updated: null, items: {}, missing: {} };
}

// Bir anahtarın görsel kaydı (eşleme/alias dahil)
export function imageFor(index, name) {
  const e = index?.items?.[dishKey(name)];
  return e && e.file ? `${IMG_DIR_REL}/${e.file}` : null;
}

// Lisansı atıf (yazar/lisans adı) gerektiren görsel mi? Pixabay, CC0 ve kamu malı gerektirmez.
export function needsCredit(entry) {
  if (!entry || entry.source !== "wikimedia") return false;
  return !/^(cc0|public domain|pd\b|pd-)/i.test(String(entry.license || "").trim());
}

export function attachImages(days, index) {
  let changed = false;
  for (const day of Object.values(days || {})) {
    for (const meal of Object.values(day?.meals || {})) {
      for (const it of meal?.items || []) {
        // Yemeğin kendi görseli yoksa adındaki anahtar kelimeye göre kategori görseli
        const entry = entryFor(index, it.name, it.category);
        const img = entry ? `${IMG_DIR_REL}/${entry.file}` : null;
        if (img && it.image !== img) { it.image = img; changed = true; }
        else if (!img && "image" in it) { delete it.image; changed = true; }
        // Atıf gerektiren görsel işaretlenir: uygulama Instagram görselinde bunları kullanmaz
        const credit = !!img && needsCredit(entry);
        if (credit && it.imageCredit !== true) { it.imageCredit = true; changed = true; }
        else if (!credit && "imageCredit" in it) { delete it.imageCredit; changed = true; }
        // Atıf gerektiren görselin yerine (Instagram görseli için) atıfsız kategori görseli
        const catKey = credit ? (categoryKey(it.name) || menuCategoryKey(it.category)) : null;
        const alt = catKey && index.items[catKey]?.file && !needsCredit(index.items[catKey]) ? `${IMG_DIR_REL}/${index.items[catKey].file}` : null;
        if (alt && it.imageAlt !== alt) { it.imageAlt = alt; changed = true; }
        else if (!alt && "imageAlt" in it) { delete it.imageAlt; changed = true; }
      }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Pixabay etiket eşleşmesi (sıkı). Pixabay etiketleri ilgili kelimeleri de
// içerdiği için ("kol" → kol/el fotoğrafı, "köfte" → kayısılı köfte tatlısı,
// "kuru fasulye" → çiğ fasulye tanesi) gevşek eşleşme yanlış görsel getiriyordu.
//  • Çok kelimeli ad: ilk 6 etiketten biri adın kendisi olmalı.
//  • Tek kelimeli ad: ilk 2 etiketten biri olmalı (çoğul eki serbest).
//  • Pişmiş yemek adı (etli/etsiz/yemeği/zeytinyağlı…): etiketlerde pişmiş yemek
//    işareti de olmalı (çiğ sebze/bakliyat fotoğrafı elenir).
//  • Tuzlu yemekte (köfte, çorba, pilav…) ilk etiketler tatlıysa elenir.
// ---------------------------------------------------------------------------
const fold = (s) => String(s || "").toLocaleLowerCase("tr")
  .replace(/ı/g, "i").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g")
  .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const COOKED_NAME = /\b(etli|etsiz|yemegi|zeytinyagli|kavurma|sote|haslama|guvec|tava|firin|firinda|kiymali)\b/;
// "yemek", "mutfak" Pixabay'de genel "gıda/mutfak" çevirisi → pişmiş yemek kanıtı sayılmaz
const COOKED_TAG = /\b(yemegi|pismis|guvec|tencere|corba|corbasi|tabak|plaka|kase|kasesi|aksam yemegi|ogle yemegi|turk mutfagi|sote|kavurma|haslama|firinda|izgara|kizartilmis|sicak yemek)\b/;
const RAW_TAG = /\b(kurutulmus|kuru taneler|hasat|tohum|tohumlar|tohumlari|cig|bilesen|malzeme|malzemeler|taneler)\b/;
const SAVORY = /\b(kofte|kofteli|kebap|kebabi|corba|corbasi|pilav|pilavi|borek|boregi|yemegi|tavuk|et|etli|etsiz|sote|kavurma|tava|guvec|dolma|sarma|makarna|manti|pide|doner)\b/;
const SWEET = /\b(tatli|tatlisi|tatlilar|pasta|kek|kurabiye|dondurma|seker|cikolata|tart|turta)\b/;

export function pixabayTagMatch(q, tags, name = q) {
  const list = String(tags || "").split(",").map(fold).filter(Boolean);
  const fq = fold(q);
  if (!fq || !list.length) return false;
  const plural = (t) => t === fq || t === `${fq}ler` || t === `${fq}lar`;
  const ok = fq.includes(" ") ? list.slice(0, 6).some(plural) : list.slice(0, 2).some(plural);
  if (!ok) return false;
  const fname = fold(name);
  // "yemek pişirmek" (pişirme) etiketi çiğ malzeme fotoğraflarında da var → sayılmaz
  if (COOKED_NAME.test(fname) && (!list.some((t) => !/pisirme/.test(t) && COOKED_TAG.test(t)) || list.some((t) => RAW_TAG.test(t)))) return false;
  if (SAVORY.test(fname) && list.slice(0, 3).some((t) => SWEET.test(t))) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Kategori yedeği: yemeğin kendi görseli bulunamadıysa adındaki anahtar
// kelimeye göre genel bir görsel ("Etsiz Pırasa Yemeği" → sebze yemeği,
// "Hanımağa Çorbası" → çorba). Sıra önemlidir: ilk eşleşen kural kazanır.
// Hedef, index'teki bir yemek ya da images/overrides.json'daki "kategori …" kaydı.
// ---------------------------------------------------------------------------
export const CATEGORY_RULES = [
  [/corba/, "kategori çorba"],
  [/salata|piyaz|cacik|coleslaw/, "kategori salata"],
  [/ayran/, "ayran"],
  [/hosaf|komposto/, "komposto"],
  [/tantuni|\bdurum|\blavas/, "kategori kebap"], // "baklavası" içindeki "lavas" eşleşmesin
  [/ankara tava/, "kategori et"],
  [/tatli|baklava|helva|muhallebi|sutlac|puding|\bkek\b|\bkup\b|pasta|brownie|trilece|tiramisu|revani|kadayif|magnolia|red velvet|cheesecake|profiterol|supangle|\bsup\b|pembe sultan|love bomb|irmik|keskul|kazandibi|tulumba|asure/, "kategori tatlı"],
  [/tavuk|pilic|hindi|baget|kanat|\bbut\b|sinitzel|snitzel|nugget|taleks/, "kategori tavuk"],
  [/kebap|kebabi|kebab|doner|iskender|cokertme/, "kategori kebap"],
  [/kofte/, "tepsi köfte"],
  [/mantar/, "kategori mantar"],
  [/kavurma|rosto|biftek|pirzola|haslama|kuzu|dana|et sote|et yemegi|tas kebab/, "kategori et"],
  [/mercimek/, "mercimek çorbası"],
  [/kuru fasul/, "etli kuru fasulye"],
  [/fasul/, "zeytinyağlı taze fasulye"],
  [/nohut/, "kategori nohut"],
  [/patates/, "kategori patates"],
  [/bulgur/, "bulgur pilavı"],
  [/pilav/, "pirinç pilavı"],
  [/guvec|besamel/, "kategori güveç"],
  [/makarna|spagetti|eriste|manti|noodle/, "makarna"],
  [/borek|pogaca|pide|gozleme/, "pırasalı börek"],
  [/ispanak|pirasa|kabak|bezelye|karnabahar|karnibahar|kereviz|biber|patlican|turlu|sebze|brokoli|lahana|pancar|bamya|enginar|havuc/, "kategori sebze"],
  [/peynir/, "beyaz peynir"],
  [/zeytin/, "siyah zeytin"],
  [/yumurta|omlet|menemen/, "haşlanmış yumurta"],
  [/yogurt/, "yoğurt"],
  [/ezme|recel|\bbal\b|tereyag|nutella|pekmez|tahin/, "kategori kahvaltı"],
  [/meyve|elma|portakal|mandalina|\bmuz\b|armut|uzum/, "meyve"]
];

function foldName(s) {
  return String(s || "").toLocaleLowerCase("tr")
    .replace(/ı/g, "i").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ğ/g, "g")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

// Kural eşleşmesi: önce ana yemek ("Körili Tavuk / Patates…" → "Körili Tavuk"), sonra tam ad
export function categoryKey(name) {
  for (const text of [foldName(mainDish(name)), foldName(name)]) {
    for (const [re, target] of CATEGORY_RULES) if (re.test(text)) return dishKey(target);
  }
  return null;
}

// Menüdeki tür alanı (yalnızca anlamı net olanlar). "ANA YEMEK", "YARDIMCI YEMEK",
// "TATLI / YANINDA" (ayran/meyve de olabilir) gibi belirsiz türlerde görsel tahmin edilmez.
const MENU_CATEGORY = [
  [/^corba$/, "kategori çorba"],
  [/^tatli$/, "kategori tatlı"],
  [/^salata$/, "kategori salata"],
  [/^meyve$/, "meyve"],
  [/^borek$/, "pırasalı börek"],
  [/^makarna$/, "makarna"],
  [/^pilav$/, "pirinç pilavı"],
  [/^(hosaf|komposto)$/, "komposto"],
  [/^yogurt$/, "yoğurt"]
];
export function menuCategoryKey(category) {
  const c = foldName(category);
  for (const [re, target] of MENU_CATEGORY) if (re.test(c)) return dishKey(target);
  return null;
}

// Yazım farklarını yok sayan anahtar: "Mercimek Çorba" = "Mercimek Çorbası",
// "Kuru Fasülye" = "Kuru Fasulye", "KıymalıBezelye" = "Kıymalı Bezelye", "Kebabı" = "Kebap"
export function looseKey(name) {
  const words = foldName(dishKey(name)).split(" ").filter(Boolean);
  if (!words.length) return "";
  let last = words[words.length - 1];
  if (last.length > 5) last = last.replace(/(si|su)$/, "");
  if (last.length > 4) last = last.replace(/[iu]$/, "");
  last = last.replace(/b$/, "p").replace(/g$/, "k");
  words[words.length - 1] = last;
  return words.join("");
}

// index → { gevşek anahtar → kayıt } (kendi fotoğrafımız, sonra atıfsız, sonra diğerleri öncelikli)
const LOOSE_CACHE = new WeakMap();
function looseMap(index) {
  const items = index?.items;
  if (!items) return new Map();
  let m = LOOSE_CACHE.get(items);
  if (m) return m;
  m = new Map();
  const rank = (e) => (e.source === "kendi" ? 0 : needsCredit(e) ? 2 : 1) + (e.alias ? 0.5 : 0);
  for (const [k, e] of Object.entries(items)) {
    if (!e?.file || k.startsWith("kategori ")) continue;
    const lk = looseKey(k);
    const cur = m.get(lk);
    if (!cur || rank(e) < rank(cur)) m.set(lk, e);
  }
  LOOSE_CACHE.set(items, m);
  return m;
}

// Adın sonundaki bilinen yemek: "Beypazarı Tarhana Çorba" → "tarhana çorbası", "Fındıklı Keşkül" → "keşkül"
function suffixMatch(index, name) {
  const words = foldName(dishKey(name)).split(" ").filter(Boolean);
  const m = looseMap(index);
  for (let i = 1; i < words.length; i++) {
    const e = m.get(looseKey(words.slice(i).join(" ")));
    if (e) return e;
  }
  return null;
}

// Yemeğin görsel kaydı:
//  1) kendi fotoğrafımız (images/fotograflar) — yazım farkı olsa da
//  2) yemeğin kayıtlı görseli
//  3) aynı yemeğin farklı yazılışının daha önce kaydedilmiş görseli
//  4) adının sonundaki bilinen yemeğin görseli ("Beypazarı Tarhana Çorbası" → tarhana çorbası)
//  5) adındaki kelimeye göre kategori, 6) menüdeki türüne göre kategori
export function entryFor(index, name, category) {
  const own = index?.items?.[dishKey(name)];
  const loose = looseMap(index).get(looseKey(name));
  if (loose && loose.source === "kendi") return loose;
  if (own && own.file) return own;
  if (loose) return loose;
  const tail = suffixMatch(index, name);
  if (tail) return tail;
  for (const cat of [categoryKey(name), menuCategoryKey(category)]) {
    const e = cat && index?.items?.[cat];
    if (e && e.file) return e;
  }
  return null;
}
