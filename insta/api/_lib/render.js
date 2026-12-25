// Instagram görselini sunucuda üretir: satori (yerleşim -> SVG) + sharp (SVG -> JPEG, 1080×1350, 4:5).
// Tasarım, uygulamadaki afişin (js/poster.js + css/style.css) 3 kat büyütülmüş hâlidir.
import fs from 'node:fs/promises';
import satori from 'satori';
import sharp from 'sharp';
import { safeFetch } from './http.js';
import { trDateParts } from './dates.js';
import { WIKI_UA } from './photo-search.js';

export const W = 1080;
export const H = 1350;

export const THEMES = {
  lacivert: { bg: '#0b2545', bg2: '#13315c', card: '#ffffff', ink: '#ffffff', sub: 'rgba(255,255,255,0.72)', accent: '#f2b33d', name: '#0b2545', ph1: '#1f4a80', ph2: '#13315c', line: 'rgba(255,255,255,0.18)', initial: 'rgba(255,255,255,0.55)' },
  krem: { bg: '#f7eedf', bg2: '#fbf6ee', card: '#ffffff', ink: '#2a1b12', sub: 'rgba(42,27,18,0.66)', accent: '#d4541f', name: '#2a1b12', ph1: '#f0d9bd', ph2: '#e7c6a0', line: 'rgba(42,27,18,0.14)', initial: 'rgba(0,0,0,0.25)' },
  zeytin: { bg: '#18231a', bg2: '#26382a', card: '#f4f7ea', ink: '#f4f7ea', sub: 'rgba(244,247,234,0.7)', accent: '#c9dc6b', name: '#18231a', ph1: '#3b5640', ph2: '#26382a', line: 'rgba(244,247,234,0.18)', initial: 'rgba(255,255,255,0.55)' },
  bordo: { bg: '#4a0d1c', bg2: '#6e1a2c', card: '#fff8f2', ink: '#fff8f2', sub: 'rgba(255,248,242,0.72)', accent: '#ffc76b', name: '#4a0d1c', ph1: '#8a2c40', ph2: '#6e1a2c', line: 'rgba(255,248,242,0.2)', initial: 'rgba(255,255,255,0.55)' },
  beyaz: { bg: '#ffffff', bg2: '#f3f5f9', card: '#ffffff', ink: '#0f172a', sub: 'rgba(15,23,42,0.6)', accent: '#e63946', name: '#0f172a', ph1: '#e8ebf2', ph2: '#dde2ec', line: 'rgba(15,23,42,0.1)', initial: 'rgba(0,0,0,0.25)' },
};

// satori aynı ada sahip iki font arasında harf yedeklemesi yapmaz: Türkçe harfler (ş, ğ, İ) latin-ext
// dosyasında olduğu için ayrı adla yüklenir ve fontFamily listesinde ikinci sıraya yazılır.
const DISPLAY = 'Outfit, OutfitExt';
const BODY = 'Inter, InterExt';
const FONT_FILES = [
  ['Outfit', 'outfit-latin-700-normal.woff', 700],
  ['OutfitExt', 'outfit-latin-ext-700-normal.woff', 700],
  ['Outfit', 'outfit-latin-800-normal.woff', 800],
  ['OutfitExt', 'outfit-latin-ext-800-normal.woff', 800],
  ['Inter', 'inter-latin-500-normal.woff', 500],
  ['InterExt', 'inter-latin-ext-500-normal.woff', 500],
  ['Inter', 'inter-latin-600-normal.woff', 600],
  ['InterExt', 'inter-latin-ext-600-normal.woff', 600],
  ['Inter', 'inter-latin-700-normal.woff', 700],
  ['InterExt', 'inter-latin-ext-700-normal.woff', 700],
];

let fontsPromise;
function loadFonts() {
  fontsPromise ??= Promise.all(
    FONT_FILES.map(async ([name, file, weight]) => ({
      name,
      weight,
      style: 'normal',
      data: await fs.readFile(new URL(`../_fonts/${file}`, import.meta.url)),
    }))
  );
  return fontsPromise;
}

// ---------------------------------------------------------------- küçük yardımcılar
const upperTr = (s = '') => s.toLocaleUpperCase('tr-TR');

