// Fotoğrafı olmayan yemeğin kartına konacak emoji (insta/emoji/*.svg: Microsoft Fluent Emoji, MIT).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { foldTr } from './js/food-utils.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'emoji');
// Sıra önemli: yemeğin türü (çorba, salata…) malzemesinden önce gelir.
export const RULES = [
  [/corba|lebeniye/, 'steaming-bowl'],
  [/omlet|menemen|sahanda|cilbir/, 'cooking'],
  [/yumurta/, 'egg'],
  [/salata|sogus|cacik|tarator|roka|marul|coleslaw/, 'green-salad'],
  [/pilav|kisir|bulgur|keskek/, 'cooked-rice'],
  [/makarna|eriste|spagetti|spaghetti|penne|noodle/, 'spaghetti'],
  [/manti/, 'dumpling'],
  [/limonata/, 'lemon'],
  [/sicak cikolata/, 'hot-beverage'],
  [/hosaf|komposto|meyve suyu|serbet|nektar|icecek|\bkola\b|gazoz/, 'beverage-box'],
  [/ayran|\bsut\b/, 'glass-of-milk'],
  [/\bcay/, 'teacup-without-handle'],
  [/kahve|kakao|salep/, 'hot-beverage'],
  [/dondurma/, 'ice-cream'],
  [/kurabiye|biskuvi/, 'cookie'],
  [/\bkek|browni|muffin|kap kek/, 'cupcake'],
  [/pasta|trilece|tiramisu|revani|kadayif|baklava|sambali|cheesecake|ekler|velvet/, 'shortcake'],
  [/sutlac|muhallebi|keskul|puding|kazandibi|supangle|profiterol|magnolia|asure|helva|tatli|\bkup\b|\bsup\b|lokma|tulumba|kalburabasti|sekerpare|krem/, 'custard'],
  [/cikolata|findik ezmesi/, 'chocolate-bar'],
  [/\bbal\b|recel|pekmez/, 'honey-pot'],
  [/balik|hamsi|somon|levrek|mezgit|palamut/, 'fish'],
  [/pogaca|acma|kruvasan|bore[kg]|katmer|gozleme/, 'croissant'],
  [/simit/, 'bagel'],
  [/pankek|krep/, 'pancakes'],
  [/pisi|bazlama|lavas|pide|lahmacun/, 'flatbread'],
  [/pizza/, 'pizza'],
  [/hamburger|burger/, 'hamburger'],
  [/sosis/, 'hot-dog'],
  [/patates.*kizart|parmak patates|patates cips/, 'french-fries'],
  [/tost|sandvic/, 'sandwich'],
  [/durum|tantuni|doner|wrap/, 'burrito'],
  [/ekmek/, 'bread'],
  [/dolma|sarma/, 'leafy-green'],
  [/peynir/, 'cheese-wedge'],
  [/tereyag/, 'butter'],
  [/zeytin(?!yag)/, 'olive'],
  [/tavuk|hindi|pilic|sinitzel|nugget/, 'poultry-leg'],
  [/kofte|kebap|kebab|biftek|\bet\b|\betli|dana|kuzu|kavurma|tandir|rosto|kiyma|sucuk|sosis/, 'cut-of-meat'],
  [/kumpir|patates/, 'potato'],
  [/fasulye|nohut|barbunya|bakla|mercimek|borulce|bezelye|piyaz/, 'pot-of-food'],
  [/patlican|musakka|karniyarik|imambayildi/, 'eggplant'],
  [/mantar/, 'brown-mushroom'],
  [/brokoli|karnabahar|lahana|kapuska/, 'broccoli'],
  [/ispanak|semizotu|pazi|pirasa/, 'leafy-green'],
  [/havuc/, 'carrot'],
  [/domates/, 'tomato'],
  [/salatalik|tursu/, 'cucumber'],
  [/biber/, 'bell-pepper'],
  [/yogurt/, 'bowl-with-spoon'],
  [/mandalina|portakal/, 'tangerine'],
  [/elma/, 'red-apple'],
  [/armut/, 'pear'],
  [/muz/, 'banana'],
  [/uzum|kiraz|cilek/, 'grapes'],
  [/karpuz/, 'watermelon'],
  [/kavun/, 'melon'],
  [/meyve/, 'red-apple'],
];
const BY_CATEGORY = { corba: 'steaming-bowl', ana: 'pot-of-food', vejetaryen: 'green-salad', yardimci: 'cooked-rice', tatli: 'custard', kahvalti: 'cooking' };

export function emojiName(item) {
  const n = foldTr(item.name);
  return RULES.find(([re]) => re.test(n))?.[1] || BY_CATEGORY[item.menuCategory || item.category] || 'fork-and-knife-with-plate';
}
export const emojiFile = (item) => path.join(DIR, `${emojiName(item)}.svg`);
export const ALL = [...new Set([...RULES.map((r) => r[1]), ...Object.values(BY_CATEGORY), 'fork-and-knife-with-plate'])];
