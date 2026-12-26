import fs from 'fs';
import path from 'path';
import {
  detectSleeveStyle,
  detectBottomRise,
  detectClosureStyle,
  detectSleeveCutStyle,
  detectGraphicPlacement,
  detectGarmentArchetypeSubtype,
  inferRoleFromName,
  normalizeGarmentRole,
  resolveGarmentSlot,
  resolveGarmentRenderOrder,
  classifyGroupMemberRole,
} from '@/lib/garmentClassifier';
import { RE_DRESS_STRAPLESS } from '@/lib/garmentLengthProfile';

describe('classifiers3D — Arabic fixes & script hygiene', () => {
  test('detectSleeveStyle matches properly spelled Arabic sleeveless بدون أكمام', () => {
    expect(detectSleeveStyle({ garmentText: 'فستان بدون أكمام' })).toEqual({
      type: 'sleeveless',
      factor: 0.0,
    });
    expect(detectSleeveStyle({ garmentText: 'بلوزة بدون أكمام' })).toEqual({
      type: 'sleeveless',
      factor: 0.0,
    });
  });

  test('RE_DRESS_STRAPLESS matches properly spelled Arabic strapless بدون حمالات', () => {
    expect(RE_DRESS_STRAPLESS.test('فستان بدون حمالات')).toBe(true);
  });

  test('garmentClassifier.js, necklineClassifier.js, and garmentLengthProfile.js contain zero mixed Hebrew-Arabic typos', () => {
    const libDir = path.resolve(__dirname, '..');
    for (const file of ['garmentClassifier.js', 'necklineClassifier.js', 'garmentLengthProfile.js']) {
      const content = fs.readFileSync(path.join(libDir, file), 'utf8');
      expect(content).not.toContain('بدון');
      expect(content).not.toContain('בדון');
      expect(content).not.toContain('ושاح');
      const quotedTokens = content.match(/'[^'\n|]+'/g) || [];
      for (const tok of quotedTokens) {
        const hasHebrew = /[\u0590-\u05FF]/.test(tok);
        const hasArabic = /[\u0600-\u06FF]/.test(tok);
        expect(hasHebrew && hasArabic).toBe(false);
      }
    }
  });
});

