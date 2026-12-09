// Menülerdeki yemekler için görsel bulur, indirir ve BU REPODA saklar.
//
//   node scripts/fetch-images.mjs            yeni yemekler için ara (çalıştırma başına sınırlı)
//   MAX_NEW=300 node scripts/fetch-images.mjs   ilk doldurma
//   RETRY_MISSING=1 ...                     bulunamayanları beklemeden yeniden dene
//
// Kaynaklar (sırayla):
//  1) Pixabay (PIXABAY_KEY varsa) — Pixabay İçerik Lisansı, atıf gerekmez.
//     API kuralları: görsel Pixabay'den gösterilmez (hotlink yok), bir kez
//     indirilip repoda saklanır; bulunan/bulunamayan sonuç index.json'da
//     tutulur (24 saat önbellek kuralını fazlasıyla karşılar); toplu indirme yok,
//     istekler aralıklı (dakikada 100 sınırının altında).
//  2) Wikimedia (önce Wikidata'daki yemek maddesinin resmi, yoksa Commons
//     dosya araması). Yalnızca serbest lisanslar (CC0, kamu malı, CC BY, CC BY-SA);
//     yazar ve lisans index.json'a ve docs/gorseller.html'e yazılır.
//
// Anahtar: ortam değişkeni PIXABAY_KEY ya da repo kökündeki .env (git'e girmez).
//   REFRESH_PIXABAY=1 → Wikimedia görseli olan yemekleri Pixabay'de yeniden ara
//
// Kurallar (Wikimedia kullanım politikası):
//  • Kimliği belli User-Agent, istekler sıralı ve aralıklı.
//  • Küçük resim standart genişlikte (500px) istenir, bir kez indirilir,
//    192×192 WebP'ye çevrilip repoda tutulur. Uygulama Wikimedia'ya HİÇ istek atmaz.
//  • Bulunamayan yemek 30 gün boyunca yeniden aranmaz.
//
// Elle düzeltme: images/overrides.json
//   { "mercimek çorbası": { "pixabay": 1234567 },        ← bu Pixabay görselini kullan
//     "soslu makarna": { "file": "File:Spaghetti.jpg" },   ← Pixabay'de yoksa bu Wikimedia dosyası
//     "meyve":         { "alias": "elma" },                ← başka yemeğin görseli
//     "coleslaw":      { "none": true } }                  ← görsel gösterme
import { mkdir, readFile, writeFile, readdir, unlink, appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";
import { dishKey, slugify, searchVariants, mainDish, loadImageIndex, attachImages, needsCredit, pixabayTagMatch, entryFor, IMG_DIR_REL } from "../src/images.mjs";
import { validateDays } from "../src/validate.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const DATA_DIR = path.join(DOCS, "data");
const IMG_DIR = path.join(DOCS, IMG_DIR_REL);
const OVERRIDES = path.join(ROOT, "images", "overrides.json");
const PHOTO_DIR = path.join(ROOT, "images", "fotograflar"); // kendi fotoğraflarımız: "Mercimek Çorbası.jpg"

// Yalnızca ASCII: Pixabay, User-Agent'ta Türkçe karakter olunca 403 döndürüyor
const UA = "uniyemekscrapper-images/1.0 (https://github.com/BeratOrkun/uniyemekscrapper; menu gorselleri, tek seferlik indirme)";
const MAX_NEW = Math.max(0, Number(process.env.MAX_NEW || 40));
const RETRY_MISSING = process.env.RETRY_MISSING === "1";
const REFRESH_PIXABAY = process.env.REFRESH_PIXABAY === "1";
const MISSING_TTL_DAYS = 30;
const API_GAP_MS = 350;
const THUMB_W = 500; // Wikimedia'nın standart küçük resim genişliklerinden biri
const OUT_PX = 192;

const PIXABAY_GAP_MS = 750; // dakikada en fazla ~80 istek (sınır 100)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pixabayKey() {
  if (process.env.PIXABAY_KEY) return process.env.PIXABAY_KEY.trim();
  try {
    const env = await readFile(path.join(ROOT, ".env"), "utf8");
    const m = env.match(/^\s*PIXABAY_KEY\s*=\s*"?([^"\s]+)"?\s*$/m);
    return m ? m[1] : null;
  } catch { return null; }
}
const PIXABAY_KEY = await pixabayKey();
const log = [];

