import { test } from "node:test";
import assert from "node:assert/strict";
import { dishKey, slugify, searchVariants, attachImages, imageFor } from "../src/images.mjs";
import { validateDays } from "../src/validate.mjs";

test("dishKey: ekler, gramaj ve noktalama atılır", () => {
  assert.equal(dishKey("Ekmek (50 gr)"), "ekmek");
  assert.equal(dishKey("  Tavuk   Sote* "), "tavuk sote");
  assert.equal(dishKey("İÇLİ KÖFTE"), "içli köfte");
  assert.equal(dishKey("500 ml Su"), "su");
  assert.equal(dishKey("Siyah / Yeşil Zeytin"), "siyah yeşil zeytin");
});

test("slugify: Türkçe karakterler ASCII'ye", () => {
  assert.equal(slugify("Kremalı Mantar Çorbası"), "kremali-mantar-corbasi");
  assert.equal(slugify("Ekmek (50 gr)"), "ekmek");
});

test("searchVariants: tam ad önce, sonra baş isme doğru kısalır", () => {
  const v = searchVariants("Kremalı Mantar Çorbası").map((x) => x.q);
  assert.deepEqual(v, ["kremalı mantar çorbası", "mantar çorbası", "çorba"]);
  assert.equal(searchVariants("Kremalı Mantar Çorbası")[0].kind, "tam");
  // anlamsız tek kelimeye inilmez
  assert.ok(!searchVariants("Etsiz Kabak Yemeği").map((x) => x.q).includes("yemek"));
  assert.deepEqual(searchVariants("Pirinç Pilavı").map((x) => x.q), ["pirinç pilavı", "pilav"]);
});

test("attachImages: görseli olana ekler, olmayandan kaldırır, değişikliği bildirir", () => {
  const index = { items: { "mercimek çorbası": { file: "mercimek-corbasi.webp" } } };
  const days = { "2026-12-08": { date: "2026-12-08", meals: { ogle: { items: [
    { name: "Mercimek Çorbası" }, { name: "Pilav", image: "img/yemek/eski.webp" }
  ] } } } };
  assert.equal(attachImages(days, index), true);
  const items = days["2026-12-08"].meals.ogle.items;
  assert.equal(items[0].image, "img/yemek/mercimek-corbasi.webp");
  assert.ok(!("image" in items[1]));
  assert.equal(attachImages(days, index), false, "ikinci çalıştırmada değişiklik yok");
  assert.equal(imageFor(index, "MERCİMEK ÇORBASI"), "img/yemek/mercimek-corbasi.webp");
  assert.deepEqual(validateDays(days), []);
});

test("validateDays: geçersiz görsel yolu reddedilir", () => {
  const days = { "2026-12-08": { date: "2026-12-08", meals: { ogle: { items: [
    { name: "Pilav", image: "https://evil.example/x.png" }
  ] } } } };
  assert.match(validateDays(days).join(" "), /görsel yolu/);
});

test("mainDish: kombinasyonlarda asıl yemek ilk parçadır", async () => {
  const { mainDish } = await import("../src/images.mjs");
  assert.equal(mainDish("Hamburger / Turşu"), "Hamburger");
  assert.equal(mainDish("Fırın Tavuk But/Pat. Kızartma"), "Fırın Tavuk But");
  assert.equal(mainDish("Kıymalı Ispanak-Yoğurt"), "Kıymalı Ispanak");
  assert.equal(mainDish("Tavuk Izgara +Patates Püresi"), "Tavuk Izgara");
  assert.equal(mainDish("Mercimek Çorbası"), "Mercimek Çorbası");
});

test("imageCredit: yalnızca atıf gerektiren lisansta işaretlenir", async () => {
  const { attachImages, needsCredit } = await import("../src/images.mjs");
  const index = { items: {
    "mercimek çorbası": { file: "mercimek-corbasi.webp", source: "pixabay", license: "Pixabay İçerik Lisansı" },
    "ayran": { file: "ayran.webp", source: "wikimedia", license: "CC BY-SA 3.0" },
    "çay": { file: "cay.webp", source: "wikimedia", license: "CC0" }
  } };
  assert.equal(needsCredit(index.items.ayran), true);
  assert.equal(needsCredit(index.items["çay"]), false);
  assert.equal(needsCredit(index.items["mercimek çorbası"]), false);
  const days = { "2026-12-08": { meals: { ogle: { items: [
    { name: "Mercimek Çorbası" }, { name: "Ayran" }, { name: "Çay" }, { name: "Yok" , imageCredit: true }
  ] } } } };
  attachImages(days, index);
  const it = days["2026-12-08"].meals.ogle.items;
  assert.equal(it[0].imageCredit, undefined);
  assert.equal(it[1].imageCredit, true);
  assert.equal(it[2].imageCredit, undefined);
  assert.equal("imageCredit" in it[3], false);
  assert.equal("image" in it[3], false);
});

