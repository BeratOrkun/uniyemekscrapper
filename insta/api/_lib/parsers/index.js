// Modüler menü ayrıştırma.
//
// Yeni bir üniversite eklemek için:
//   1) Genel stratejiler (tablo-sütun, tablo-satır, metin) çoğu sayfayı zaten çözer.
//   2) Çözmüyorsa bu klasöre `site-xxx.js` ekleyip SITE_ADAPTERS listesine kaydedin.
//      Adaptör `parse($, url)` ile [{date, label, calories, items:[{name, category}]}] döndürmelidir.
import * as cheerio from 'cheerio';
import * as tableColumns from './table-columns.js';
import * as tableRows from './table-rows.js';
import * as textBlocks from './text-blocks.js';
import { countItems, mergeDays } from './common.js';

const SITE_ADAPTERS = [
  {
    name: 'gazi',
    university: 'Gazi Üniversitesi',
    match: (host) => /(^|\.)gazi\.edu\.tr$/.test(host),
    // Gazi'nin SKS sayfası haftalık tabloyu "tarihler sütun başlığında" düzeniyle yayınlıyor.
    parse: ($) => tableColumns.parse($),
  },
];

const GENERIC = [tableColumns, tableRows, textBlocks];

function detectUniversity($, host) {
  const candidates = [
    $('meta[property="og:site_name"]').attr('content'),
    $('title').text(),
    $('header').text(),
    $('img[alt*="niversite"]').attr('alt'),
  ].filter(Boolean);
  for (const c of candidates) {
    const m = /([A-ZÇĞİÖŞÜ][\p{L}.'’]+(?:\s+[A-ZÇĞİÖŞÜ][\p{L}.'’]+){0,4}\s+[ÜU]niversitesi)/u.exec(c.replace(/\s+/g, ' '));
    if (m) return m[1].trim();
  }
  return host.replace(/^www\./, '');
}

function detectLogo($, baseUrl) {
  const src =
    $('link[rel="apple-touch-icon"]').attr('href') ||
    $('img[src*="logo" i]').first().attr('src') ||
    $('link[rel~="icon"]').attr('href');
  if (!src) return null;
  try {
    return new URL(src, baseUrl).toString();
  } catch {
    return null;
  }
}

export function parseMenuHtml(html, pageUrl) {
  const host = new URL(pageUrl).hostname;
  const $ = cheerio.load(html);
  const adapter = SITE_ADAPTERS.find((a) => a.match(host));

  let best = { parser: null, days: [] };
  const tryParser = (pname, fn) => {
    try {
      const days = mergeDays(fn(cheerio.load(html)));
      if (countItems(days) > countItems(best.days)) best = { parser: pname, days };
    } catch (e) {
      console.warn(`[scrape] ${pname} ayrıştırıcısı hata verdi:`, e.message);
    }
  };
  if (adapter) tryParser(`site:${adapter.name}`, ($$) => adapter.parse($$, pageUrl));
  if (!best.days.length) for (const g of GENERIC) tryParser(g.name, g.parse);

  const imageMenu =
    !best.days.length &&
    $('img')
      .toArray()
      .some((img) => /men[uü]|yemek/i.test(`${$(img).attr('alt') || ''} ${$(img).attr('src') || ''}`));

  return {
    university: adapter?.university || detectUniversity($, host),
    logo: detectLogo($, pageUrl),
    parser: best.parser,
    days: best.days,
    hint: best.days.length
      ? null
      : imageMenu
        ? 'Menü bu sayfada resim olarak yayınlanmış görünüyor. Yemekleri elle ekleyebilirsiniz.'
        : 'Sayfada tarih ve yemek listesi içeren bir bölüm bulunamadı. Yemekleri elle ekleyebilirsiniz.',
  };
}
