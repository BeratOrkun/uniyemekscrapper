// Kaynak okuyucularının ortak parçaları.
import { classifyDish, cleanDishName, foldTr, titleCaseTr } from '../../../js/food-utils.js';

/**
 * Ham menü satırını afişte kullanılacak yemek nesnesine çevirir.
 *   name : karttaki kısa ad ("Izgara Köfte")
 *   full : açıklamadaki tam ad ("Izgara Köfte + Köz Domates, Biber, Soğan")
 *   note : kartta adın altına yazılabilecek ek ("+ Köz Domates, Biber, Soğan" ya da "ya da Tutmaç Çorba")
 */
export function makeItem(raw, { category, calories = null, alts = [], splitSlash = false, position = -1, total = 0 } = {}) {
  // Uzun tarif notları ("(80-100 gr hamburger ekmeği içerisinde…)") yemeğin adı değildir.
  let full = cleanDishName(titleCaseTr(String(raw).replace(/\s*\([^)]{20,}\)/g, ''))).name;
  if (splitSlash) full = full.replace(/\s+\/\s+/g, ' + ');
  const [name, ...extras] = full.split(' + ');
  const altNames = alts.map((a) => cleanDishName(titleCaseTr(a)).name.split(' + ')[0]).filter(Boolean);
  return {
    name: name.trim(),
    full,
    note: altNames.length ? `ya da ${altNames.join(', ')}` : extras.length ? `+ ${extras.join(' + ')}` : '',
    alts: altNames,
    category: category || classifyDish(name, { position, total }),
    calories: Number.isFinite(calories) && calories > 0 ? calories : null,
  };
}

/** "(525 kkal)", "420 kkal)", "154 kcal" gibi kalori ifadelerini ayırır. */
export function splitCalories(text = '') {
  const m = /\(?\s*(\d{2,4})\s*(?:kkal|kcal|kal)\b\s*\)?/i.exec(text);
  if (!m) return { text: text.trim(), calories: null };
  return { text: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).replace(/\s{2,}/g, ' ').trim(), calories: Number(m[1]) };
}

export function sumCalories(items) {
  const known = items.filter((i) => i.calories);
  return known.length === items.length && known.length ? known.reduce((n, i) => n + i.calories, 0) : null;
}

export function dedupeItems(items) {
  const seen = new Set();
  return items.filter((it) => {
    const k = foldTr(it.full);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Okuyucuların fırlattığı "bu gün için menü yok" durumu (hata değil). */
export function noMenu(message) {
  return Object.assign(new Error(message), { code: 'NO_MENU' });
}