test("pixabayTagMatch: incelemede yanlış çıkan eşleşmeler elenir", async () => {
  const { pixabayTagMatch: m } = await import("../src/images.mjs");
  // doğru
  assert.equal(m("mercimek çorbası", "mercimek çorbası, lensler, güveç, gıda"), true);
  assert.equal(m("domates", "çeri domatesler, domates, taze sebze"), true);
  assert.equal(m("salatalık", "yemek, salatalıklar, salata"), true);
  assert.equal(m("sütlaç", "sütlaç, tatlı, pirinç"), true);
  // yanlış
  assert.equal(m("kol tepsi böreği", "adam, kol, el, kas"), false);
  assert.equal(m("turşu", "adam, kas, fitness, turşu"), false);
  assert.equal(m("çay", "çay plantasyonu, yeşil tepeler, peyzaj"), false);
  assert.equal(m("makarna", "italyan mutfağı, duvar kağıdı 4k, makarna"), false);
  assert.equal(m("köfte", "kayısılı köfte, kayısılı hamur tatlısı, köfte", "Tepsi Köfte"), false);
  assert.equal(m("kuru fasulye", "fasulye, kuru fasülye, baklagiller, gıda", "Etli Kuru Fasulye"), false);
  assert.equal(m("bezelye", "bezelye, sebzeler, yeşil", "Etsiz Bezelye"), false);
  assert.equal(m("kabak", "balkabağı çorbası, çorba, kabak", "Etsiz Kabak"), false);
  // pişmiş yemek etiketi varsa kabul
  assert.equal(m("kuru fasulye", "kuru fasulye, yemek, türk mutfağı", "Etli Kuru Fasulye"), true);
});

test("pixabayTagMatch: 'yemek pişirmek' etiketi pişmiş yemek sayılmaz", async () => {
  const { pixabayTagMatch: m } = await import("../src/images.mjs");
  assert.equal(m("yeşil mercimek", "mercimek, yeşil mercimek, yemek pişirmek, baklagiller", "Etli Yeşil Mercimek"), false);
});

test("pixabayTagMatch: genel 'yemek/mutfak' etiketi ve çiğ malzeme etiketi", async () => {
  const { pixabayTagMatch: m } = await import("../src/images.mjs");
  assert.equal(m("kuru fasülye", "kuru fasülye, cannellini fasulyesi, fasulye tohumları, baklagil, hasat, yemek, kurutulmuş, gıda", "Etli Kuru Fasulye"), false);
  assert.equal(m("yeşil mercimek", "mercimek, yeşil mercimek, yemek pişirmek, mutfak, yemekler, gıda, bileşen", "Etsiz Yeşil Mercimek"), false);
});

test("categoryKey: görseli olmayan yemek adındaki kelimeye göre kategoriye düşer", async () => {
  const { categoryKey: c, entryFor } = await import("../src/images.mjs");
  assert.equal(c("Hanımağa Çorbası"), "kategori çorba");
  assert.equal(c("Etsiz Pırasa Yemeği"), "kategori sebze");
  assert.equal(c("Kıymalı Karnabahar"), "kategori sebze");
  assert.equal(c("Ispanak Yatağında Tavuk"), "kategori tavuk");
  assert.equal(c("Körili Tavuk/ Patates Kızartması"), "kategori tavuk");
  assert.equal(c("Etli Nohut"), "kategori nohut");
  assert.equal(c("Etsiz Kuru Fasülye"), "etli kuru fasulye");
  assert.equal(c("Bolu Kebabı"), "kategori kebap");
  assert.equal(c("Pilav üstü Et Kavurması"), "kategori et");
  assert.equal(c("Red Velvet"), "kategori tatlı");
  assert.equal(c("Yoğ.lu Pancar Salatası"), "kategori salata");
  assert.equal(c("Mantar Sote"), "kategori mantar");
  assert.equal(c("Love Bombıng"), "kategori tatlı");
  // kendi görseli öncelikli
  const index = { items: { "kategori çorba": { file: "kategori-corba.webp" }, "mercimek çorbası": { file: "m.webp" } } };
  assert.equal(entryFor(index, "Mercimek Çorbası").file, "m.webp");
  assert.equal(entryFor(index, "Kafkas Çorbası").file, "kategori-corba.webp");
  assert.equal(entryFor(index, "Magnolia"), null);
});

