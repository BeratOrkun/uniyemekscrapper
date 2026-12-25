// Otomatik Instagram postlarının tanımları. Instagram post başına en fazla 5 hashtag kabul eder. Yeni bir post türü eklemek için buraya bir kayıt ekleyin.
export const POSTS = {
  universiteler: {
    parts: ['ankara', 'gazi', 'hacettepe'],
    // Hafta sonu ve tatillerde yalnızca bir üniversite menü yayınlıyorsa post atılmaz.
    min: 2,
    theme: 'lacivert',
    title: 'Üniversite Yemekhaneleri',
    kicker: 'Günün Menüsü · Ankara',
    sourceShort: { ankara: 'AÜ SKS', gazi: 'Gazi SKS', hacettepe: 'HÜ Beslenme' },
    // {n}: postta menüsü olan üniversite sayısı
    captionTitle: '🎓 {n} üniversitenin bugünkü yemek menüleri, sizce hangisi daha iyi?',
    sectionEmoji: '🏛️',
    hashtags: ['#ankaraüniversitesiyemek', '#gaziüniversitesiyemek', '#hacettepeüniversitesiyemek', '#yemekhane', '#ankara'],
  },
  genclik: {
    parts: ['genclik'],
    min: 1,
    theme: 'krem',
    title: 'Gençlik Sofrası',
    kicker: 'Bugünkü Menü · 17.00–20.00',
    sourceShort: { genclik: 'Ankara Büyükşehir Belediyesi' },
    captionTitle: '🍲 Gençlik Sofrası\'nda bu akşam bunlar var, siz gidiyor musunuz?',
    captionIntro: '📍 100. Yıl (Kızılay), Sıhhiye, Anıttepe ve Gazi Gençlik Sofraları · hafta içi 17.00–20.00 · üniversite öğrencilerine ücretsiz (başvuru gerekli)',
    sectionEmoji: '📍',
    hashtags: ['#gençliksofrası', '#ankara', '#ankarabüyükşehir', '#ücretsizyemek', '#öğrenci'],
  },
  kyk: {
    parts: ['kyk'],
    min: 1,
    theme: 'zeytin',
    title: 'KYK Yurt Menüsü',
    kicker: 'Ankara · Kahvaltı & Akşam',
    sourceShort: { kyk: 'kepce.org' },
    captionTitle: '🏠 KYK Ankara yurtlarının bugünkü menüsü, sizce 10 üzerinden kaç?',
    sectionEmoji: '🕒',
    note: 'ℹ️ KYK menüleri resmî bir kaynaktan değil, kepce.org topluluk verisinden alınır; yurdunuzdaki liste esastır.',
    hashtags: ['#kyk', '#kykyemek', '#kykankara', '#kykyurt', '#yurtyemekleri'],
  },
};

// Bir gün önce akşam paylaşılan "yarın ne var?" postları: içerik aynı, başlık farklı.
POSTS.universiteler_yarin = {
  ...POSTS.universiteler,
  eve: true,
  kicker: 'Yarın ne var? · Ankara',
  captionTitle: '🌙 {n} üniversitenin yarınki yemek menüleri, sizce yarın en iyisi hangisi?',
};
POSTS.kyk_yarin = {
  ...POSTS.kyk,
  eve: true,
  kicker: 'Yarın ne var? · Ankara',
  captionTitle: '🌙 KYK Ankara yurtlarında yarın bunlar var, menüyü beğendiniz mi?',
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
