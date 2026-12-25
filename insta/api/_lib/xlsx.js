// Bağımlılıksız, küçük bir XLSX okuyucu. Yalnızca ilk çalışma sayfasının hücre değerlerini çıkarır.
// (Ankara Üniversitesi aylık menüyü Excel dosyası olarak yayınlıyor.)
import zlib from 'node:zlib';
import * as cheerio from 'cheerio';

const MAX_UNZIPPED = 20_000_000; // "zip bombası"na karşı üst sınır

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Dosya bir XLSX/ZIP arşivi değil.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    entries.set(buf.toString('utf8', p + 46, p + 46 + nameLen), { method, csize, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const data = buf.subarray(start, start + e.csize);
      if (e.method === 0) return data;
      if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED });
      throw new Error(`Desteklenmeyen sıkıştırma yöntemi (${e.method}).`);
    },
  };
}

/** İlk sayfanın satırları: [{ r: 5, cells: { A: '46357', B: 'YAYLA ÇORBA (168 kkal)', … } }] */
export function readFirstSheet(buf) {
  const zip = unzip(buf);
  const shared = [];
  const ss = zip.read('xl/sharedStrings.xml');
  if (ss) {
    const $ = cheerio.load(ss.toString('utf8'), { xml: true });
    $('si').each((_, si) => {
      shared.push(
        $(si)
          .find('t')
          .map((__, t) => $(t).text())
          .get()
          .join('')
      );
    });
  }
  const sheet =
    zip.names.find((n) => n === 'xl/worksheets/sheet1.xml') || zip.names.find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!sheet) throw new Error('XLSX içinde çalışma sayfası bulunamadı.');
  const $ = cheerio.load(zip.read(sheet).toString('utf8'), { xml: true });
  const rows = [];
  $('sheetData > row').each((_, row) => {
    const cells = {};
    $(row)
      .children('c')
      .each((__, c) => {
        const col = String($(c).attr('r') || '').replace(/\d+/g, '');
        const type = $(c).attr('t');
        let v;
        if (type === 's') v = shared[Number($(c).children('v').text())] ?? '';
        else if (type === 'inlineStr') v = $(c).find('t').map((___, t) => $(t).text()).get().join('');
        else v = $(c).children('v').text();
        if (col && v !== '' && v != null) cells[col] = String(v);
      });
    rows.push({ r: Number($(row).attr('r')), cells });
  });
  return rows;
}

/** Excel seri tarih numarası (1900 sistemi) -> YYYY-MM-DD */
export function excelSerialToIso(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 20000 || n > 80000) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
}