function div(style, ...children) {
  const kids = children.flat(Infinity).filter((c) => c != null && c !== false && c !== '');
  // satori varsayılan olarak content-box kullanır: ölçülerin iç boşluğu da kapsaması için border-box.
  return { type: 'div', props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children: kids.length === 1 && typeof kids[0] === 'string' ? kids[0] : kids } };
}
function img(src, w, h, style = {}) {
  return { type: 'img', props: { src, width: w, height: h, style: { width: w, height: h, ...style } } };
}

/** Kaç satır tutar? (karakter genişliği tahmini ile açgözlü sözcük kaydırma) */
function lineCount(str, perLine) {
  let lines = 1;
  let cur = 0;
  for (const w of String(str).split(/\s+/).filter(Boolean)) {
    const len = w.length;
    if (cur && cur + 1 + len <= perLine) cur += 1 + len;
    else {
      if (cur) lines++;
      cur = len;
      if (len > perLine) {
        lines += Math.ceil(len / perLine) - 1;
        cur = len % perLine || perLine;
      }
    }
  }
  return lines;
}
/** Metni verilen genişlikte en fazla `lines` satıra sığdıran en büyük yazı boyutu. */
function fitSize(str, width, { max, min, lines = 1, ratio = 0.56 }) {
  for (let s = max; s > min; s -= 1) {
    if (lineCount(str, Math.max(1, Math.floor(width / (s * ratio)))) <= lines) return s;
  }
  return min;
}

function cutleryIcon(color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g fill="none" stroke="${color}" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 9v13a7 7 0 0 0 14 0V9"/><path d="M26 9v46"/><path d="M45 55V9c-5.5 3-9 10.5-9 19v8h9"/></g></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

// ---------------------------------------------------------------- görseller
const IMG_HOSTS = [/^cdn\.pixabay\.com$/, /^pixabay\.com$/, /^upload\.wikimedia\.org$/, /^thumb\.wikimedia\.org$/];

async function loadTile(url, w, h) {
  if (url.startsWith('/')) {
    const local = await sharp(url).rotate().resize(w, h, { fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 88 }).toBuffer();
    return `data:image/jpeg;base64,${local.toString('base64')}`;
  }
  const host = new URL(url).hostname;
  if (!IMG_HOSTS.some((re) => re.test(host))) throw new Error(`İzin verilmeyen görsel adresi: ${host}`);
  const headers = { Accept: 'image/avif,image/webp,image/jpeg,image/*;q=0.8' };
  if (/wikimedia\.org$/.test(host)) headers['User-Agent'] = WIKI_UA;
  const { resp, buf } = await safeFetch(url, { timeoutMs: 10_000, maxBytes: 8_000_000, headers });
  if (!resp.ok) throw new Error(`Görsel indirilemedi (HTTP ${resp.status}).`);
  if (!/^image\//.test(resp.headers.get('content-type') || 'image/')) throw new Error('Yanıt bir görsel değil.');
  const out = await sharp(buf, { limitInputPixels: 60_000_000 })
    .rotate()
    .resize(w, h, { fit: 'cover', position: sharp.strategy.attention })
    .jpeg({ quality: 86 })
    .toBuffer();
  return `data:image/jpeg;base64,${out.toString('base64')}`;
}

async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await fn(list[i], i);
      }
    })
  );
  return out;
}

// ---------------------------------------------------------------- yerleşim
const PAD_X = 48;
const PAD_TOP = 54;
const PAD_BOTTOM = 36;
const HEADER_H = 153; // 120 içerik + 30 alt boşluk + 3 çizgi
const FOOTER_H = 117;
const INNER_W = W - PAD_X * 2;
const BODY_PAD_TOP = 30;
const BODY_PAD_BOTTOM = 24;
const BODY_H = H - PAD_TOP - PAD_BOTTOM - HEADER_H - FOOTER_H - BODY_PAD_TOP - BODY_PAD_BOTTOM;

function gridFor(n) {
  if (n <= 1) return { cols: 1, rows: 1, size: 'l' };
  if (n === 2) return { cols: 2, rows: 1, size: 'l' };
  if (n <= 4) return { cols: 2, rows: 2, size: 'l' };
  if (n <= 6) return { cols: 3, rows: 2, size: 'm' };
  if (n <= 9) return { cols: 3, rows: 3, size: 's' };
  return { cols: 4, rows: Math.ceil(Math.min(n, 12) / 4), size: 'xs' };
}
const NAME_MAX = { l: 40, m: 34, s: 29, xs: 25 };

/**
 * Kart ölçülerini hesaplar. Döndürülen her kart: { item, w, h, photoH, nameSize, noteSize, showNote }.
 */
