// Günlük Instagram postlarını üretir (GitHub Actions: .github/workflows/insta.yml).
//   docs/insta/<tarih>.json      Make'in okuduğu dosya (GitHub Pages)
//   $IMAGE_OUT/<tarih>/*.jpg     görseller; "insta-gorsel" dalına yüklenir (main geçmişi şişmesin)
// Bugün ve yarın için çalışır: GitHub zamanlayıcısı saatlerce gecikebildiğinden post bir gün önceden hazır olur.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayIstanbul } from './api/_lib/dates.js';
import { POSTS } from './api/_lib/posts.js';
import { SOURCES } from './api/_lib/sources/index.js';
import { makeItem, noMenu } from './api/_lib/sources/common.js';
import { searchPixabay } from './api/_lib/photo-search.js';
import { categoryKey, entryFor, loadImageIndex, needsCredit } from '../src/images.mjs';
import { renderPost } from './api/_lib/render.js';
import { buildCaption } from './api/_lib/caption.js';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const JSON_DIR = path.join(DOCS, 'insta');
const IMAGE_OUT = process.env.IMAGE_OUT || path.join(DOCS, '..', '.insta-gorsel');
const IMAGE_BASE = process.env.IMAGE_BASE || 'https://raw.githubusercontent.com/BeratOrkun/uniyemekscrapper/insta-gorsel';
const KEEP_DAYS = 7;

const readJson = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// Üniversite menüleri önce bu deponun kendi verisinden (sitedekiyle aynı), yoksa doğrudan kaynaktan okunur.
const UNI = {
  ankara: { file: 'anku', label: 'Ankara Üniversitesi', short: 'AÜ', source: 'Ankara Üniversitesi SKS' },
  gazi: { file: 'gazi', label: 'Gazi Üniversitesi', short: 'GÜ', source: 'Gazi Üniversitesi SKS' },
  hacettepe: { file: 'hacettepe-1', label: 'Hacettepe Üniversitesi', short: 'HÜ', source: 'Hacettepe Üniversitesi Beslenme' },
};
const category = (c = '') => {
  if (/ÇORBA/.test(c)) return 'corba';
  if (/ETSİZ|VEJ|VEGAN/.test(c)) return 'vejetaryen';
  if (/^ANA/.test(c)) return 'ana';
  return undefined; // addan tahmin edilir
};
async function load(part, date) {
  const u = UNI[part];
  if (!u) return SOURCES[part].load(date);
  const data = await readJson(path.join(DOCS, 'data', `${u.file}.json`));
  const day = data?.days?.[date];
  if (day?.holiday) throw noMenu(`${u.label}: ${day.holiday.text}`);
  const meal = day?.invalid ? null : day?.meals?.ogle;
  if (!meal?.items?.length) return SOURCES[part].load(date);
  const items = meal.items
    .filter((i) => !/^(ekmek|su)$/i.test(i.name.replace(/\(.*\)/, '').trim()))
    .map((i, n, all) => makeItem(i.name, { category: category(i.category), calories: i.kcal, splitSlash: true, position: n, total: all.length }));
  return {
    source: { label: u.source, url: data.officialPage || data.sourceUrl },
    sections: [{ id: part, label: u.label, short: u.short, meta: meal.totalKcal ? `${meal.totalKcal} kcal` : '', items }],
  };
}

async function buildPost(id, date) {
  const post = POSTS[id];
  const res = await Promise.all(post.parts.map((part) => load(part, date).then((r) => ({ part, ...r }), (error) => ({ part, error }))));
  const ok = res.filter((r) => !r.error);
  const missing = res.filter((r) => r.error).map((r) => ({ source: r.part, reason: r.error.code || 'ERROR', message: r.error.message }));
  const sections = ok.flatMap((r) => r.sections);
  if (ok.length < post.min || !sections.length) {
    return { ok: false, reason: missing.every((m) => m.reason === 'NO_MENU') ? 'NO_MENU' : 'SOURCE_ERROR', missing };
  }
  for (const it of sections.flatMap((s) => s.items)) it.photo = await photoFor(it.name);
  const lowRes = sections.some((s) => s.items.some((i) => i.photo?.lowRes));
  const { jpeg, photos, cards } = await renderPost({
    title: post.title, kicker: post.kicker, theme: post.theme, date,
    handle: process.env.IG_HANDLE || '@ogrenciyemek.com_',
    footerText: 'Afiyet Olsun!',
    sourceLine: `Menü: ${ok.map((r) => post.sourceShort[r.part] || r.source.label).join(' · ')}`,
    sections,
  });
  const caption = buildCaption(post, { date, sections, sources: ok.map((r) => r.source) });
  const file = `${date}/${id}-${crypto.createHash('sha256').update(jpeg).digest('hex').slice(0, 10)}.jpg`;
  await fs.mkdir(path.join(IMAGE_OUT, date), { recursive: true });
  await fs.writeFile(path.join(IMAGE_OUT, file), jpeg);
  return { ok: true, imageUrl: `${IMAGE_BASE}/${file}`, caption, missing, cards, photos, lowRes };
}