/* ------------------------------ HTTP ------------------------------ */

const lastCall = {};
async function getJson(url, gap = API_GAP_MS) {
  const host = new URL(url).host;
  const wait = (lastCall[host] || 0) + gap - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall[host] = Date.now();
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429) { await sleep(20000 * i); throw new Error("HTTP 429"); }
      if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === 3) throw e;
      await sleep(2000 * i);
    }
  }
}

async function getBuffer(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (i === 3) throw e;
      await sleep(2500 * i);
    }
  }
}

const WD = "https://www.wikidata.org/w/api.php";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const qs = (o) => new URLSearchParams({ format: "json", formatversion: "2", ...o }).toString();

/* ------------------------------ Lisans ------------------------------ */

const strip = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

function licenseOk(short) {
  const s = String(short || "").toLowerCase();
  if (!s || /\bnc\b|\bnd\b|non-?commercial|no ?deriv|fair use/.test(s)) return false;
  return /^cc0|public domain|^pd\b|^pd-|cc[- ]by(-sa)?[- ]\d|cc[- ]by(-sa)?$/.test(s);
}

async function fileInfo(fileTitle) {
  const title = fileTitle.startsWith("File:") ? fileTitle : `File:${fileTitle}`;
  const j = await getJson(`${COMMONS}?${qs({
    action: "query", titles: title, prop: "imageinfo",
    iiprop: "url|extmetadata|mime|size", iiurlwidth: String(THUMB_W)
  })}`);
  const page = j?.query?.pages?.[0];
  const ii = page?.imageinfo?.[0];
  if (!ii || !/^image\/(jpeg|png|webp)$/.test(ii.mime)) return null;
  if (ii.width < 200 || ii.height < 200) return null;
  const m = ii.extmetadata || {};
  const license = strip(m.LicenseShortName?.value);
  if (!licenseOk(license)) return null;
  return {
    commons: page.title,
    thumb: ii.thumburl || ii.url,
    page: ii.descriptionurl,
    author: strip(m.Artist?.value).slice(0, 120) || "Bilinmiyor",
    license,
    licenseUrl: m.LicenseUrl?.value || null
  };
}

/* ------------------------------ Arama ------------------------------ */

const FOOD_DESC = /yemek|çorba|tatlı|içecek|mutfa|pilav|kebap|köfte|börek|hamur|ekmek|salata|meze|sos|peynir|kahvaltı|reçel|helva|turşu|dish|food|soup|dessert|pastry|bread|salad|beverage|drink|sauce|cheese|cuisine|kebab|meatball|pilaf|rice|pasta|noodle|stew|cake|pudding|cookie|biscuit|condiment|pickle|jam|honey|yogurt|yoghurt|dairy|snack|confection|sweet|porridge|casserole|dumpling|omelet|egg dish|tea|coffee|juice|compote|spread|paste|fried|grilled|roast|sandwich|fast food|street food|appetizer|side dish|breakfast/i;
const NOT_FOOD_DESC = /\b(band|group|singer|album|song|film|novel|person|politician|village|town|city|district|church|species of|genus|family of|plant species|bird|company|brand|fountain|football|painting|ship)\b/i;

// Wikidata: etiketi/takma adı (tr) varyantla BİREBİR aynı olan ve resmi (P18) olan madde
async function wikidataImage(q) {
  const s = await getJson(`${WD}?${qs({ action: "wbsearchentities", search: q, language: "tr", uselang: "tr", type: "item", limit: "7" })}`);
  const ids = (s?.search || []).map((x) => x.id).slice(0, 7);
  if (!ids.length) return null;
  const e = await getJson(`${WD}?${qs({ action: "wbgetentities", ids: ids.join("|"), props: "labels|aliases|claims|descriptions", languages: "tr|en" })}`);
  for (const id of ids) {
    const ent = e?.entities?.[id];
    if (!ent) continue;
    const names = [ent.labels?.tr?.value, ...(ent.aliases?.tr || []).map((a) => a.value)].filter(Boolean).map(dishKey);
    if (!names.includes(q)) continue;
    // Yalnızca yiyecek/içecek maddeleri ("Red Velvet" → K-pop grubu, "kavurma" → kahve makinesi elenir)
    const desc = `${ent.descriptions?.tr?.value || ""} | ${ent.descriptions?.en?.value || ""}`;
    if (!FOOD_DESC.test(desc) || NOT_FOOD_DESC.test(desc)) continue;
    const p18 = ent.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (p18) return { file: `File:${p18}`, via: `wikidata:${id}` };
  }
  return null;
}

