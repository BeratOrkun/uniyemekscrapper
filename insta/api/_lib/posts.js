// Otomatik Instagram postlarının tanımları. Yeni bir post türü eklemek için buraya bir kayıt ekleyin.
export const POSTS = {
  universiteler: {
    parts: ['ankara', 'gazi', 'hacettepe'],
    // Hafta sonu ve tatillerde yalnızca bir üniversite menü yayınlıyorsa post atılmaz.
    min: 2,
    theme: 'lacivert',
    title: 'Üniversite Yemekhaneleri',
    kicker: 'Günün Menüsü · Ankara',
    sourceShort: { ankara: 'AÜ SKS', gazi: 'Gazi SKS', hacettepe: 'HÜ Beslenme' },
    captionTitle: '🎓 Ankara üniversite yemekhaneleri',
    sectionEmoji: '🏛️',
    hashtags: ['#ankara', '#yemekhane', '#ankaraüniversitesi', '#gaziüniversitesi', '#hacettepeüniversitesi', '#gününmenüsü', '#üniversite'],
  },
  genclik: {
    parts: ['genclik'],
    min: 1,
    theme: 'krem',
    title: 'Gençlik Sofrası',
    kicker: 'Bugünkü Menü · 17.00–20.00',
    sourceShort: { genclik: 'Ankara Büyükşehir Belediyesi' },
    captionTitle: '🍲 Gençlik Sofrası akşam menüsü',
    captionIntro: '📍 100. Yıl (Kızılay), Sıhhiye, Anıttepe ve Gazi Gençlik Sofraları · hafta içi 17.00–20.00 · üniversite öğrencilerine ücretsiz (başvuru gerekli)',
    sectionEmoji: '📍',
    hashtags: ['#ankara', '#gençliksofrası', '#öğrenci', '#ankarabüyükşehir', '#akşamyemeği', '#gününmenüsü'],
  },
  kyk: {
    parts: ['kyk'],
    min: 1,
    theme: 'zeytin',
    title: 'KYK Yurt Menüsü',
    kicker: 'Ankara · Kahvaltı & Akşam',
    sourceShort: { kyk: 'kepce.org' },
    captionTitle: '🏠 KYK Ankara yurt menüsü',
    sectionEmoji: '🕒',
    note: 'ℹ️ KYK menüleri resmî bir kaynaktan değil, kepce.org topluluk verisinden alınır; yurdunuzdaki liste esastır.',
    hashtags: ['#kyk', '#kykyurt', '#ankara', '#yurtmenüsü', '#öğrenci', '#gününmenüsü'],
  },
};

// Bir gün önce akşam paylaşılan "yarın ne var?" postları: içerik aynı, başlık farklı.
POSTS.universiteler_yarin = {
  ...POSTS.universiteler,
  eve: true,
  kicker: 'Yarın ne var? · Ankara',
  captionTitle: '🌙 Yarın üniversite yemekhanelerinde ne var?',
};
POSTS.kyk_yarin = {
  ...POSTS.kyk,
  eve: true,
  kicker: 'Yarın ne var? · Ankara',
  captionTitle: '🌙 Yarın KYK Ankara yurtlarında ne var?',
};

const ALIASES = { uni: 'universiteler', universite: 'universiteler', 'gencliksofrasi': 'genclik', gs: 'genclik', yurt: 'kyk' };

/** "universiteler,kyk" -> ['universiteler', 'kyk'] (bilinmeyenler atılır, tekrarlar birleşir) */
export function parsePostList(raw = '') {
  const ids = String(raw)
    .toLowerCase()
    .split(/[,\s]+/)
    .map((s) => ALIASES[s] || s)
    .filter((s) => POSTS[s]);
  return [...new Set(ids)];
}