// Yalnızca sitenin denetlenmiş yemek görselleri kullanılır (docs/img/yemek/index.json); serbest arama yapılmaz.
// Listede olmayan yemek fotoğrafsız, sade kartla çizilir. Atıf gerektiren görseller sitede olduğu gibi atlanır.
const index = await loadImageIndex(DOCS);
const PHOTO_DIR = path.join(IMAGE_OUT, 'foto'); // Pixabay fotoğrafları bir kez indirilir, burada kalır
await fs.mkdir(PHOTO_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const downloads = new Map(); // id -> Promise<dosya yolu | null>
let pixabayOff = false;
async function download(id) {
  const file = path.join(PHOTO_DIR, `${id}.jpg`);
  if (await fs.stat(file).catch(() => null)) return file;
  for (let attempt = 0; attempt < 3 && !pixabayOff; attempt++) {
    try {
      const hit = (await searchPixabay({ id: String(id) })).hits[0];
      if (!hit) return null;
      const res = await fetch(hit.render, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        await fs.writeFile(file, Buffer.from(await res.arrayBuffer()));
        await sleep(1500); // indirmeler sıralı ve aralıklı
        return file;
      }
      console.log('pixabay', id, 'HTTP', res.status);
      if (res.status !== 429) return null;
      if (attempt === 2) pixabayOff = true; // sınır sürüyor: bu çalıştırmada ısrar etme
      else await sleep(Math.min(60, Number(res.headers.get('retry-after')) || 20) * 1000);
    } catch (e) { console.log('pixabay', id, e.message); return null; }
  }
  return null;
}
async function photoFor(name) {
  let e = entryFor(index, name);
  if (e && needsCredit(e)) e = index.items[categoryKey(name)];
  if (!e?.file || needsCredit(e)) return null;
  if (e.file === 'kategori-tatli.webp') return null; // genel pasta fotoğrafı: revani, sütlaç vb. için yanıltıcı
  if (/omlet/i.test(name) && /haslanmis-yumurta/.test(e.file)) return null;
  const small = path.join(DOCS, 'img', 'yemek', e.file);
  if (!e.pixabayId) return { id: e.file, source: e.source, render: small };
  if (!downloads.has(e.pixabayId)) downloads.set(e.pixabayId, download(e.pixabayId));
  const file = await downloads.get(e.pixabayId);
  // İndirilemezse sitedeki 192 px kopya kullanılır; post sonraki çalıştırmada yenilenir (lowRes).
  return { id: `pixabay:${e.pixabayId}`, source: 'pixabay', render: file || small, lowRes: !file };
}

const today = todayIstanbul();
const dates = process.env.DATES ? process.env.DATES.split(',') : [today, addDays(today, 1)];
await fs.mkdir(JSON_DIR, { recursive: true });
for (const date of dates) {
  const file = path.join(JSON_DIR, `${date}.json`);
  const prev = await readJson(file);
  const posts = {};
  let changed = false;
  for (const id of Object.keys(POSTS)) {
    const old = prev?.posts?.[id];
    // Eksiksiz ve o günün sabahında tazelenmiş post yeniden üretilmez.
    const fresh = old?.ok && !old.missing.length && !old.lowRes && (date !== today || old.builtOn === today);
    if (fresh && !process.env.FORCE) { posts[id] = old; continue; }
    let r;
    try { r = await buildPost(id, date); } catch (e) { console.error(id, e); r = { ok: false, reason: 'ERROR', message: e.message }; }
    // Kaynak geçici olarak okunamazsa önceden hazırlanmış post korunur; "menü yok" ise korunmaz.
    if (!r.ok && r.reason !== 'NO_MENU' && old?.ok) { posts[id] = old; continue; }
    posts[id] = { ...r, builtOn: today };
    if (JSON.stringify(posts[id]) !== JSON.stringify(old)) changed = true;
    console.log(date, id, r.ok ? `ok (${r.photos}/${r.cards} fotoğraf${r.lowRes ? ', bazıları küçük' : ''})` : r.reason, JSON.stringify(r.missing || r.message));
  }
  if (changed) await fs.writeFile(file, JSON.stringify({ date, updated: new Date().toISOString(), posts }, null, 1));
}

const limit = addDays(today, -KEEP_DAYS);
for (const f of await fs.readdir(JSON_DIR)) if (/^\d{4}-/.test(f) && f.slice(0, 10) < limit) await fs.rm(path.join(JSON_DIR, f));
for (const d of await fs.readdir(IMAGE_OUT).catch(() => [])) if (/^\d{4}-/.test(d) && d < limit) await fs.rm(path.join(IMAGE_OUT, d), { recursive: true });
