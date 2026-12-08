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