function planLayout(sections) {
  if (sections.length === 1) {
    const items = sections[0].items.slice(0, 12);
    const { cols, rows, size } = gridFor(items.length);
    const gap = 24;
    const w = Math.floor((INNER_W - (cols - 1) * gap) / cols);
    const h = Math.floor((BODY_H - (rows - 1) * gap) / rows);
    const hasNotes = items.some((i) => i.note);
    // Tüm kartlarda aynı yazı boyutu: en uzun adın sığdığı boyut.
    const uniform = Math.min(...items.map((i) => fitSize(i.name, w - 36, { max: NAME_MAX[size], min: Math.round(NAME_MAX[size] * 0.62), lines: 2, ratio: 0.52 })));
    const cards = items.map((item) => {
      const nameSize = uniform;
      const noteSize = Math.max(17, Math.round(NAME_MAX[size] * 0.55));
      const nameH = Math.round(NAME_MAX[size] * 1.14 * 2 + 30 + (hasNotes ? noteSize * 1.35 : 0));
      return { item, w, h, photoH: h - nameH, nameH, nameSize, noteSize, showNote: hasNotes };
    });
    return { mode: 'grid', gap, cards, extra: sections[0].items.slice(12) };
  }

  const S = sections.length;
  const sectionGap = S >= 3 ? 22 : 30;
  const headH = 50;
  const headGap = 14;
  const overflowH = 36;
  const perRow = Math.min(5, Math.max(3, ...sections.map((s) => s.items.length)));
  const gap = perRow >= 5 ? 16 : 18;
  const w = Math.floor((INNER_W - (perRow - 1) * gap) / perRow);
  const sectionH = Math.floor((BODY_H - (S - 1) * sectionGap) / S);
  const showNote = S <= 2;
  const nameMax = S >= 3 ? (perRow >= 5 ? 25 : 28) : perRow >= 5 ? 27 : 30;
  const rows = sections.map((sec) => {
    const shown = sec.items.slice(0, perRow);
    const extra = sec.items.slice(perRow);
    const h = sectionH - headH - headGap - (extra.length ? overflowH : 0);
    const hasNotes = showNote && shown.some((i) => i.note);
    const noteSize = 18;
    const nameH = Math.round(nameMax * 1.14 * 2 + 24 + (hasNotes ? noteSize * 1.35 : 0));
    const rowSize = Math.min(...shown.map((i) => fitSize(i.name, w - 28, { max: nameMax, min: 19, lines: 2, ratio: 0.52 })));
    const cards = shown.map((item) => ({
      item,
      w,
      h,
      photoH: h - nameH,
      nameH,
      nameSize: rowSize,
      noteSize,
      showNote: hasNotes,
    }));
    return { section: sec, cards, extra };
  });
  return { mode: 'rows', gap, sectionGap, headH, headGap, overflowH, rows };
}

