// Sunucu tarafı fotoğraf seçici (otomatik postlar için).
// Tarayıcıdaki PhotoFinder ile aynı sorgu ve puanlama mantığını kullanır, ancak insan kontrolü olmadığı
// için yalnızca GÜÇLÜ eşleşmeleri kabul eder: emin olunamayan yemekte fotoğraf yerine sade bir kart çizilir.
import { buildSearchQueries, foldTr, relevanceScore } from '../../js/food-utils.js';
import { hasPixabayKey, searchPixabay, searchWikimedia } from './photo-search.js';

export const AUTO_MIN_SCORE = 0.5;
const STRONG = 1.0; // bu puanı geçen bir aday bulununca aramayı erken bitir
const PIXABAY_BUDGET = 60; // tek çalıştırmada en fazla Pixabay isteği (sınır: dakikada 100)

const WIKI_MAX_QUERIES = 3; // Wikimedia yavaş ve sıralı çalıştığı için yemek başına en fazla 3 sorgu
const WIKI_GAP_MS = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const NONE_TTL_MS = 3 * 86_400_000; // "uygun fotoğraf yok" sonucu 3 gün hatırlanır
const MEMORY_MAX = 3000;

const photoMeta = (p) => ({
  id: p.id,
  source: p.source,
  render: p.render || p.full,
  pageUrl: p.pageUrl,
  author: p.author,
  license: p.license,
  licenseUrl: p.licenseUrl,
  score: Math.round(p.score * 100) / 100,
});

/**
 * memory: { items: { "<yemek anahtarı>": { photo?, none?, at } } } — kalıcı fotoğraf hafızası (storage.js).
 * Değişirse memoryDirty() true döner; çağıran kaydeder.
 */