test("categoryKey: mantar kavurma mantara, fındık ezmesi kahvaltılığa", async () => {
  const { categoryKey: c } = await import("../src/images.mjs");
  assert.equal(c("Mantar Kavurma"), "kategori mantar");
  assert.equal(c("Pilav üstü Et Kavurması"), "kategori et");
  assert.equal(c("Fındık Ezmesi"), "kategori kahvaltı");
});

test("imageAlt: atıflı görselde atıfsız kategori görseli eklenir", async () => {
  const { attachImages } = await import("../src/images.mjs");
  const index = { items: {
    "keşkül": { file: "keskul.webp", source: "wikimedia", license: "CC BY-SA 4.0" },
    "kategori tatlı": { file: "kategori-tatli.webp", source: "pixabay" },
    "ankara tava x": { file: "x.webp", source: "wikimedia", license: "CC BY 3.0" }
  } };
  const days = { "2026-12-08": { meals: { ogle: { items: [{ name: "Keşkül" }, { name: "Coleslaw" }] } } } };
  attachImages(days, index);
  const [k, c] = days["2026-12-08"].meals.ogle.items;
  assert.equal(k.imageCredit, true);
  assert.equal(k.imageAlt, "img/yemek/kategori-tatli.webp");
  assert.equal("imageAlt" in c, false);
});

test("entryFor: ad ipucu vermezse menüdeki türe göre (yalnızca net türler)", async () => {
  const { entryFor } = await import("../src/images.mjs");
  const index = { items: { "kategori çorba": { file: "c.webp" }, "kategori tatlı": { file: "t.webp" } } };
  assert.equal(entryFor(index, "Kat", "ÇORBA").file, "c.webp");
  assert.equal(entryFor(index, "Kat", "TATLI").file, "t.webp");
  assert.equal(entryFor(index, "Kat", "TATLI / YANINDA"), null);
  assert.equal(entryFor(index, "Kat", "ANA YEMEK"), null);
  assert.equal(entryFor(index, "Kat"), null);
});

test("looseKey ve entryFor: yazım farkında önceki görsel, kendi fotoğrafı önce", async () => {
  const { looseKey: l, entryFor } = await import("../src/images.mjs");
  assert.equal(l("Mercimek Çorba"), l("Mercimek Çorbası"));
  assert.equal(l("Etli Kuru fasülye"), l("Etli Kuru Fasulye"));
  assert.equal(l("KıymalıBezelye"), l("Kıymalı Bezelye"));
  assert.equal(l("Bolu Kebabı"), l("Bolu Kebap"));
  assert.notEqual(l("Mercimek Çorbası"), l("Ezogelin Çorbası"));
  const index = { items: {
    "mercimek çorbası": { file: "m.webp", source: "pixabay" },
    "mercimek çorba": { file: "m.webp", source: "pixabay", alias: "mercimek çorbası" },
    "domates çorbası": { file: "d.webp", source: "pixabay" },
    "kategori çorba": { file: "c.webp", source: "pixabay" }
  } };
  assert.equal(entryFor(index, "Domates Çorba").file, "d.webp");          // önceki görsel
  assert.equal(entryFor(index, "Hanımağa Çorbası").file, "c.webp");       // kategori
  index.items["mercimek corbasi foto"] = undefined;
  const idx2 = { items: { ...index.items, "mercimek çorbası": { file: "k.webp", source: "kendi" } } };
  assert.equal(entryFor(idx2, "Mercimek Çorba").file, "k.webp");          // kendi fotoğrafı yazım farkında da
});
