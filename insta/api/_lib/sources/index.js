// Otomatik post kaynakları. Her okuyucu load(date) ile { source, sections } döndürür;
// o gün menü yoksa code = 'NO_MENU' olan bir hata fırlatır.
import * as ankara from './ankara.js';
import * as gazi from './gazi.js';
import * as hacettepe from './hacettepe.js';
import * as genclik from './genclik.js';
import * as kyk from './kyk.js';

export const SOURCES = { ankara, gazi, hacettepe, genclik, kyk };