// Genel (kısaltılmış) eşlemede yanıltıcı sonuç veren baş kelimeler: tüm çorbalara aynı
// çorba, Bolu kebabına şiş kebap, "kavurma"ya kahve kavurucu, "patates"e çiğ patates…
// Bunlar için görsel ya tam adla bulunur ya da elle (images/overrides.json) verilir.
const GENERIC_BLOCK = new Set(["köfte", "çorba", "kebap", "tatlı", "kavurma", "sebze", "tava", "mercimek", "patates",
  "pirzola", "kızartma", "baget", "güveç", "spagetti", "salata", "kabak", "sup", "yemek", "et", "tavuk",
  "hindi", "balık", "garnitür", "sos", "kereviz", "karnabahar", "pırasa", "ıspanak", "bezelye", "nohut",
  "fasulye", "fasülye", "pancar", "biber", "patlıcan", "brokoli", "havuç", "lahana", "mantar", "sote", "tire köfte"]);

// Commons dosya araması yalnızca yemek olduğu belli çok kelimeli adlarda yapılır
// ("Magnolia", "Red Velvet", "Kol" gibi tek/yabancı adlar çiçek, müzik grubu… getiriyordu)
const FOOD_HEADS = /(çorba|pilav|kebab|kebap|köfte|börek|salata|tatlı|helva|dolma|sarma|yemeği|kavurma|güveç|musakka|makarna|mantı|pide|turşu|piyaz|muhallebi|sütlaç|keşkül|baklava|kadayıf|revani|tava|sote|türlü|erişte|kek)/;

// Commons: dosya adında yemek adının TÜM kelimeleri geçen ilk uygun fotoğraf
async function commonsSearch(q) {
  const tokens = q.split(" ").filter((w) => w.length >= 3);
  if (tokens.length < 2 || !FOOD_HEADS.test(q)) return [];
  const j = await getJson(`${COMMONS}?${qs({ action: "query", list: "search", srnamespace: "6", srlimit: "12", srsearch: `${q} filetype:bitmap` })}`);
  return (j?.query?.search || [])
    .map((r) => r.title)
    .filter((t) => {
      const norm = dishKey(t.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/[_-]/g, " "));
      return tokens.every((w) => norm.includes(w));
    })
    .map((t) => ({ file: t, via: "commons-arama" }));
}

/* ------------------------------ Pixabay ------------------------------ */

const PIXABAY = "https://pixabay.com/api/";

function pixabayHit(h) {
  return {
    source: "pixabay",
    thumb: h.webformatURL,
    page: h.pageURL,
    author: String(h.user || "").slice(0, 80) || "Pixabay",
    license: "Pixabay İçerik Lisansı",
    licenseUrl: "https://pixabay.com/service/license-summary/",
    pixabayId: h.id
  };
}

// Etiketleri yemek adıyla sıkı eşleşen en popüler yemek fotoğrafı (bkz. pixabayTagMatch)
async function pixabaySearch(q, name = q) {
  if (!PIXABAY_KEY) return null;
  if (q.length < 3) return null;
  const params = new URLSearchParams({
    key: PIXABAY_KEY, q, lang: "tr", image_type: "photo", category: "food",
    safesearch: "true", per_page: "30", min_width: "500", min_height: "400"
  });
  const j = await getJson(`${PIXABAY}?${params}`, PIXABAY_GAP_MS);
  for (const h of j?.hits || []) {
    if (pixabayTagMatch(q, h.tags, name)) return { ...pixabayHit(h), via: "pixabay-arama", tags: h.tags };
  }
  return null;
}

async function pixabayById(id) {
  if (!PIXABAY_KEY) throw new Error("PIXABAY_KEY yok");
  const j = await getJson(`${PIXABAY}?${new URLSearchParams({ key: PIXABAY_KEY, id: String(id) })}`, PIXABAY_GAP_MS);
  const h = j?.hits?.[0];
  if (!h) throw new Error(`Pixabay ${id} bulunamadı`);
  return { ...pixabayHit(h), via: "elle" };
}

