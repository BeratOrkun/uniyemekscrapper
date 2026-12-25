// Instagram açıklaması (en fazla 2.200 karakter). Kaynak yalnızca veri sahibi şart koşuyorsa (post.note) yazılır.
import { trDateParts } from './dates.js';

const IG_LIMIT = 2200;

export function buildCaption(post, { date, sections }) {
  const d = trDateParts(date);
  const head = [
    `${post.captionTitle.replace('{n}', sections.length)} Postu beğenirseniz seviniriz, afiyet olsun <3`, '',
    d ? d.long : date, '',
  ];
  if (post.captionIntro) head.push(post.captionIntro, '');
  const body = [];
  for (const s of sections) {
    if (sections.length > 1) body.push(`${s.label}${s.meta ? ` · ${s.meta}` : ''}`);
    for (const it of s.items) {
      body.push(`• ${it.full}${it.alts?.length ? ` (ya da ${it.alts.join(' / ')})` : ''}`);
    }
    body.push('');
  }
  const tail = [post.note || '', '', post.hashtags.slice(0, 5).join(' ')];

  // Not ve etiketler her zaman korunur;
  // metin uzunsa yemek listesi kısaltılır.
  const join = (lines) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const compose = (bodyLines) => join([...head, ...bodyLines, ...tail]);
  let text = compose(body);
  if (text.length > IG_LIMIT) {
    const fixed = compose([]).length + 40;
    const kept = [];
    let used = 0;
    for (const line of body) {
      if (used + line.length + 1 > IG_LIMIT - fixed) break;
      kept.push(line);
      used += line.length + 1;
    }
    text = compose([...kept, '… (tam liste görselde)', '']);
  }
  return text;
}