export function createPhotoPicker({ deadline = Date.now() + 35_000, log = () => {}, memory = null } = {}) {
  const mem = memory && typeof memory === 'object' ? memory : { items: {} };
  mem.items ||= {};
  let dirty = false;
  const cache = new Map();
  const notes = new Set();
  let pixabayOff = !hasPixabayKey();
  let pixabayCalls = 0;
  let wikiOff = false;
  let wikiCalls = 0;
  // Wikimedia API kuralı: istekler paralel değil, sırayla atılmalı. Tüm Wikimedia istekleri bu kuyruktan geçer.
  let wikiQueue = Promise.resolve();

  async function wikiSearch(q) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (wikiOff || Date.now() > deadline) return [];
      try {
        wikiCalls++;
        return (await searchWikimedia({ q })).hits;
      } catch (e) {
        if (e.retryAfter != null && attempt === 0) {
          await sleep(Math.min(5000, e.retryAfter * 1000 || 2000));
          continue;
        }
        if (e.retryAfter != null) {
          wikiOff = true;
          notes.add('Wikimedia Commons istek sınırı nedeniyle bazı yemeklerde fotoğraf aranamadı.');
        }
        throw e;
      }
    }
    return [];
  }

  function search(source, q, lang) {
    const key = `${source}|${lang}|${q.toLocaleLowerCase('tr-TR')}`;
    if (!cache.has(key)) {
      let p;
      if (source === 'pixabay') p = searchPixabay({ q, lang }).then((r) => r.hits);
      else {
        p = wikiQueue.then(() => wikiSearch(q));
        wikiQueue = p.catch(() => {}).then(() => sleep(WIKI_GAP_MS));
      }
      p = p.catch((e) => {
        if (source === 'pixabay' && ['NO_KEY', 'BAD_KEY', 'RATE_LIMIT'].includes(e.code)) {
          pixabayOff = true;
          notes.add(e.message);
        }
        log(`[photo] ${source} "${q}": ${e.code || ''} ${e.message}`);
        return [];
      });
      cache.set(key, p);
    }
    return cache.get(key);
  }

  /** En iyi birkaç adayı (puana göre sıralı) döndürür; uygun aday yoksa boş dizi. */
  async function candidates(name) {
    const queries = buildSearchQueries(name);
    const steps = [...queries.map((q) => ['pixabay', q]), ...queries.slice(0, WIKI_MAX_QUERIES).map((q) => ['wikimedia', q])];
    const found = new Map();
    let best = 0;
    for (const [source, { q, lang }] of steps) {
      if (Date.now() > deadline) {
        notes.add('Zaman sınırı nedeniyle bazı yemeklerde fotoğraf araması yarıda kesildi.');
        break;
      }
      if (source === 'pixabay') {
        if (pixabayOff) continue;
        if (pixabayCalls >= PIXABAY_BUDGET) {
          pixabayOff = true;
          continue;
        }
        pixabayCalls++;
      }
      // Pixabay'de iyi bir aday bulunduysa Wikimedia'ya hiç gidilmez.
      if (source === 'wikimedia' && (best >= AUTO_MIN_SCORE || wikiOff)) break;
      const hits = await search(source, q, source === 'pixabay' ? lang : 'any');
      for (const h of hits) {
        const score = relevanceScore(name, h.text);
        if (score >= AUTO_MIN_SCORE && score > (found.get(h.id)?.score || 0)) found.set(h.id, { ...h, score });
        best = Math.max(best, score);
      }
      if (best >= STRONG) break;
    }
    return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 4);
  }

  /** Hafızadaki fotoğrafı kullanıma hazırlar. Pixabay adresleri 24 saatte geçersizleşir: id ile tazelenir. */
  async function fromMemory(photo) {
    if (photo.source !== 'pixabay') return { ...photo };
    if (pixabayOff || pixabayCalls >= PIXABAY_BUDGET) return null;
    pixabayCalls++;
    try {
      const hit = (await searchPixabay({ id: String(photo.id).split(':')[1] })).hits[0];
      return hit ? { ...hit, score: photo.score } : null;
    } catch (e) {
      if (['NO_KEY', 'BAD_KEY', 'RATE_LIMIT'].includes(e.code)) pixabayOff = true;
      log(`[photo] pixabay id ${photo.id}: ${e.message}`);
      return null;
    }
  }

  async function resolveDish(name) {
    const key = foldTr(name);
    const saved = mem.items[key];
    if (saved?.photo) {
      const fresh = await fromMemory(saved.photo);
      if (fresh) return { key, list: [fresh], remembered: true };
    } else if (saved?.none && Date.now() - Date.parse(saved.at) < NONE_TTL_MS) {
      return { key, list: [], remembered: true };
    }
    const withPixabay = !pixabayOff;
    const list = await candidates(name);
    // "Bulunamadı" yalnızca arama eksiksiz yapıldıysa hatırlanır (Pixabay açık, zaman/istek sınırı yok).
    return { key, list, remembered: false, complete: withPixabay && !pixabayOff && Date.now() <= deadline };
  }

  /**
   * items: [{ name, … }] -> her birine photo (ya da null) ekler. Aynı fotoğraf bir postta iki kez kullanılmaz.
   */
  async function assign(items, { concurrency = 4 } = {}) {
    const lists = new Array(items.length);
    const resolved = new Map(); // yemek anahtarı -> Promise (aynı yemek bir kez çözülür)
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (next < items.length) {
          const i = next++;
          const key = foldTr(items[i].name);
          if (!resolved.has(key)) resolved.set(key, resolveDish(items[i].name));
          lists[i] = await resolved.get(key);
        }
      })
    );
    // Farklı yemeklere aynı fotoğraf verilmez; aynı yemek iki bölümde geçiyorsa (ör. iki üniversitede
    // "Et Tantuni") aynı fotoğrafı paylaşırlar.
    const usedBy = new Map(); // foto id -> yemek anahtarı
    const byDish = new Map(); // yemek anahtarı -> seçilen aday
    items.forEach((it, i) => {
      const dish = foldTr(it.name);
      let pick = byDish.get(dish);
      const r = lists[i] || { list: [] };
      if (pick === undefined) {
        pick = r.list.find((c) => !usedBy.has(c.id) || usedBy.get(c.id) === dish) || null;
        byDish.set(dish, pick);
        if (pick) usedBy.set(pick.id, dish);
        if (!r.remembered && (pick || r.complete)) {
          mem.items[dish] = pick ? { photo: photoMeta(pick), at: new Date().toISOString() } : { none: true, at: new Date().toISOString() };
          dirty = true;
        }
      }
      it.photo = pick ? photoMeta(pick) : null;
    });
    trimMemory();
    return items;
  }

  function trimMemory() {
    const keys = Object.keys(mem.items);
    if (keys.length <= MEMORY_MAX) return;
    keys
      .sort((a, b) => String(mem.items[a].at).localeCompare(String(mem.items[b].at)))
      .slice(0, keys.length - MEMORY_MAX)
      .forEach((k) => delete mem.items[k]);
    dirty = true;
  }

  return { assign, notes, memory: mem, memoryDirty: () => dirty, stats: () => ({ pixabayCalls, wikiCalls }) };
}
