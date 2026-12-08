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

// Menü günlerine "image" alanını ekler/kaldırır. Değişiklik olduysa true döner.
export function attachImages(days, index) {
  let changed = false;
  for (const day of Object.values(days || {})) {
    for (const meal of Object.values(day?.meals || {})) {
      for (const it of meal?.items || []) {
        const img = imageFor(index, it.name);
        if (img && it.image !== img) { it.image = img; changed = true; }
        else if (!img && "image" in it) { delete it.image; changed = true; }
      }
    }
  }
  return changed;
}