function cardNode(c, t) {
  const { item, w, h, photoH, nameH, nameSize, noteSize, showNote } = c;
  const photo = c.src
    ? img(c.src, w, photoH, { objectFit: 'cover' })
    : div(
        { width: w, height: photoH, alignItems: 'center', justifyContent: 'center', backgroundImage: `linear-gradient(135deg, ${t.ph1}, ${t.ph2})` },
        c.emoji && img(c.emoji, Math.round(Math.min(photoH, w) * 0.62), Math.round(Math.min(photoH, w) * 0.62))
      );
  const note = showNote && item.note ? fitNote(item.note, w - 28, noteSize) : null;
  return div(
    { width: w, height: h, flexShrink: 0, flexDirection: 'column', backgroundColor: t.card, borderRadius: 30, overflow: 'hidden', boxShadow: '0 9px 30px rgba(0,0,0,0.18)' },
    photo,
    div(
      { height: nameH, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 14px' },
      {
        type: 'div',
        props: {
          style: {
            display: 'block',
            boxSizing: 'border-box',
            lineClamp: 2,
            textAlign: 'center',
            fontFamily: DISPLAY,
            fontWeight: 700,
            fontSize: nameSize,
            lineHeight: 1.14,
            color: t.name,
            letterSpacing: '-0.005em',
          },
          children: item.name,
        },
      },
      note &&
        div(
          { marginTop: 4, fontFamily: BODY, fontWeight: 500, fontSize: note.size, color: t.name, opacity: 0.62, lineHeight: 1.3, textAlign: 'center' },
          note.text
        )
    )
  );
}

function fitNote(text, width, size) {
  const s = fitSize(text, width, { max: size, min: 14, lines: 1, ratio: 0.55 });
  let out = text;
  if (lineCount(out, Math.floor(width / (s * 0.55))) > 1) {
    const max = Math.floor(width / (s * 0.55)) - 1;
    out = `${out.slice(0, max).trim()}…`;
  }
  return { text: out, size: s };
}

function headerNode(spec, t) {
  const d = trDateParts(spec.date);
  const dateW = 250;
  const titleW = INNER_W - 120 - 30 - dateW - 20;
  const titleSize = fitSize(spec.title, titleW, { max: 50, min: 36, lines: 1 });
  const titleLines = lineCount(spec.title, Math.floor(titleW / (titleSize * 0.56)));
  return div(
    { height: HEADER_H, minHeight: HEADER_H, maxHeight: HEADER_H, flexShrink: 0, overflow: 'hidden', alignItems: 'center', paddingBottom: 30, borderBottom: `3px solid ${t.line}` },
    div(
      { width: 120, height: 120, borderRadius: 60, backgroundColor: t.card, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 18px rgba(0,0,0,0.15)', flexShrink: 0 },
      img(cutleryIcon(t.name), 64, 64)
    ),
    div(
      { flexDirection: 'column', width: titleW, marginLeft: 30 },
      div({ fontFamily: DISPLAY, fontWeight: 800, fontSize: titleLines > 1 ? 38 : titleSize, lineHeight: 1.1, letterSpacing: '-0.01em', color: t.ink }, spec.title),
      div({ marginTop: 8, fontFamily: BODY, fontWeight: 600, fontSize: 24, lineHeight: 1.2, letterSpacing: '0.16em', color: t.accent }, upperTr(spec.kicker))
    ),
    d &&
      div(
        { flexDirection: 'column', alignItems: 'flex-end', width: dateW, marginLeft: 20 },
        div({ fontFamily: DISPLAY, fontWeight: 800, fontSize: 72, lineHeight: 0.9, letterSpacing: '-0.02em', color: t.accent }, String(d.day)),
        div({ marginTop: 4, fontFamily: BODY, fontWeight: 700, fontSize: 23, lineHeight: 1.1, letterSpacing: '0.08em', color: t.ink }, upperTr(`${d.month} ${d.year}`)),
        div({ fontFamily: BODY, fontWeight: 500, fontSize: 22, lineHeight: 1.1, color: t.sub }, d.weekday)
      )
  );
}

function footerNode(spec, t, credits) {
  const right = [spec.sourceLine, credits].filter(Boolean);
  const rightW = 560;
  return div(
    { height: FOOTER_H, minHeight: FOOTER_H, maxHeight: FOOTER_H, flexShrink: 0, overflow: 'hidden', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: 20, borderTop: `3px solid ${t.line}` },
    div(
      { flexDirection: 'column' },
      div({ fontFamily: DISPLAY, fontWeight: 800, fontSize: 60, lineHeight: 1, letterSpacing: '-0.02em', color: t.accent }, spec.footerText || 'Afiyet Olsun!'),
      spec.handle && div({ marginTop: 4, fontFamily: BODY, fontWeight: 600, fontSize: 22, lineHeight: 1.2, color: t.sub }, spec.handle)
    ),
    div(
      { flexDirection: 'column', alignItems: 'flex-end', width: rightW, paddingBottom: 6 },
      spec.site && div({ fontFamily: DISPLAY, fontWeight: 700, fontSize: 34, lineHeight: 1.2, letterSpacing: '-0.01em', color: t.ink }, spec.site),
      right.map((line) =>
        div(
          { fontFamily: BODY, fontWeight: 500, fontSize: fitSize(line, rightW, { max: 19, min: 14, lines: 1, ratio: 0.54 }), color: t.sub, lineHeight: 1.45, textAlign: 'right' },
          line
        )
      )
    )
  );
}

function bodyNode(plan, t) {
  if (plan.mode === 'grid') {
    return div(
      { flexDirection: 'column', height: BODY_H + BODY_PAD_TOP + BODY_PAD_BOTTOM, flexShrink: 0, overflow: 'hidden', paddingTop: BODY_PAD_TOP, paddingBottom: BODY_PAD_BOTTOM, justifyContent: 'center' },
      div({ flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center', gap: plan.gap, width: INNER_W }, plan.cards.map((c) => cardNode(c, t)))
    );
  }
  return div(
    { flexDirection: 'column', width: INNER_W, height: BODY_H + BODY_PAD_TOP + BODY_PAD_BOTTOM, flexShrink: 0, overflow: 'hidden', paddingTop: BODY_PAD_TOP, paddingBottom: BODY_PAD_BOTTOM, gap: plan.sectionGap },
    plan.rows.map(({ section, cards, extra }) =>
      div(
        { flexDirection: 'column', width: INNER_W, flexShrink: 0 },
        div(
          { height: plan.headH, flexShrink: 0, alignItems: 'center', marginBottom: plan.headGap },
          div(
            { fontFamily: DISPLAY, fontWeight: 800, fontSize: 27, color: t.name, backgroundColor: t.accent, borderRadius: 999, padding: '7px 22px', lineHeight: 1.15 },
            section.label
          ),
          section.meta && div({ marginLeft: 18, fontFamily: BODY, fontWeight: 600, fontSize: 22, color: t.sub }, section.meta)
        ),
        div({ width: INNER_W, gap: plan.gap, justifyContent: 'center', flexShrink: 0 }, cards.map((c) => cardNode(c, t))),
        extra.length > 0 &&
          div(
            { height: plan.overflowH, alignItems: 'flex-end', justifyContent: 'center', fontFamily: BODY, fontWeight: 600, fontSize: 21, color: t.sub },
            `+ ${extra.map((i) => i.name).join(' · ')}`
          )
      )
    )
  );
}

/**
 * spec: { title, kicker, date, theme, handle, footerText, sourceLine, sections: [{ label, meta, items:[{ name, note, photo }] }] }
 * Görseli indirilemeyen yemeklerin `photo` alanı null yapılır (açıklamada yanlış kaynak gösterilmesin diye).
 */
export async function renderPost(spec) {
  const t = THEMES[spec.theme] || THEMES.lacivert;
  const plan = planLayout(spec.sections);
  const cards = plan.mode === 'grid' ? plan.cards : plan.rows.flatMap((r) => r.cards);

  await mapLimit(cards, 6, async (c) => {
    const p = c.item.photo;
    if (!p?.render) return;
    try {
      c.src = await loadTile(p.render, c.w, c.photoH);
    } catch (e) {
      console.warn(`[render] ${c.item.name}: ${e.message}`);
      c.item.photo = null;
    }
  });
  for (const c of cards) {
    if (!c.src && c.item.emoji) c.emoji = `data:image/png;base64,${(await sharp(c.item.emoji).resize(400, 400).png().toBuffer()).toString('base64')}`;
  }
  // Kartta gösterilmeyen (taşan) yemeklerin fotoğrafı kullanılmadı: kaynakçada da yer almasın.
  const shownItems = new Set(cards.map((c) => c.item));
  for (const s of spec.sections) for (const it of s.items) if (!shownItems.has(it)) it.photo = null;

  const used = cards.filter((c) => c.src).map((c) => c.item.photo.source);
  const credits = [used.includes('pixabay') && 'Pixabay', used.includes('wikimedia') && 'Wikimedia Commons'].filter(Boolean);
  const creditLine = credits.length ? `Görseller: ${credits.join(' · ')}${used.includes('wikimedia') ? ' (ayrıntılar açıklamada)' : ''}` : '';

  const tree = div(
    {
      width: W,
      height: H,
      position: 'relative',
      flexDirection: 'column',
      paddingTop: PAD_TOP,
      paddingRight: PAD_X,
      paddingBottom: PAD_BOTTOM,
      paddingLeft: PAD_X,
      backgroundColor: t.bg,
      backgroundImage: `linear-gradient(160deg, ${t.bg2} 0%, ${t.bg} 60%)`,
      color: t.ink,
      overflow: 'hidden',
    },
    div({ position: 'absolute', width: 660, height: 660, borderRadius: 330, right: -270, top: -330, backgroundColor: t.accent, opacity: 0.14 }),
    headerNode(spec, t),
    bodyNode(plan, t),
    footerNode(spec, t, spec.hideCredits ? '' : creditLine)
  );

  const svg = await satori(tree, { width: W, height: H, fonts: await loadFonts() });
  const jpeg = await sharp(Buffer.from(svg)).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
  return { jpeg, photos: cards.filter((c) => c.src).length, cards: cards.length };
}