async function resolvePixabay(name) {
  if (ovr[dishKey(name)]?.pixabay === false) return null; // elle: Pixabay sonucu uygun değil
  const variants = searchVariants(mainDish(name));
  // Hata yukarı iletilir: Pixabay'e ulaşılamadıysa yemek "bulunamadı" sayılmaz, sonra yeniden denenir
  const full = await pixabaySearch(variants[0].q, name);
  if (full) return { ...full, kind: "tam", matched: variants[0].q };
  for (const v of variants.slice(1)) {
    if (GENERIC_BLOCK.has(v.q)) continue;
    if (index.items[v.q]?.file && index.items[v.q].source === "pixabay") return { reuse: v.q };
    const g = await pixabaySearch(v.q, name);
    if (g) return { ...g, kind: "genel", matched: v.q };
  }
  return null;
}

async function resolve(name) {
  const main = dishKey(mainDish(name));
  if (main !== dishKey(name) && index.items[main]?.file) return { reuse: main };
  // 1) Pixabay
  const px = await resolvePixabay(name);
  if (px) return px;
  // 2) Elle seçilmiş Wikimedia dosyası
  const o = ovr[dishKey(name)];
  if (o?.file) {
    const info = await fileInfo(o.file).catch(() => null);
    if (info) return { ...info, source: "wikimedia", via: "elle", kind: o.kind || "tam" };
  }
  // 3) Wikimedia otomatik
  const variants = searchVariants(mainDish(name));
  // 1) Tam ad: Wikidata → Commons araması
  const full = variants[0];
  const wd = await wikidataImage(full.q).catch(() => null);
  const cands = [];
  if (wd) cands.push({ ...wd, kind: "tam" });
  for (const c of await commonsSearch(full.q).catch(() => [])) cands.push({ ...c, kind: "tam" });
  // 2) Genel (baştan kelime düşürülmüş): önce repoda onaylı görseli olan yemek
  //    ("şehriyeli pirinç pilavı" → "pirinç pilavı"), sonra Wikidata maddesi
  for (const v of variants.slice(1)) {
    if (GENERIC_BLOCK.has(v.q)) continue;
    if (index.items[v.q]?.file) return { reuse: v.q };
    const g = await wikidataImage(v.q).catch(() => null);
    if (g) { cands.push({ ...g, kind: "genel", q: v.q }); break; }
  }
  for (const c of cands.slice(0, 6)) {
    const info = await fileInfo(c.file).catch(() => null);
    if (info) return { ...info, source: "wikimedia", via: c.via, kind: c.kind, matched: c.q || full.q };
  }
  return null;
}

/* ------------------------------ Dosya ------------------------------ */

async function saveImage(info, slug) {
  const buf = await getBuffer(info.thumb);
  const out = await sharp(buf).rotate().resize(OUT_PX, OUT_PX, { fit: "cover", position: "attention" })
    .webp({ quality: 70, effort: 5 }).toBuffer();
  await writeFile(path.join(IMG_DIR, `${slug}.webp`), out);
  return out.length;
}