describe('classifiers3D — detectSleeveStyle across all 13 DressApp languages + ko', () => {
  const sleevelessCases = [
    ['en', 'White cotton camisole tank top'],
    ['he', 'גופייה לבנה ללא שרוולים'],
    ['ar', 'بلوزة بدون أكمام'],
    ['es', 'Blusa sin mangas'],
    ['fr', 'Débardeur sans manches'],
    ['de', 'Ärmelloses Tanktop'],
    ['it', 'Canotta senza maniche'],
    ['pt', 'Regata sem mangas'],
    ['nl', 'Mouwloos hemdje'],
    ['ru', 'Майка без рукавов'],
    ['zh', '无袖吊带背心'],
    ['ja', 'ノースリーブ キャミソール'],
    ['ko', '민소매 탱크탑'],
    ['hi', 'बिना आस्तीन टैंक टॉप'],
  ];

  const shortCases = [
    ['en', 'Blue short sleeve t-shirt'],
    ['he', 'חולצה עם שרוול קצר'],
    ['ar', 'قميص أكمام قصيرة'],
    ['es', 'Camiseta de manga corta'],
    ['fr', 'Chemise à manches courtes'],
    ['de', 'Kurzarm Poloshirt'],
    ['it', 'Maglia a manica corta'],
    ['pt', 'Camiseta de manga curta'],
    ['nl', 'Shirt met korte mouwen'],
    ['ru', 'Футболка с коротким рукавом'],
    ['zh', '短袖T恤'],
    ['ja', '半袖Tシャツ'],
    ['ko', '반팔 티셔츠'],
    ['hi', 'हाफ स्लीव टी-शर्ट'],
  ];

  const threeQuarterCases = [
    ['en', 'Cotton three-quarter sleeve top'],
    ['he', 'חולצה עם שרוול שלושת רבעי'],
    ['ar', 'بلوزة كم ثلاثة أرباع'],
    ['es', 'Blusa de manga tres cuartos'],
    ['fr', 'Blouse manches trois-quarts'],
    ['de', 'Bluse mit Dreiviertelarm'],
    ['it', 'Camicetta manica a tre quarti'],
    ['pt', 'Blusa manga três quartos'],
    ['nl', 'Blouse met driekwartmouw'],
    ['ru', 'Блузка с рукавом три четверти'],
    ['zh', '七分袖衬衫'],
    ['ja', '七分袖ブラウス'],
    ['ko', '7부소매 블라우스'],
    ['hi', 'तीन-चौथाई आस्तीन टॉप'],
  ];

  const longCases = [
    ['en', 'Navy long sleeve shirt'],
    ['he', 'חולצה שרוול ארוך'],
    ['ar', 'قميص كم طويل'],
    ['es', 'Camisa de manga larga'],
    ['fr', 'Chemise manches longues'],
    ['de', 'Langarm Hemd'],
    ['it', 'Camicia a manica lunga'],
    ['pt', 'Camisa manga longa'],
    ['nl', 'Overhemd met lange mouwen'],
    ['ru', 'Рубашка с длинным рукавом'],
    ['zh', '长袖衬衫'],
    ['ja', '長袖シャツ'],
    ['ko', '긴팔 셔츠'],
    ['hi', 'फुल स्लीव शर्ट'],
  ];

  test.each(sleevelessCases)('sleeveless (%s): %s', (_lang, text) => {
    expect(detectSleeveStyle({ garmentText: text })).toEqual({ type: 'sleeveless', factor: 0.0 });
  });

  test.each(shortCases)('short (%s): %s', (_lang, text) => {
    expect(detectSleeveStyle({ garmentText: text })).toEqual({ type: 'short', factor: 0.50 });
  });

  test.each(threeQuarterCases)('three_quarter (%s): %s', (_lang, text) => {
    expect(detectSleeveStyle({ garmentText: text })).toEqual({ type: 'three_quarter', factor: 0.65 });
  });

  test.each(longCases)('long (%s): %s', (_lang, text) => {
    expect(detectSleeveStyle({ garmentText: text })).toEqual({ type: 'long', factor: 1.0 });
  });

  test('avoids false substring hits (French veste != vest, English street != tee)', () => {
    expect(detectSleeveStyle({ garmentText: 'Veste en cuir noire', rawSlot: 'outerwear' })).toEqual({
      type: 'long',
      factor: 1.0,
    });
    expect(detectSleeveStyle({ garmentText: 'Steel grey long sleeve shirt' })).toEqual({
      type: 'long',
      factor: 1.0,
    });
    expect(detectSleeveStyle({ garmentText: 'Cap sleeve blouse' })).toEqual({
      type: 'cap',
      factor: 0.18,
    });
  });

  test('honors structured garment_anatomy.sleeve_length override', () => {
    expect(
      detectSleeveStyle({
        garmentText: 'Generic top',
        garment: { garment_anatomy: { sleeve_length: 'elbow' } },
      })
    ).toEqual({ type: 'three_quarter', factor: 0.65 });
  });
});

describe('classifiers3D — detectBottomRise', () => {
  test('classifies high, mid, and low rise from text and structured anatomy', () => {
    expect(detectBottomRise({ garmentText: 'High-waisted mom jeans' })).toBe('high');
    expect(detectBottomRise({ garmentText: 'ג׳ינס גזרה גבוהה' })).toBe('high');
    expect(detectBottomRise({ garmentText: '高腰牛仔裤' })).toBe('high');
    expect(detectBottomRise({ garmentText: 'Low-rise flare pants' })).toBe('low');
    expect(detectBottomRise({ garmentText: 'מכנסיים גזרה נמוכה' })).toBe('low');
    expect(detectBottomRise({ garmentText: 'ローライズデニム' })).toBe('low');
    expect(detectBottomRise({ garmentText: 'Mid-rise chino trousers' })).toBe('mid');
    expect(detectBottomRise({ garmentText: 'Plain pants' })).toBe('mid');
    expect(
      detectBottomRise({
        garmentText: 'Plain jeans',
        garment: { garment_anatomy: { rise: 'high_rise' } },
      })
    ).toBe('high');
  });
});

