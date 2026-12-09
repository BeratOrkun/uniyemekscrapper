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
        const img = imageFor(index, it.name);
        if (img && it.image !== img) { it.image = img; changed = true; }
        else if (!img && "image" in it) { delete it.image; changed = true; }
        // Atıf gerektiren görsel işaretlenir: uygulama Instagram görselinde bunları kullanmaz
        const credit = !!img && needsCredit(index.items[dishKey(it.name)]);
        if (credit && it.imageCredit !== true) { it.imageCredit = true; changed = true; }
        else if (!credit && "imageCredit" in it) { delete it.imageCredit; changed = true; }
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