function uniqueSlug(key, index) {
  const base = slugify(key) || "yemek";
  const taken = new Set(Object.entries(index.items).filter(([k]) => k !== key).map(([, v]) => v.file));
  let slug = base, n = 2;
  while (taken.has(`${slug}.webp`)) slug = `${base}-${n++}`;
  return slug;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function creditsHtml(index) {
  const rows = Object.entries(index.items)
    .filter(([, v]) => v.file && needsCredit(v))
    .sort(([a], [b]) => a.localeCompare(b, "tr"))
    .map(([k, v]) => `<tr><td><img src="${IMG_DIR_REL}/${esc(v.file)}" alt="" width="48" height="48" loading="lazy"></td>`
      + `<td>${esc(v.name || k)}${v.kind === "genel" ? ' <small>(genel görsel)</small>' : ""}</td>`
      + `<td><a href="${esc(v.page)}" rel="noopener">${esc(v.commons.replace(/^File:/, ""))}</a></td>`
      + `<td>${esc(v.author)}</td><td>${v.licenseUrl ? `<a href="${esc(v.licenseUrl)}" rel="noopener">${esc(v.license)}</a>` : esc(v.license)}</td></tr>`)
    .join("\n");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yemek görselleri — kaynaklar ve lisanslar</title><meta name="robots" content="noindex">
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px auto;max-width:960px;padding:0 16px;color:#222}
table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #eee;padding:6px 8px;vertical-align:middle;font-size:13px}
img{border-radius:8px;object-fit:cover;display:block}small{color:#888}</style></head><body>
<h1>Yemek görselleri</h1>
<p>Menülerdeki görseller <strong>temsilidir</strong>; yemekhanede sunulan tabağın fotoğrafı değildir.
Görsellerin çoğu atıf gerektirmeyen lisanslıdır (Pixabay İçerik Lisansı, CC0). Atıf gerektiren
görseller <a href="https://commons.wikimedia.org/">Wikimedia Commons</a>'tan serbest lisanslarla alınmış,
192×192 boyutuna kırpılıp küçültülmüştür; yazar ve lisans bilgileri aşağıdadır.</p>
<table><tbody>
${rows}
</tbody></table>
<p><small>Son güncelleme: ${esc(index.updated || "")}</small></p>
</body></html>
`;
}

/* ------------------------------ Çalıştır ------------------------------ */

await mkdir(IMG_DIR, { recursive: true });
const index = await loadImageIndex(DOCS);
index.missing ||= {};
let overrides = {};
try { overrides = JSON.parse(await readFile(OVERRIDES, "utf8")); } catch { /* yok */ }
const ovr = Object.fromEntries(Object.entries(overrides).filter(([k]) => !k.startsWith("_")).map(([k, v]) => [dishKey(k), v]));

// Menülerdeki tüm yemek adları
const dataFiles = (await readdir(DATA_DIR)).filter((f) => f.endsWith(".json"));
const names = new Map(); // anahtar → ilk görülen ad
for (const f of dataFiles) {
  const j = JSON.parse(await readFile(path.join(DATA_DIR, f), "utf8"));
  for (const day of Object.values(j.days || {}))
    for (const meal of Object.values(day.meals || {}))
      for (const it of meal.items || []) {
        const k = dishKey(it.name);
        if (k && !names.has(k)) names.set(k, it.name.trim());
      }
}

const now = new Date();
const stats = { yeni: 0, bulunamadi: 0, elle: 0, atlandi: 0, hata: 0 };
let budget = MAX_NEW;

async function store(key, name, info) {
  const slug = uniqueSlug(key, index);
  const bytes = await saveImage(info, slug);
  const { thumb, tags, ...meta } = info;
  index.items[key] = { name, file: `${slug}.webp`, kind: "tam", ...meta, bytes, at: now.toISOString().slice(0, 10) };
  delete index.missing[key];
}

// 0) Kendi fotoğraflarımız (images/fotograflar): her şeyden önce gelir
const photoKeys = new Set();
const PHOTO_EXT = /\.(jpe?g|png|webp|avif)$/i;
for (const f of existsSync(PHOTO_DIR) ? (await readdir(PHOTO_DIR)).filter((f) => PHOTO_EXT.test(f)) : []) {
  const key = dishKey(f.replace(PHOTO_EXT, ""));
  if (!key) continue;
  photoKeys.add(key);
  try {
    const buf = await readFile(path.join(PHOTO_DIR, f));
    const hash = createHash("sha1").update(buf).digest("hex").slice(0, 12);
    const cur = index.items[key];
    if (cur?.source === "kendi" && cur.hash === hash && existsSync(path.join(IMG_DIR, cur.file))) continue;
    const out = await sharp(buf).rotate().resize(OUT_PX, OUT_PX, { fit: "cover", position: "attention" })
      .webp({ quality: 75, effort: 5 }).toBuffer();
    const slug = uniqueSlug(`${key} foto`, index); // önceki görselin dosyasının üzerine yazılmaz
    await writeFile(path.join(IMG_DIR, `${slug}.webp`), out);
    if (cur?.source === "kendi" && cur.file !== `${slug}.webp`) await unlink(path.join(IMG_DIR, cur.file)).catch(() => {});
    // Önceki (Pixabay/Wikimedia) görsel yedek olarak saklanır; fotoğraf silinirse geri gelir
    const prev = cur?.source === "kendi" ? cur.prev : (cur?.file ? cur : undefined);
    index.items[key] = {
      name: names.get(key) || f.replace(PHOTO_EXT, ""), file: `${slug}.webp`, source: "kendi", kind: "tam", prev,
      license: "ÖğrenciYemek", via: "fotograflar", photo: f, hash, bytes: out.length, at: now.toISOString().slice(0, 10)
    };
    delete index.missing[key];
    stats.elle++;
    log.push(`📷 ${f} → ${key}`);
  } catch (e) {
    stats.hata++;
    log.push(`⚠️ fotoğraf işlenemedi (${f}): ${e.message}`);
  }
}
// Klasörden silinen fotoğrafın kaydı kalkar (yemek yeniden aranır)
for (const [k, v] of Object.entries(index.items)) {
  if (v.source === "kendi" && !v.alias && !photoKeys.has(k)) {
    if (v.prev?.file) index.items[k] = v.prev; else delete index.items[k];
    delete index.missing[k];
    stats.elle++;
  }
}

// 1) Elle düzeltmeler her çalıştırmada uygulanır
for (const [key, o] of Object.entries(ovr)) {
  if (photoKeys.has(key)) continue;
  const name = names.get(key) || index.items[key]?.name || key;
  try {
    if (o.none) {
      if (index.items[key]) { delete index.items[key]; stats.elle++; }
      index.missing[key] = { name, checked: "elle-kapali" };
    } else if (o.alias) {
      const target = index.items[dishKey(o.alias)];
      if (target?.file && (index.items[key]?.file !== target.file)) {
        index.items[key] = { ...target, name, alias: dishKey(o.alias) };
        delete index.missing[key];
        stats.elle++;
      }
    } else if (o.pixabay) {
      if (index.items[key]?.pixabayId !== Number(o.pixabay)) {
        await store(key, name, { ...(await pixabayById(o.pixabay)), kind: o.kind || "tam" });
        stats.elle++;
      }
    } else if (o.file) {
      // Önce Pixabay denenir; yoksa (ya da anahtar yoksa) elle seçilen Wikimedia dosyası
      const fileTitle = o.file.startsWith("File:") ? o.file : `File:${o.file}`;
      const cur = index.items[key];
      const tryPx = PIXABAY_KEY && (!cur || (REFRESH_PIXABAY && cur.source !== "pixabay"));
      const px = tryPx ? await resolvePixabay(name) : null;
      if (px?.reuse) {
        index.items[key] = { ...index.items[px.reuse], name, alias: px.reuse, kind: "genel" };
        stats.elle++;
      } else if (px) {
        await store(key, name, px);
        stats.elle++;
        log.push(`+ ${name} → Pixabay ${px.pixabayId} (${px.kind}, etiketler: ${px.tags})`);
      } else if (cur?.source !== "pixabay" && cur?.commons !== fileTitle) {
        const info = await fileInfo(fileTitle);
        if (!info) throw new Error(`${fileTitle}: dosya yok ya da lisansı uygun değil`);
        await store(key, name, { ...info, source: "wikimedia", via: "elle", kind: o.kind || "tam" });
        stats.elle++;
      }
    }
  } catch (e) {
    stats.hata++;
    log.push(`⚠️ elle düzeltme uygulanamadı (${key}): ${e.message}`);
  }
}

// 2) Yeni yemekler
for (const [key, name] of names) {
  if (photoKeys.has(key)) continue;
  const o = ovr[key];
  if (o && !(o.pixabay === false && !o.file)) continue; // pixabay:false → normal arama (Pixabay atlanır)
  if (o?.pixabay === false && index.items[key]?.source === "pixabay") delete index.items[key];
  const have = index.items[key];
  const refresh = REFRESH_PIXABAY && PIXABAY_KEY && have?.file && have.source !== "pixabay" && !have.alias && o?.pixabay !== false;
  if (have?.file && existsSync(path.join(IMG_DIR, have.file)) && !refresh) continue;
  const miss = index.missing[key];
  if (miss && !RETRY_MISSING) {
    const age = (now - new Date(miss.checked)) / 86400000;
    if (miss.checked === "elle-kapali" || age < MISSING_TTL_DAYS) { stats.atlandi++; continue; }
  }
  if (budget <= 0) { stats.atlandi++; continue; }
  budget--;
  try {
    if (refresh) {
      // Mevcut Wikimedia görseli yalnızca Pixabay'de karşılığı varsa değişir
      const px = await resolvePixabay(name);
      if (px && !px.reuse) {
        await store(key, name, px);
        stats.yeni++;
        log.push(`↻ ${name} → Pixabay ${px.pixabayId} (${px.kind}, etiketler: ${px.tags})`);
      } else if (px?.reuse) {
        index.items[key] = { ...index.items[px.reuse], name, alias: px.reuse, kind: "genel" };
        stats.yeni++;
        log.push(`↻ ${name} → ${px.reuse} görseli (genel)`);
      }
      continue;
    }
    const found = await resolve(name);
    if (found?.reuse) {
      index.items[key] = { ...index.items[found.reuse], name, alias: found.reuse, kind: "genel" };
      delete index.missing[key];
      stats.yeni++;
      log.push(`+ ${name} → ${found.reuse} görseli (genel)`);
      continue;
    }
    if (!found) {
      index.missing[key] = { name, checked: now.toISOString().slice(0, 10) };
      delete index.items[key];
      stats.bulunamadi++;
      log.push(`· bulunamadı: ${name}`);
      continue;
    }
    await store(key, name, found);
    stats.yeni++;
    log.push(found.source === "pixabay"
      ? `+ ${name} → Pixabay ${found.pixabayId} (${found.kind}${found.kind === "genel" ? `: ${found.matched}` : ""}, etiketler: ${found.tags})`
      : `+ ${name} → ${found.commons} (${found.kind}${found.kind === "genel" ? `: ${found.matched}` : ""}, ${found.license})`);
  } catch (e) {
    stats.hata++;
    log.push(`⚠️ ${name}: ${e.message}`);
  }
}

// Alias kayıtlarını hedefleriyle eşitle; menüden düşen yemeklerin kaydı kalır (yeniden çıkabilir)
for (const [k, v] of Object.entries(index.items)) {
  if (v.alias && index.items[v.alias]?.file) index.items[k] = { ...index.items[v.alias], name: v.name, alias: v.alias };
}

// Kayıtsız (artık kullanılmayan) dosyaları temizle
const used = new Set(Object.values(index.items).flatMap((v) => [v.file, v.prev?.file]).filter(Boolean));
for (const f of await readdir(IMG_DIR)) {
  if (f.endsWith(".webp") && !used.has(f)) await unlink(path.join(IMG_DIR, f)).catch(() => {});
}

const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, "tr")));
const changedIndex = stats.yeni || stats.elle || stats.bulunamadi;
if (changedIndex || !existsSync(path.join(IMG_DIR, "index.json"))) index.updated = now.toISOString();
index.items = sortObj(index.items);
index.missing = sortObj(index.missing);
await writeFile(path.join(IMG_DIR, "index.json"), JSON.stringify(index, null, 2) + "\n", "utf8");
await writeFile(path.join(DOCS, "gorseller.html"), creditsHtml(index), "utf8");

// 3) Menü JSON'larına "image" alanını işle (yalnızca değişenler yazılır)
let touched = 0;
for (const f of dataFiles) {
  const p = path.join(DATA_DIR, f);
  const j = JSON.parse(await readFile(p, "utf8"));
  if (!attachImages(j.days, index)) continue;
  const errors = validateDays(j.days);
  if (errors.length) { log.push(`⚠️ ${f} doğrulanamadı, yazılmadı: ${errors[0]}`); continue; }
  await writeFile(p, JSON.stringify(j, null, 2) + "\n", "utf8");
  touched++;
}

const total = names.size;
const withImg = [...names.keys()].filter((k) => index.items[k]?.file).length;
const withCat = [...names].filter(([k, n]) => !index.items[k]?.file && entryFor(index, n)).length;
const summaryLine = `Görseller: ${withImg}/${total} yemekte kendi görseli, ${withCat} yemekte kategori görseli, ${total - withImg - withCat} görselsiz · yeni ${stats.yeni}, elle ${stats.elle}, bulunamadı ${stats.bulunamadi}, ertelendi ${stats.atlandi}, hata ${stats.hata} · ${touched} menü dosyası güncellendi`;
console.log(log.join("\n"));
console.log(summaryLine);
if (process.env.GITHUB_STEP_SUMMARY) {
  const missingNow = [...names].filter(([k, n]) => !entryFor(index, n)).map(([, n]) => n);
  await appendFile(process.env.GITHUB_STEP_SUMMARY, [
    "### Yemek görselleri", "", summaryLine, "",
    ...(log.length ? ["<details><summary>Ayrıntı</summary>", "", ...log.map((l) => `- ${l}`), "", "</details>", ""] : []),
    ...(missingNow.length ? [`Görseli olmayan (${missingNow.length}): ${missingNow.slice(0, 80).join(", ")}`, ""] : [])
  ].join("\n")).catch(() => {});
}