describe('classifiers3D — detectClosureStyle', () => {
  test('classifies all 6 closure styles across languages and structured anatomy', () => {
    expect(detectClosureStyle({ garmentText: 'Oxford button-down shirt' })).toBe('button_up');
    expect(detectClosureStyle({ garmentText: 'חולצה מכופתרת' })).toBe('button_up');
    expect(detectClosureStyle({ garmentText: 'Full-zip fleece hoodie' })).toBe('zip_up');
    expect(detectClosureStyle({ garmentText: 'קפוצ׳ון עם רוכסן' })).toBe('zip_up');
    expect(detectClosureStyle({ garmentText: 'Silk wrap dress' })).toBe('wrap');
    expect(detectClosureStyle({ garmentText: 'שמלת מעטפת' })).toBe('wrap');
    expect(detectClosureStyle({ garmentText: 'Open-front draped cardigan' })).toBe('open_front');
    expect(detectClosureStyle({ garmentText: 'Drawstring cargo shorts' })).toBe('drawstring');
    expect(detectClosureStyle({ garmentText: 'Crewneck cotton sweater' })).toBe('pullover');
    expect(
      detectClosureStyle({
        garmentText: 'Plain jacket',
        garment: { garment_anatomy: { has_front_opening: true } },
      })
    ).toBe('open_front');
    expect(
      detectClosureStyle({
        garmentText: 'Top',
        garment: { rawItem: { garment_anatomy: { closure: 'half_zip' } } },
      })
    ).toBe('zip_up');
  });
});

describe('classifiers3D — detectSleeveCutStyle', () => {
  test('classifies all 6 sleeve cuts across languages and structured anatomy', () => {
    expect(detectSleeveCutStyle({ garmentText: 'Baseball raglan tee' })).toBe('raglan');
    expect(detectSleeveCutStyle({ garmentText: 'חולצת שרוול רגלן' })).toBe('raglan');
    expect(detectSleeveCutStyle({ garmentText: 'Organza puff sleeve blouse' })).toBe('puff');
    expect(detectSleeveCutStyle({ garmentText: '泡泡袖连衣裙' })).toBe('puff');
    expect(detectSleeveCutStyle({ garmentText: 'Flared bell sleeve top' })).toBe('bell');
    expect(detectSleeveCutStyle({ garmentText: 'שרוול פעמון' })).toBe('bell');
    expect(detectSleeveCutStyle({ garmentText: 'Cap sleeve summer dress' })).toBe('cap');
    expect(detectSleeveCutStyle({ garmentText: 'Cold-shoulder knit top' })).toBe('cold_shoulder');
    expect(detectSleeveCutStyle({ garmentText: 'Classic crew tee' })).toBe('standard');
    expect(
      detectSleeveCutStyle({
        garmentText: 'Blouse',
        garment: { garment_anatomy: { sleeve_cut: 'puff' } },
      })
    ).toBe('puff');
  });
});

describe('classifiers3D — detectGraphicPlacement', () => {
  test('classifies all 7 graphic placements across languages and structured anatomy', () => {
    expect(detectGraphicPlacement({ garmentText: 'Graphic tee with chest print' })).toBe('chest_center');
    expect(detectGraphicPlacement({ garmentText: 'Embroidered logo on left chest' })).toBe('chest_left');
    expect(detectGraphicPlacement({ garmentText: 'Patch on right chest' })).toBe('chest_right');
    expect(detectGraphicPlacement({ garmentText: 'Hoodie with large back print' })).toBe('back');
    expect(detectGraphicPlacement({ garmentText: 'All-over floral print dress' })).toBe('all_over');
    expect(detectGraphicPlacement({ garmentText: 'Skirt with hem print border' })).toBe('hem');
    expect(detectGraphicPlacement({ garmentText: 'Solid navy cotton t-shirt' })).toBe('none');
    expect(
      detectGraphicPlacement({
        garmentText: 'Plain tee',
        garment: { garment_anatomy: { graphic_placement: 'back' } },
      })
    ).toBe('back');
  });
});

