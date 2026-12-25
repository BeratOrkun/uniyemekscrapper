// Instagram açıklaması (en fazla 2.200 karakter). Fotoğraf kaynakları ve lisansları burada belirtilir.
import { trDateParts } from './dates.js';

const CAT_EMOJI = { corba: '🥣', ana: '🍛', vejetaryen: '🥗', yardimci: '🍚', tatli: '🍮', kahvalti: '🍳', diger: '▫️' };
const IG_LIMIT = 2200;

function photoCredits(sections, { detailed = true } = {}) {
  const photos = sections.flatMap((s) => s.items).map((i) => i.photo).filter(Boolean);
  if (!photos.length) return '';
  const parts = [];
  if (photos.some((p) => p.source === 'pixabay')) parts.push('Pixabay');
  const wiki = photos.filter((p) => p.source === 'wikimedia');
  if (wiki.length) {
    const who = [...new Set(wiki.map((p) => `${p.author || 'Bilinmiyor'} (${p.license})`))];
    parts.push(detailed ? `Wikimedia Commons: ${who.join(', ')}` : 'Wikimedia Commons (CC lisanslı)');
  }
  return `📷 Görseller: ${parts.join(' · ')}`;
}

export function buildCaption(post, { date, sections, sources }) {
  const d = trDateParts(date);
  const head = [
    post.captionTitle.replace('{n}', sections.length), '',
    'Postu beğenirseniz seviniriz, afiyet olsun <3', '',
    post.hashtags.slice(0, 5).join(' '), '',
    `📅 ${d ? d.long : date}`, '',
  ];
  if (post.captionIntro) head.push(post.captionIntro, '');
  const body = [];
  for (const s of sections) {
    if (sections.length > 1) body.push(`${post.sectionEmoji} ${s.label}${s.meta ? ` · ${s.meta}` : ''}`);
    for (const it of s.items) {
      body.push(`${CAT_EMOJI[it.category] || '▫️'} ${it.full}${it.alts?.length ? ` (ya da ${it.alts.join(' / ')})` : ''}`);
    }
    body.push('');
  }
  const tail = [
    `📌 Kaynak: ${sources.map((s) => s.label).join(', ')}. Menülerde değişiklik olabilir; yemekhanedeki liste esastır.`,
  ];
  if (post.note) tail.push(post.note);

  // Kaynak, fotoğraf atfı ve etiketler her zaman korunur (kepce.org ve CC BY lisansları atıf ister);
  // metin uzunsa yemek listesi kısaltılır.
  const join = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const compose = (detailed, bodyLines) =>
    join([...head, ...bodyLines, ...tail, photoCredits(sections, { detailed })]);
  let text = compose(true, body);
  if (text.length > IG_LIMIT) text = compose(false, body);
  if (text.length > IG_LIMIT) {
    const fixed = compose(false, []).length + 40;
    const kept = [];
    let used = 0;
    for (const line of body) {
      if (used + line.length + 1 > IG_LIMIT - fixed) break;
      kept.push(line);
      used += line.length + 1;
    }
    text = compose(false, [...kept, '… (tam liste görselde)', '']);
  }
  return text;
}