describe('classifiers3D — detectGarmentArchetypeSubtype & slot routing', () => {
  const archetypeCases = [
    ['Black tailored jumpsuit', 'jumpsuit', 'dress'],
    ['Denim summer romper', 'romper', 'dress'],
    ['Workwear bib overalls', 'overalls', 'dress'],
    ['White ankle socks', 'socks', 'accessory'],
    ['Black sheer tights', 'tights', 'bottom'],
    ['Wool winter cape', 'cape', 'outerwear'],
    ['Knit fringe poncho', 'poncho', 'outerwear'],
    ['Cashmere evening shawl', 'shawl', 'necktie'],
    ['One-piece swimsuit', 'swimsuit', 'dress'],
    ['Red triangle bikini', 'bikini', 'dress'],
    ['Black ribbed bodysuit', 'bodysuit', 'dress'],
    ['Gold chain necklace', 'necklace', 'necktie'],
    ['Velvet gothic choker', 'choker', 'necktie'],
    ['Pearl drop earrings', 'earrings', 'accessory'],
    ['Silver cuff bracelet', 'bracelet', 'watch'],
    ['Gold signet ring', 'ring', 'accessory'],
    ['Silk black bowtie', 'bowtie', 'necktie'],
    ['Cashmere plaid scarf', 'scarf', 'necktie'],
  ];

  test.each(archetypeCases)('"%s" -> subtype "%s", slot "%s"', (title, expectedSub, expectedSlot) => {
    expect(detectGarmentArchetypeSubtype({ garmentText: title })).toBe(expectedSub);
    expect(resolveGarmentSlot({ title, category: 'accessory' })).toBe(expectedSlot);
  });

  test('routes bikini top/bottom, swim trunks, and belt-trimmed archetypes cleanly', () => {
    expect(resolveGarmentSlot({ title: 'Red Bikini Top', category: 'swimwear' })).toBe('top');
    expect(resolveGarmentSlot({ title: 'Red Bikini Bottom', category: 'swimwear' })).toBe('bottom');
    expect(resolveGarmentSlot({ title: 'Blue Swim Trunks', category: 'swimwear' })).toBe('bottom');
    expect(inferRoleFromName('Belted Wool Cape')).toBe('outerwear');
    expect(inferRoleFromName('Belted Linen Jumpsuit')).toBe('dress');
    expect(inferRoleFromName('Dress Socks')).toBe('accessory');
    expect(normalizeGarmentRole('accessory', 'Accessories', 'Ring Spun Cotton Tee')).toBe('top');
  });

  test('does not misclassify shirt collar as necklace or ring-spun as jewelry ring', () => {
    expect(detectGarmentArchetypeSubtype({ garmentText: 'White collar oxford shirt' })).toBe('shirt');
    expect(detectGarmentArchetypeSubtype({ garmentText: 'Ring spun cotton t-shirt' })).toBe('tshirt');
  });

  test('assigns proper renderOrder for socks, capes, and multilingual scarves', () => {
    expect(resolveGarmentRenderOrder('accessory', 'Cotton ankle socks')).toBe(6);
    expect(resolveGarmentRenderOrder('socks', 'Crew socks')).toBe(6);
    expect(resolveGarmentRenderOrder('outerwear', 'Wool winter cape')).toBe(12.5);
    expect(resolveGarmentRenderOrder('necktie', 'وشاح صوفي')).toBe(16);
    expect(resolveGarmentRenderOrder('accessory', 'Gold signet ring')).toBe(16);
  });

  test('classifyGroupMemberRole separates 3-piece suit set members from same-garment POV angles', () => {
    const blazerHost = {
      id: 'blazer-1',
      name: "Men's Black Business Blazer",
      title: "Men's Black Business Blazer",
      category: 'Outerwear',
      sub_category: 'Blazer',
      item_type: 'Business Blazer',
    };
    const dressPants = {
      id: 'pants-1',
      name: "Men's Charcoal Gray Dress Pants",
      title: "Men's Charcoal Gray Dress Pants",
      category: 'Bottom',
      sub_category: 'Pants',
      item_type: 'Dress pants',
    };
    const formalVest = {
      id: 'vest-1',
      name: 'Black V-neck Formal Vest',
      title: 'Black V-neck Formal Vest',
      category: 'Outerwear',
      sub_category: 'Vest',
      item_type: 'Formal Vest',
    };
    expect(classifyGroupMemberRole(blazerHost, dressPants, 'outerwear')).toEqual({
      kind: 'set_piece',
      slot: 'bottom',
    });
    expect(classifyGroupMemberRole(blazerHost, formalVest, 'outerwear')).toEqual({
      kind: 'set_piece',
      slot: 'mid_layer',
    });
    expect(classifyGroupMemberRole(formalVest, blazerHost, 'outerwear')).toEqual({
      kind: 'set_piece',
      slot: 'outerwear',
    });

    const tankHost = {
      id: 'tank-1',
      title: 'גופיית כתף רחבה כתום',
      category: 'Top',
      sub_category: 'Tank Top',
      item_type: 'גופיית ספורט בסיסית',
    };
    const tankBack = {
      id: 'tank-2',
      title: 'Orange Backstage Pass Tank Top',
      category: 'Top',
      sub_category: 'T-shirt',
      item_type: 'Tank top',
    };
    expect(classifyGroupMemberRole(tankHost, tankBack, 'top')).toEqual({
      kind: 'view',
      slot: 'top',
    });
  });
});
