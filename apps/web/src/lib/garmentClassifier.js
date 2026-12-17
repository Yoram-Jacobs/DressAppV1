/**
 * Pure multilingual garment slot, headwear/glove, sleeve, neckline,
 * back-synthesis, layer collision, and PBR property classification
 * (Three.js-free, React-free).
 */
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch';
import { detectNecklineStyleFromText } from './necklineClassifier';

export const GLOVE_ROLE_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:gloves?|glove|mittens?|mitts?|gauntlets?|guantes?|gants?|moufles?|manoplas?|guanti|manopole|luvas?|[הו]?(?:כפפ(?:ות|ת|ה)?|מיטנס)|قفازات?|قفاز|перчатк[иа]?|варежк[иа]?|рукавиц[ыа]?|दस्ताने|मिटन्स)(?=$|[^\p{L}\p{N}])|handschuhe?|fausthandschuhe?|handschoenen?|手套|连指手套|露指手套|手袋|ミトン|グローブ|장갑|벙어리장갑|반장갑)/iu;

/**
 * Returns true if the supplied garment text describes gloves or mittens.
 */
export function isGloveText(text) {
  return GLOVE_ROLE_REGEX.test(String(text || ''));
}

export const RE_KURTA_ARCHETYPE = buildUnicodeTermRegex([
  'kurta', 'sherwani', 'achkan', 'pathani', 'kameez',
  'קורטה', 'כורטה', 'שרוואני', 'שרואני', 'שרבני', 'שרבאני', 'אצקן', 'אצ׳קן',
  'كورتا', 'شيرواني', 'курта', 'шервани', 'クルタ', 'シェルワニ', '쿠르타',
]);

export const RE_SLEEVED_CULTURAL_ARCHETYPE = buildUnicodeTermRegex([
  'kaftan', 'caftan', 'thobe', 'galabiya', 'jalabiya', 'abaya',
  'כפתן', 'גלבייה', 'גלביה', 'עבאיה', 'תוב',
  'قفطان', 'جلابية', 'عباية', 'кафтан', 'абайя',
]);

export const RE_ROBE_ARCHETYPE = buildUnicodeTermRegex([
  'robe', 'bathrobe', 'bath robe', 'dressing gown', 'housecoat', 'kimono', 'duster', 'trench', 'trenchcoat', 'trench coat',
  'חלוק', 'גלימה', 'קימונו', 'טרנץ', 'روب', 'كيمونو', 'peignoir', 'bademantel', 'bata', 'accappatoio', 'халат', 'гаун',
  '浴袍', '和服', 'ローブ', 'バスローブ', '로브', '가운',
]);

export const RE_TUNIC_CUT = buildUnicodeTermRegex([
  'tunic', 'kurta', 'kurti', 'longline', 'thobe', 'kaftan', 'abaya', 'galabiya', 'jalabiya',
  'טוניקה', 'קורטה', 'כורטה', 'קורטי', 'קפטן', 'עבאיה',
  'تونيك', 'قفطان', 'عباية',
  'tunique', 'túnica', 'tunika', 'туника', 'длинная',
  '长款', 'チュニック', '튜닉',
]);

export const RE_BLAZER_JACKET_CUT = buildUnicodeTermRegex([
  'blazer', 'suit jacket', 'sport coat', 'tuxedo', 'jacket', 'bomber', 'biker',
  'moto', 'denim jacket', 'windbreaker', 'vest', 'waistcoat', 'gilet', 'bolero', 'shrug',
  'בלייזר', 'מקטורן', 'חליפה', "ז'קט", "ג'קט", 'ג׳קט', 'ז׳קט', 'בומבר', 'וסט', 'אפודה', 'בולרו',
  'بليزر', 'جاكيت', 'سترة',
  'veste', 'chaqueta', 'americana', 'sakko', 'giacca', 'jaqueta', 'jasje', 'пиджак', 'жакет', 'куртка',
  '西装', '夹克', 'ジャケット', 'ブレザー', '재킷', '블레이저',
]);

export const RE_EXPLICIT_LONG_COAT = buildUnicodeTermRegex([
  'overcoat', 'trench', 'trenchcoat', 'trench coat', 'duster', 'parka',
  'anorak', 'raincoat', 'mac', 'peacoat', 'robe', 'kimono', 'cardigan',
  'long coat', 'long blazer', 'long jacket', 'longline coat', 'longline blazer',
  'טרנץ', 'פארקה', 'אנורק', 'קרדיגן', 'קימונו', 'חלוק', 'מעיל גשם', 'מעיל צמר', 'מעיל פוך', 'מעיל ארוך', 'בלייזר ארוך', 'גלימה',
  'מעיל טרנץ', 'מעיל רוח', 'manteau', 'mantel', 'abrigo', 'cappotto', 'casaco', 'пальто', 'плащ',
  '大衣', '风衣', '开衫', 'コート', 'トレンチ', '코트', '가디건',
]);

export const RE_SKIRT_TERMS = buildUnicodeTermRegex([
  'skirt', 'skirts', 'miniskirt', 'skirted',
  'חצאית', 'חצאיות', 'חצאית מיני', 'חצאית מקסי',
  'تنورة', 'جيب',
  'falda', 'minifalda',
  'jupe', 'minijupe',
  'rock', 'minirock', 'faltenrock', 'tellerrock',
  'gonna', 'minigonna',
  'saia', 'minissaia',
  'rok', 'minirok', 'kokerrok',
  'юбка', 'мини-юбка',
  '半身裙', '短裙', '长裙', '百褶裙', '伞裙', '铅笔裙', 'a字裙',
  'スカート', 'ミニスカート', 'ロングスカート', 'プリーツスカート',
  '스커트', '치마', '미니스커트', '롱스커트',
]);

export const RE_SHORTS_TERMS = buildUnicodeTermRegex([
  'shorts', 'short pants', 'bermuda', 'hotpants', 'booty short', 'trunks', 'boxers',
  'שורטס', 'שורט', 'ברמודה', 'קצרים', 'מכנסיים קצרים', 'מכנס קצר', 'מכנסי ים',
  'شورت', 'برمودا', 'pantalón corto', 'pantaloncini', 'kurze hose', 'шорты', 'бермуды',
  '短裤', '热裤', 'ハーフパンツ', 'ショートパンツ', '반바지', '쇼츠',
]);

export const RE_NON_TUCKABLE_TOP = buildUnicodeTermRegex([
  'overcoat', 'trench', 'jacket', 'blazer', 'coat', 'hoodie', 'hooded', 'cardigan',
  'tunic', 'kurta', 'kurti', 'sherwani', 'robe', 'kimono', 'kaftan', 'caftan', 'thobe', 'abaya', 'duster',
  'peplum', 'corset', 'bustier', 'vest', 'waistcoat', 'gilet',
  'מעיל', "ז'קט", "ג'קט", 'בלייזר', 'קפוצ׳ון', "קפוצ'ון", 'קרדיגן', 'טוניקה', 'קורטה', 'כורטה', 'קורטי', 'שרוואני', 'שרואני', 'שרבני', 'שרבאני', 'חלוק', 'קימונו', 'כפתן', 'תוב', 'עבאיה', 'קורסט', 'מחוך', 'בוסטייה', 'וסט', 'אפודה',
  'بليزر', 'جاكيت', 'كورسيه', 'هودي', 'كورتا', 'قفطان', 'عباية',
]);

export function checkTuckableTop(rawSlot, garmentText) {
  return rawSlot === 'top' && !hasUnicodeTerm(garmentText, RE_NON_TUCKABLE_TOP);
}

// ─── Anatomical Role Inference ───

/**
 * Garment-type words in the item NAME ("... cargo pants", "wool overcoat") are far
 * more reliable than a mislabeled category field. Returns a core slot or null.
 */
export function inferRoleFromName(title) {
  const text = String(title || '').toLowerCase();
  if (!text) return null;
  // 1. Wearable core apparel (outerwear, dress, bottom, top, shoes) takes precedence
  // over accessory details (e.g. "מעיל טרנץ' עם חגורה", "belted trench coat", "dress with tie", "pants with belt").
  if (/(?:^|[^\p{L}\p{N}])(?:overcoat|trench|coat|coats|jacket|jackets|blazer|blazers|cardigan|cardigans|parka|parkas|windbreaker|bomber|overshirt|[הו]?(?:מעיל|ז['’׳]קט|ג['’׳]קט|טרנץ['’׳]?|בלייזר|קרדיגן))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'outerwear';
  if (/(?:^|[^\p{L}\p{N}])(?:dress|dresses|gown|gowns|jumpsuit|jumpsuits|romper|rompers|kaftan|caftan|abaya|anarkali|saree|sari|lehenga|thobe|galabiya|jalabiya|achkan|sherwani|kurta\s+set|[הו]?(?:שמלה|שמלת|אוברול|סרבל|גלבייה|גלביה|עבאיה|כפתן|סארי|להנגה|שרוואני|סט\s+קורטה))(?=$|[^\p{L}\p{N}])/iu.test(text) && !/(?:^|[^\p{L}\p{N}])dress\s+(?:shirt|shirts|pants|trousers|shoes|socks|watch)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'dress';
  if (/(?:^|[^\p{L}\p{N}])(?:pants|jeans|trousers|chinos?|cargo|shorts|skirt|skirts|leggings|joggers|slacks|sweatpants|[הו]?(?:מכנס(?:יים|י)?|ג['’]ינס|חצאית|חצאיות|שורטס|טייץ))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'bottom';
  if (/(?:^|[^\p{L}\p{N}])(?:t-?shirts?|tees?|shirt|shirts|blouse|blouses|sweater|sweaters|hoodie|hoodies|sweatshirt|sweatshirts|pullover|pullovers|polo|tank|camisole|kurta|kurti|tunic|[הו]?(?:חולצ(?:ה|ת|ות)?|סוודר(?:ים)?|גופי(?:ה|יה|ית|יות)|קורטה|כורטה|קורטי|טוניקה))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'top';
  if (/(?:^|[^\p{L}\p{N}])(?:shoes?|footwear|sneakers?|boots?|sandals?|loafers?|heels?|flats?(?!\s*(?:cap|hat|brim|crown|front|lay|knit))|[הו]?(?:הנעלה|נעליים|נעלי|מגפיים|מגפי|מגפונים|סנדלים))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'shoes';
  if (/(?:^|[^\p{L}\p{N}])(?:hats?|caps?|headwear|beanies?|berets?|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|visors?|snapbacks?|skullcaps?|toques?|tuques?|watch\s*cap|fedoras?|trilby|panama|bowler|derby|boater|sun\s*hat|cowboy|stetson|western\s*hat|ranch\s*hat|outback|cattleman|kippahs?|yarmulkes?|newsboy|gatsby|cabbie|flat\s*cap|driver\s*cap|driving\s*cap|ivy\s*cap|scally|duckbill|baker\s*boy|hair\s*scarf|head\s*scarf|headscarf|headscarves|head\s*wrap|headwrap|turban|hijabs?|khimar|shayla|al-?amira|chador|niqab|jilbab|tichel|mitpachat|[הו]?(?:כובע|מגבעת|פדורה|קאובוי|באולר|דרבי|מצחייה|קסקט|מטפחת|כיסוי\s*ראש|טורבן|טיכל|כיפה|ברט|בנדנה|בנדנות|סרט\s*ראש|סרט\s*זיעה|קשת|חיג['’׳]?אב|חג['’׳]?אב)|حجاب|خمار|شيلة|طرحة|히잡)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'headwear';
  if (/(?:^|[^\p{L}\p{N}])(?:glasses|sunglasses|eyewear|[הו]?משקפ(?:יים|י))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'glasses';
  if (/(?:^|[^\p{L}\p{N}])(?:bags?|purse|tote|backpack|handbag|satchel|crossbody|[הו]?(?:תיק|ארנק))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'bag';
  if (isGloveText(text)) return 'gloves';
  if (/(?:^|[^\p{L}\p{N}])(?:wristwatch|smartwatch|watch|watches|timepiece|bracelet|bracelets|bangle|[הו]?(?:שעון\s+יד|שעון|צמיד))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'watch';
  if (/(?:^|[^\p{L}\p{N}])(?:necktie|bow\s*tie|bowtie|cravat|necklace|pendant|choker|scarf|scarves|shawl|stole|pashmina|tie(?!\s*(?:dye|front|waist|belt|up|shoe))|[הו]?(?:עניבה|עניבת|פפיון|שרשרת|צעיף|צעיפים|שאל))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'necktie';
  if (/(?:^|[^\p{L}\p{N}])(?:belts?|[הו]?(?:חגורה|חגורת))(?=$|[^\p{L}\p{N}])/iu.test(text) && !/(?:^|[^\p{L}\p{N}])belt\s*(?:bag|loop)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    if (/(?:^|[^\p{L}\p{N}])(?:trench|coat|jacket|blazer|dress|pants|trousers|shirt|[הו]?(?:מעיל|טרנץ|שמלה|מכנס|חולצה))(?=$|[^\p{L}\p{N}])/iu.test(text)) return null;
    return 'belt';
  }
  if (/(?:^|[^\p{L}\p{N}])jersey(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'top';
  return null;
}

/**
 * Normalizes multi-lingual category / role strings into canonical slots.
 * A clear garment type in the title overrides a contradicting top/bottom/outerwear/
 * dress category so pants never render as a top (and vice versa).
 */
export function normalizeGarmentRole(role, category, title) {
  const declared = normalizeDeclaredGarmentRole(role, category, title);
  const inferred = inferRoleFromName(title);
  const OVERRIDABLE = [
    'top', 'bottom', 'outerwear', 'dress', 'shoes',
    'gloves', 'necktie', 'watch', 'belt', 'headwear', 'glasses', 'bag', 'accessory',
  ];
  if (inferred && inferred !== declared && OVERRIDABLE.includes(declared) && OVERRIDABLE.includes(inferred)) {
    if (declared === 'outerwear' && inferred === 'top' && isOuterwearMidLayer(title)) {
      return 'outerwear';
    }
    return inferred;
  }
  return declared;
}

function normalizeDeclaredGarmentRole(role, category, title) {
  const text = (String(role || '') + ' ' + String(category || '') + ' ' + String(title || '')).toLowerCase().trim();
  if (!text) return 'accessory';

  // 1. Direct slot match
  const r = String(role || '').toLowerCase().trim();
  if (
    r === 'outerwear' || r === 'coat' || r === 'jacket' ||
    r === 'mid_layer' || r === 'mid layer' || r === 'mid-layer' ||
    r === 'outer_layer' || r === 'outer layer' || r === 'outer layer / shell' ||
    r === 'shell' || r === 'shell_layer'
  ) return 'outerwear';
  if (r === 'dress' || r === 'full_body' || r === 'one_piece') return 'dress';
  if (r === 'bottom' || r === 'pants' || r === 'skirt' || r === 'shorts') return 'bottom';
  if (r === 'top' || r === 'shirt' || r === 'base_layer' || r === 'base layer' || r === 'base-layer') return 'top';
  if (r === 'shoes' || r === 'footwear') return 'shoes';
  if (r === 'gloves' || r === 'glove' || r === 'mittens' || r === 'mitten') return 'gloves';
  if (r === 'watch' || r === 'wristwatch') return 'watch';
  if (r === 'necktie' || r === 'tie' || r === 'necklace' || r === 'scarf') return 'necktie';
  if (r === 'headwear' || r === 'hat' || r === 'hijab') return 'headwear';
  if (r === 'glasses') return 'glasses';
  if (r === 'belt') return 'belt';
  if (r === 'bag') return 'bag';

  // 1b. Specific Accessories (Gloves, Headscarf/Headwrap, Wristwatch, Necktie, Belt) checked before general tops/outerwear
  if (isGloveText(text)) {
    return 'gloves';
  }
  if (/(?:^|[^\p{L}\p{N}])(?:hair\s*scarf|head\s*scarf|headscarf|headscarves|head\s*wrap|headwrap|tichel|mitpachat|turban|hijabs?|khimar|shayla|al-?amira|chador|niqab|jilbab|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|מטפחת|כיסוי\s*ראש|טורבן|בנדנה|בנדנות|סרט\s*ראש|סרט\s*זיעה|קשת|טיכל|חיג['’׳]?אב|חג['’׳]?אב|حجاب|خمار|شيلة|طرحة|히잡)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return 'headwear';
  }
  if (/(?:(?:^|[^\p{L}\p{N}])(?:wristwatch|smartwatch|watch|watches|timepiece|bracelet|bracelets|bangle|montre|uhr|reloj|orologio|שעון\s*יד|שעון|צמיד|ساعة|часы)(?=$|[^\p{L}\p{N}])|手表|腕表|腕時計|시계|손목시계)/iu.test(text)) {
    return 'watch';
  }
  if (/(?:(?:^|[^\p{L}\p{N}])(?:necktie|bow\s*tie|bowtie|cravat|necklace|pendant|choker|neck\s*scarf|scarf|scarves|shawl|stole|pashmina|cravate|collier|krawatte|halskette|corbata|collar|cravatta|collana|écharpe|echarpe|bufanda|schal|sciarpa|tie(?!\s*(?:dye|front|waist|belt|up|shoe))|עניבה|עניבת|פפיון|שרשרת|צעיף|צעיפים|שאל|ושאל|ربطة\s*عنق|قلادة|وشاح|галстук|ожерелье|шарф)(?=$|[^\p{L}\p{N}])|领带|项链|围巾|ネクタイ|ネックレス|マフラー|넥타이|목걸이|스카프|목도리)/iu.test(text)) {
    return 'necktie';
  }
  const hasCoreClothingKeywords = /(?:^|[^\p{L}\p{N}])(?:outerwear|jacket|jackets|coat|coats|blazer|blazers|cardigan|parka|overcoat|trench|windbreaker|bomber|shrug|bolero|dress|dresses|gown|jumpsuit|romper|pants|jeans|trousers|shorts|skirt|skirts|leggings|top|tops|shirt|shirts|blouse|sweater|hoodie|tee|tees|hat|cap|headwear|beanie|bandana|bandanna|headband|sweatband|[הו]?(?:מעיל|ז['’]קט|ג['’]קט|בלייזר|עליונית|קרדיגן|שמלה|שמלת|מכנסיים|מכנס|חצאית|שורטס|חולצה|חולצת|כובע|קורטה|כורטה|קורטי|טוניקה))(?=$|[^\p{L}\p{N}])/iu.test(text);
  if (/(?:(?:^|[^\p{L}\p{N}])(?:belts?|cinturón|cinturon|ceinture|gürtel|guertel|cintura|cinto|riem|[הו]?(?:חגורה|חגורות|חגורת)|חגור|حزام|пояс|ремень)(?=$|[^\p{L}\p{N}])|腰带|皮带|ベルト|बेल्ट|벨트|허리띠)/iu.test(text) && !hasCoreClothingKeywords) {
    return 'belt';
  }

  // 2. Multi-lingual Outerwear (checked BEFORE general tops/bottoms)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:outerwear|mid\s*layer|outer\s*layer|shell\s*layer|jackets?|coats?|blazers?|cardigans?|parkas?|overcoats?|trench|windbreakers?|bombers?|shrugs?|boleros?|ropa de abrigo|cazadora|chaleco|capa\s*intermedia|capa\s*exterior|vêtements?\s*d['’]extérieur|couche\s*intermédiaire|couche\s*externe|veste|manteau|gilet|outdoor-bekleidung|oberbekleidung|zwischenschicht|außenschicht|jacke|mantel|weste|capispalla|strato\s*intermedio|strato\s*esterno|giacca|cappotto|casacos e jaquetas|camada\s*intermediária|camada\s*externa|agasalho|jaqueta|casaco|cardigã|buitenmode|tussenlaag|buitenlaag|[הו]?(?:מעיל|ז['’]קט|ג['’]קט|בלייזר|עליונית|קרדיגן|שכבת\s*ביניים|שכבה\s*חיצונית|מעטפת)|וסט|ملابس\s*خارجية|طبقة\s*متوسطة|طبقة\s*خارجية|معطف|سترة|جاكيت|بليزر|كارديجان|верхняя\s*одежда|средний\s*слой|внешний\s*слой|куртка|пальто|пиджак|блейзер|кардиган)(?=$|[^\p{L}\p{N}])|外套|大衣|夹克|西装|开衫|中间层|外层|アウター|コート|ブレザー|カーディガン|ミッドレイヤー|アウターレイヤー|आउटरवियर|जैकेट|कोट|ब्लेज़र|मध्य\s*परत|बाहरी\s*परत|아우터|재킷|코트|블레이저|가디건)/iu.test(text)) {
    return 'outerwear';
  }

  // 3. Multi-lingual Dress & Full Body (including cultural attire)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:dress|dresses|gown|gowns|jumpsuits?|rompers?|overalls?|one_piece|full_body|abaya|kaftan|caftan|thobe|achkan|saree|sari|lehenga|anarkali|kurti|kimono|hanbok|kurta\s+set|cuerpo entero|vestido|mono|corps entier|robe|combinaison|ganzkörper|kleid|completi e abiti|abito|tuta|corpo inteiro|macacão|volledig lichaam|jurk|שמלה|שמלת|שמלות|אוברול|סרבל|חלוק|גלבייה|גלביה|חלק\s*שלם|עבאיה|כפתן|סארי|להנגה|שרוואני|סט\s+קורטה|תוב|قطعة\s*كاملة|فستان|جمبسوت|عباية|قفطان|ثوب|جلابية|полный\s*образ|плать[ея]|комбинезон)(?=$|[^\p{L}\p{N}])|连体|套装|连衣裙|裙装|ワンピース|ドレス|オールインワン|फुल बॉडी|साड़ी|लहंगा|드레스|원피스|점프수트)/iu.test(text) && !/(?:^|[^\p{L}\p{N}])dress\s+(?:shirt|shirts|pants|trousers|shoes|socks|watch)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return 'dress';
  }

  // 4. Multi-lingual Bottoms (pants, jeans, skirts, shorts, leggings)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:bottom|bottoms|pants|jeans|trousers|shorts|skirts?|leggings|sweatpants|joggers|slacks|chinos?|inferior|parte inferior|pantalón|pantalones|falda|vaqueros|bas|pantalon|jupe|jean|unterteil|unterschicht|hose|rock|pantaloni|gonna|partes de baixo|calça|calças|saia|onderkleding|(?:hot|booty|board|cargo|denim|chino|khaki|athletic|running|bermuda)\s+short|[הו]?(?:חלק\s*תחתון|תחתון|מכנסיים|מכנסי|מכנס|חצאית|חצאיות|ג['’]ינס|שורטס|טייץ|דגמ["״]ח|ברמודה)|قطعة\s*سفلية|الطبقة\s*السفلية|بنطال|بنطلون|تنورة|شورت|جينز|низ|брюки|штаны|юбка|шорты|джинсы)(?=$|[^\p{L}\p{N}])|下装|下层|裤子|长裤|短裤|裙子|半身裙|牛仔裤|ボトムス|ズボン|スカート|बॉटम्स|पतलून|पेंट|सलवार|पायजामा|जींस|하의|바지|팬츠|청바지|스커트|치마|반바지)/iu.test(text)) {
    return 'bottom';
  }

  // 5. Multi-lingual Tops (base layers, shirts, blouses, sweaters, hoodies, tees, polos, tanks, camisoles, knitwear)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:tops?|base\s*layer|shirts?|blouses?|sweaters?|hoodies?|tees?|t-shirts?|polos?|tanks?|crop|sweatshirts?|pullovers?|camisoles?|tunic|kurta|superior|parte superior|capa\s*base|camisa|blusa|suéter|sueter|camiseta|haut|couche\s*de\s*base|chemise|chemisier|oberteil|oberschicht|basisschicht|hemd|bluse|maglia|strato\s*base|camicia|camicetta|maglione|partes de cima|camada\s*base|bovenkleding|basislaag|pull(?!\s*-?\s*on(?=$|[^\p{L}\p{N}]))|[הו]?(?:חלק\s*עליון|שכבת\s*בסיס|חולצה|חולצת|חולצות|בלוזה|סוודר|סוודרים|סווטשירט|קפוצ['’]ון|גופייה|גופיה|גופיות|עליון|טוניקה|קורטה|כורטה|קורטי)|قطعة\s*علوية|الطبقة\s*العلوية|طبقة\s*أساسية|قميص|بلوزة|كنزة|سويتر|توب|верх|базовый\s*слой|рубашка|блузка|свитер|футболка|топ|джемпер|толстовка|худи)(?=$|[^\p{L}\p{N}])|上装|顶层|基础层|上衣|衬衫|卫衣|毛衣|t恤|トップス|ベースレイヤー|シャツ|ブラウス|セーター|टॉप्स|टॉप|आधार\s*परत|कुर्ता|शर्ट|ब्लाउज|टी-शर्ट|स्वेटर|상의|셔츠|블라우스|티셔츠|스웨터|니트|후드)/iu.test(text)) {
    return 'top';
  }

  // 6. Multi-lingual Footwear / Shoes
  if (/(?:(?:^|[^\p{L}\p{N}])(?:shoes?|footwear|sneakers?|boots?|sandals?|loafers?|heels?|flats?|slippers?|pumps?|clogs?|espadrilles?|calzado|zapatos|botas|sandalias|zapatillas|chaussures?|bottes|schuhwerk|schuhe|stiefel|scarpe|calzature|stivali|calçados|sapatos|schoenen|[הו]?(?:הנעלה|נעליים|נעלי|מגפיים|מגפי|סנדלים|מוקסינים|עקבים|קבקבים)|أحذية|حذاء|صندل|جزمة|обувь|ботинки|туфли|кроссовки|сапоги|сандалии)(?=$|[^\p{L}\p{N}])|鞋履|鞋子|运动鞋|靴子|凉鞋|シューズ|靴|スニーカー|ブーツ|サンダル|जूते|सैंडल|चप्पल|신발|구두|스니커즈|부츠|샌들)/iu.test(text)) {
    return 'shoes';
  }

  // 7. Multi-lingual Headwear
  if (/(?:(?:^|[^\p{L}\p{N}])(?:hats?|caps?|headwear|beanies?|berets?|turbans?|hijabs?|fedoras?|panamas?|sombreros?|bonnets?|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|visors?|snapbacks?|skullcaps?|kippahs?|yarmulkes?|gorros?|chapeaux|chapeau|kopfbedeckung|mütze|hut|copricapo|cappello|chapéus|chapéu|hoofddeksels|hoed|pet|[הו]?(?:כובע|מצחייה|כיפה|ברט|בנדנה|בנדנות|סרט\s*ראש|סרט\s*זיעה|קשת|כיסויי?\s*ראש|מטפחת|טורבן)|أغطية\s*الرأس|غطاء\s*رأس|قبعة|головной\s*убор|шапка|шляпа|кепка)(?=$|[^\p{L}\p{N}])|头饰|帽子|キャップ|हेडवियर|टोपी|모자|캡|비니)/iu.test(text)) {
    return 'headwear';
  }

  // 8. Multi-lingual Glasses
  if (/(?:(?:^|[^\p{L}\p{N}])(?:glasses|sunglasses|eyewear|spectacles|anteojos|gafas|lunettes|gläser|brille|occhiali|copos|óculos|bril|[הו]?משקפ(?:יים|י)?|نظارات|очки)(?=$|[^\p{L}\p{N}])|眼镜|墨镜|眼鏡|サングラス|चश्मा|안경|선글라스)/iu.test(text)) {
    return 'glasses';
  }

  // 9. Multi-lingual Belt
  if (/(?:(?:^|[^\p{L}\p{N}])(?:belts?|cinturón|cinturon|ceinture|gürtel|guertel|cintura|cinto|riem|[הו]?(?:חגורה|חגורות|חגורת)|חגור|حزام|пояс|ремень)(?=$|[^\p{L}\p{N}])|腰带|皮带|ベルト|बेल्ट|벨트|허리띠)/iu.test(text)) {
    return 'belt';
  }

  // 10. Multi-lingual Bag / Purse
  if (/(?:(?:^|[^\p{L}\p{N}])(?:bags?|purses?|totes?|backpacks?|handbags?|clutches?|satchels?|crossbody|bolso|mochila|sac|tasche|borsa|bolsa|tas|[הו]?(?:תיק|ארנק|תיק\s*יד|תרמיל)|حقيبة|شنطة|сумка|рюкзак)(?=$|[^\p{L}\p{N}])|包|手袋|背包|バッグ|鞄|बैग|पर्स|가방|핸드백|백팩)/iu.test(text)) {
    return 'bag';
  }

  if (/(?:^|[^\p{L}\p{N}])jersey(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return 'top';
  }

  return 'accessory';
}

/**
 * Classifies how front-to-back fabric synthesis should treat pattern, wash, and material attributes.
 */
export function resolveBackSynthesisProfile({ garmentText = '', rawSlot = 'top', patternLabel = '' } = {}) {
  const cleanPattern = String(patternLabel || '').toLowerCase().trim();
  const isExplicitMotif =
    (Boolean(cleanPattern) && !/^(solid|plain|textured|woven|matte|twill|wool|heather|melange|—|-|none|חלק|אחיד)$/i.test(cleanPattern)) ||
    /(?:^|[^\p{L}\p{N}])(?:striped?|plaid|check(?:ed|ered)?|gingham|tartan|floral|polka|dots?|leopard|zebra|camo(?:uflage)?|paisley|houndstooth|herringbone|argyle|tie[- ]?dye|ombre|gradient|marbled|jacquard|פסים|משובץ|משבצות|פרחוני|מנוקד|נקודות|מנומר|הסוואה|אומברה)(?=$|[^\p{L}\p{N}])/iu.test(garmentText);

  const isDenimOrWashed =
    /(?:^|[^\p{L}\p{N}])(?:denim|jeans?|chambray|washed|stonewash|acid[- ]?wash|distressed|whisker(?:ed)?|tie[- ]?dye|ombre|ג['’׳]?ינס|דנים|שטיפה|משופשף|אומברה)(?=$|[^\p{L}\p{N}])/iu.test(garmentText);

  // Repeating patterns and denim/washed fabrics preserve their surface variation on the back;
  // plain suiting/wool/linen/cotton/blend coats and blazers remain eligible for solid-cloth cleanup
  // so front lapels, buttons, and pocket flaps never leak onto the back.
  let mode = 'auto';
  if (rawSlot === 'bottom' && (isDenimOrWashed || isExplicitMotif)) mode = 'wash_bottom';
  else if (isDenimOrWashed) mode = 'wash_garment';
  else if (isExplicitMotif) mode = 'pattern';

  return {
    mode,
    rawSlot,
    isExplicitPattern: isExplicitMotif,
    isExplicitMotif,
    isWashedMaterial: isDenimOrWashed,
    preserveSurface: Boolean(isExplicitMotif || isDenimOrWashed),
  };
}

/**
 * Detects sleeve style and relative arm-coverage factor (0.0 = sleeveless, 1.0 = wrist)
 * using garment taxonomy, multilingual name/description tokens, slot role, and silhouette aspect ratio.
 */
export function detectSleeveStyle({ garmentText = '', rawSlot = '', aspect = 1.0, garment = null } = {}) {
  const gaSleeve = garment?.garment_anatomy?.sleeve_length || garment?.rawItem?.garment_anatomy?.sleeve_length;
  if (gaSleeve === 'sleeveless') return { type: 'sleeveless', factor: 0.0 };
  if (gaSleeve === 'cap') return { type: 'cap', factor: 0.18 };
  if (gaSleeve === 'short') return { type: 'short', factor: 0.50 };
  if (gaSleeve === 'elbow' || gaSleeve === 'three_quarter') return { type: 'three_quarter', factor: 0.65 };
  if (gaSleeve === 'long') return { type: 'long', factor: 1.0 };

  const text = (garmentText || '').toLowerCase();

  // 1. Explicit sleeveless keywords (highest precedence)
  const isExplicitSleeveless =
    text.includes('sleeveless') ||
    text.includes('tank') ||
    text.includes('vest') ||
    text.includes('tube') ||
    text.includes('camisole') ||
    text.includes('halter') ||
    text.includes('strapless') ||
    text.includes('corset') ||
    text.includes('bustier') ||
    text.includes('bandeau') ||
    text.includes('sweetheart') ||
    text.includes('גופי') ||
    text.includes('גופיה') ||
    text.includes('גופייה') ||
    text.includes('גופית') ||
    text.includes('וסט') ||
    text.includes('סטרפלס') ||
    text.includes('קורסט') ||
    text.includes('מחוך') ||
    text.includes('בוסטייה') ||
    text.includes('בנדו') ||
    text.includes('טיוב') ||
    text.includes('ללא שרוולים') ||
    text.includes('sin mangas') ||
    text.includes('sans manches') ||
    text.includes('ärmellos') ||
    text.includes('بدון أكمام');

  if (isExplicitSleeveless) {
    return { type: 'sleeveless', factor: 0.0 };
  }

  // 1b. Explicit short sleeve / T-shirt / polo keywords (prioritize before generic shirt)
  const isExplicitShort =
    text.includes('t-shirt') ||
    text.includes('tshirt') ||
    text.includes('t shirt') ||
    text.includes('tee') ||
    text.includes('polo') ||
    text.includes('short sleeve') ||
    text.includes('short-sleeve') ||
    text.includes('short_sleeve') ||
    text.includes('חולצת טריקו') ||
    text.includes('חולצת טי') ||
    text.includes('טישרט') ||
    text.includes('שרוול קצר') ||
    text.includes('שרוולים קצרים') ||
    text.includes('חולצה קצרה') ||
    text.includes('manga corta') ||
    text.includes('manches courtes') ||
    text.includes('kurzarm') ||
    text.includes('نصف كم') ||
    text.includes('أكمام قصيرة');

  const hasExplicitLongTokens =
    text.includes('long sleeve') ||
    text.includes('long-sleeve') ||
    text.includes('long_sleeve') ||
    text.includes('long-sleeved') ||
    text.includes('long sleeved') ||
    text.includes('long_sleeved') ||
    text.includes('longsleeve') ||
    text.includes('שרוול ארוך') ||
    text.includes('שרוולים ארוכים') ||
    text.includes('manga larga') ||
    text.includes('manches longues') ||
    text.includes('langarm') ||
    text.includes('كم طويل');

  if (isExplicitShort && !hasExplicitLongTokens) {
    return { type: 'short', factor: 0.50 };
  }

  // 2. Long sleeve keywords / Outerwear / Knitwear (higher precedence than generic category keywords)
  const isExplicitLong =
    rawSlot === 'outerwear' ||
    hasExplicitLongTokens ||
    hasUnicodeTerm(text, RE_KURTA_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_ROBE_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_SLEEVED_CULTURAL_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_TUNIC_CUT) ||
    text.includes('sweater') ||
    text.includes('pullover') ||
    text.includes('cardigan') ||
    text.includes('blazer') ||
    text.includes('coat') ||
    text.includes('jacket') ||
    text.includes('hoodie') ||
    text.includes('sweatshirt') ||
    text.includes('kurta') ||
    text.includes('sherwani') ||
    text.includes('achkan') ||
    text.includes('robe') ||
    text.includes('bathrobe') ||
    text.includes('dressing gown') ||
    text.includes('kimono') ||
    text.includes('kaftan') ||
    text.includes('caftan') ||
    text.includes('thobe') ||
    text.includes('galabiya') ||
    text.includes('abaya') ||
    text.includes('tunic') ||
    text.includes('kurti') ||
    text.includes('קורטה') ||
    text.includes('כורטה') ||
    text.includes('חלוק') ||
    text.includes('קימונו') ||
    text.includes('כפתן') ||
    text.includes('עבאיה') ||
    text.includes('טוניקה') ||
    text.includes('كورتا') ||
    text.includes('قفطان') ||
    text.includes('عباية') ||
    (!text.includes('short') && !text.includes('polo') && !text.includes('פולו') && !text.includes('קצר') && !text.includes('cort') && !text.includes('kurz') && (
      text.includes('button-down') ||
      text.includes('button down') ||
      text.includes('button-up') ||
      text.includes('button up') ||
      text.includes('oxford') ||
      text.includes('blouse') ||
      text.includes('מכופתרת') ||
      text.includes('חולצה מכופתרת') ||
      text.includes('חולצה אלגנטית')
    )) ||
    text.includes('סוודר') ||
    text.includes('בלייזר') ||
    text.includes("ג'קט") ||
    text.includes("ז'קט") ||
    text.includes('מעיל') ||
    text.includes('קרדיגן') ||
    text.includes("קפוצ'ון") ||
    text.includes('שרוול ארוך') ||
    text.includes('שרוולים ארוכים') ||
    text.includes('manga larga') ||
    text.includes('manches longues') ||
    text.includes('langarm') ||
    text.includes('كم طويل');

  if (isExplicitLong) {
    return { type: 'long', factor: 1.0 };
  }

  // 3. Three-quarter sleeve keywords
  const isThreeQuarter =
    text.includes('3/4') ||
    text.includes('three-quarter') ||
    text.includes('three quarter') ||
    text.includes('שרוול 3/4') ||
    text.includes('שרוול שלושת רבעי');

  if (isThreeQuarter) {
    return { type: 'three_quarter', factor: 0.65 };
  }

  // 4. Cap sleeve keywords
  const isCapSleeve =
    text.includes('cap sleeve') ||
    text.includes('cap-sleeve') ||
    text.includes('שרוול כנף') ||
    text.includes('שרוול קפון');

  if (isCapSleeve) {
    return { type: 'cap', factor: 0.18 };
  }

  // 5. Short sleeve / T-shirt / polo keywords
  const isShortSleeve =
    text.includes('t-shirt') ||
    text.includes('tshirt') ||
    text.includes('t shirt') ||
    text.includes('tee') ||
    text.includes('polo') ||
    text.includes('short sleeve') ||
    text.includes('short-sleeve') ||
    text.includes('short_sleeve') ||
    text.includes('חולצת טריקו') ||
    text.includes('חולצת טי') ||
    text.includes('טישרט') ||
    text.includes('שרוול קצר') ||
    text.includes('שרוולים קצרים') ||
    text.includes('חולצה קצרה') ||
    text.includes('manga corta') ||
    text.includes('manches courtes') ||
    text.includes('kurzarm') ||
    text.includes('نصف كم') ||
    text.includes('أكمام قصيرة');

  if (isShortSleeve) {
    return { type: 'short', factor: 0.50 };
  }

  // 6. Silhouette aspect ratio fallback
  if (aspect < 0.78) {
    return { type: 'sleeveless', factor: 0.0 };
  } else if (aspect < 1.20) {
    return { type: 'short', factor: 0.50 };
  } else {
    return { type: 'long', factor: 1.0 };
  }
}

// ─── Neckline & Collar Style Resolution ───

/**
 * Detects neckline / collar style from garment text, attributes, and slot.
 * Supported types:
 *  - 'strapless': Strapless, tube, corset, bustier, sweetheart, bandeau
 *  - 'v_neck': V-neck, plunging neck
 *  - 'scoop': Scoop neck, low round neck, U-neck
 *  - 'square': Square neck
 *  - 'boat_neck': Boatneck, off-shoulder, bateau, bardot
 *  - 'halter': Halter neck
 *  - 'high_neck': Turtleneck, mock neck, funnel neck, roll neck
 *  - 'collared': Collared shirt, button-down, polo, mandarin
 *  - 'crew_neck': Round crew neck
 *  - 'standard': Default
 */
export function detectNecklineStyle({ garmentText = '', garment = null } = {}) {
  const gaNeck = garment?.garment_anatomy?.neckline || garment?.rawItem?.garment_anatomy?.neckline;
  if (gaNeck) {
    const neckMap = {
      crew: 'crew_neck',
      v_neck: 'v_neck',
      open_lapel: 'v_neck',
      scoop: 'scoop',
      square: 'square',
      collar: 'collared',
      mandarin: 'collared',
      turtleneck: 'high_neck',
      strapless: 'strapless',
      sweetheart: 'strapless',
      halter: 'halter',
      one_shoulder: 'one_shoulder',
    };
    if (neckMap[gaNeck]) return neckMap[gaNeck];
  }
  const metaText = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${metaText} ${garment?.neckline || ''}`.toLowerCase();
  return detectNecklineStyleFromText(text, garmentText);
}


// ─── 3D Parametric Body-Wrapping Geometry Builders ───

/**
 * Complete 9-Layer Collision Protocol Radial Offsets (in meters):
 *  - Layer 0 (Avatar Body): 0.000m
 *  - Layer 1 (Undergarments / Base Tops / Socks): +0.003m (3mm)
 *  - Layer 2 (Footwear - Low Shoes / Sneakers): +0.004m (4mm)
 *  - Layer 3 (Bottoms - Trousers / Jeans / Skirts): +0.007m (7mm)
 *  - Layer 4 (Mid-Layers - Sweaters / Untucked Shirts): +0.010m (10mm)
 *  - Layer 5 (Waist Accessories - Belts / Sashes): +0.011m (11mm; +0.002m over active bottom)
 *  - Layer 6 (Footwear - Mid & High-Shaft Boots): +0.013m (13mm above legs/bottoms)
 *  - Layer 7 (Outerwear - Cardigans / Jackets / Coats): +0.016m (16mm)
 *  - Layer 8 (Outer Accessories - Scarves / Shawls / Crossbody Straps): +0.019m (19mm)
 */
export const LAYER_COLLISION_OFFSETS = Object.freeze({
  avatar_body: 0.000,
  undergarment: 0.003,
  base_top: 0.003,
  socks: 0.003,
  low_shoes: 0.004,
  bottom: 0.007,
  mid_layer: 0.010,
  belt: 0.011,
  belt_over_bottom: 0.002,
  boots: 0.013,
  outerwear: 0.016,
  outer_coat: 0.025,
  outer_accessory: 0.019,
  bag_strap_delta: 0.003,
});

/**
 * Extracts taxonomy & title identity fields without free-text `caption` prose
 * so styling tips like "pairs with jackets or jeans" never override garment slot.
 */
export function resolveGarmentIdentityText(garment) {
  if (!garment) return '';
  const raw = garment.rawItem || {};
  return [
    garment.sub_category,
    garment.subcategory,
    garment.item_type,
    garment.itemType,
    garment.title,
    garment.name,
    raw.sub_category,
    raw.subcategory,
    raw.item_type,
    raw.itemType,
    raw.title,
    raw.name,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();
}

/**
 * Resolves the canonical 3D slot from taxonomy identity fields, falling back to
 * full metadata/caption only when identity fields alone remain generic ('accessory').
 */
export function resolveGarmentSlot(garment, explicitSlot = '') {
  if (!garment || typeof garment !== 'object') {
    return normalizeGarmentRole(explicitSlot, '', '');
  }
  const raw = garment.rawItem || {};
  const category = garment.category || raw.category || '';
  const slotArg = explicitSlot || garment.slot || category || '';
  const identityText = resolveGarmentIdentityText(garment);
  const resolved = normalizeGarmentRole(slotArg, category, identityText);
  if (resolved && resolved !== 'accessory') {
    return resolved;
  }
  const metaText = resolveGarmentMetadataText(garment);
  return metaText && metaText !== identityText.toLowerCase()
    ? normalizeGarmentRole(slotArg, category, metaText)
    : resolved;
}

/**
 * Extracts comprehensive metadata text from a garment and its rawItem so cut,
 * silhouette, length, sleeves, and material properties are always considered.
 */
export function resolveGarmentMetadataText(garment) {
  if (!garment) return '';
  const raw = garment.rawItem || {};
  const listStr = (val) => (Array.isArray(val) ? val.join(' ') : val);
  return [
    garment.sub_category,
    garment.subcategory,
    garment.item_type,
    garment.itemType,
    garment.name,
    garment.title,
    garment.category,
    garment.caption,
    garment.description,
    garment.material,
    garment.fabric,
    listStr(garment.fabric_materials),
    garment.pattern,
    garment.color,
    garment.primary_color,
    listStr(garment.colors),
    garment.fit,
    garment.cut,
    garment.length,
    garment.sleeve_length,
    garment.neckline,
    raw.sub_category,
    raw.subcategory,
    raw.item_type,
    raw.itemType,
    raw.name,
    raw.title,
    raw.category,
    raw.caption,
    raw.description,
    raw.material,
    raw.fabric,
    listStr(raw.fabric_materials),
    raw.pattern,
    raw.color,
    raw.primary_color,
    listStr(raw.colors),
    raw.fit,
    raw.cut,
    raw.length,
    raw.sleeve_length,
    raw.neckline,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/**
 * Resolves consistent PBR material surface attributes (roughness, metalness, envMapIntensity)
 * from the garment metadata so fabric sheen and texture match across all 3D views.
 */
export function resolveMaterialPBRProps(garmentText = '', rawSlot = 'top') {
  const has = (...words) => words.some((w) => garmentText.includes(w));
  if (rawSlot === 'watch' || has('gold', 'silver', 'metallic', 'metal', 'stainless', 'זהב', 'כסף', 'מתכת')) {
    return { roughness: 0.25, metalness: 0.72, envMapIntensity: 1.35 };
  }
  if (has('patent', 'latex', 'vinyl', 'לקה', 'ויניל')) {
    return { roughness: 0.18, metalness: 0.15, envMapIntensity: 1.3 };
  }
  if (has('leather', 'faux leather', 'suede', 'עור', 'זמש')) {
    return { roughness: 0.42, metalness: 0.08, envMapIntensity: 1.05 };
  }
  if (has('silk', 'satin', 'velvet', 'chiffon', 'organza', 'משי', 'סאטן', 'קטיפה', 'שיפון') || rawSlot === 'necktie') {
    return { roughness: 0.38, metalness: 0.06, envMapIntensity: 1.0 };
  }
  if (has('denim', 'jeans', 'canvas', 'corduroy', 'ג׳ינס', "ג'ינס", 'דנים', 'קורדורוי')) {
    return { roughness: 0.86, metalness: 0.01, envMapIntensity: 0.55 };
  }
  if (has('wool', 'knit', 'cashmere', 'fleece', 'sweater', 'צמר', 'סריג', 'קשמיר', 'פליז')) {
    return { roughness: 0.88, metalness: 0.01, envMapIntensity: 0.50 };
  }
  if (rawSlot === 'shoes' && has('sneaker', 'trainer', 'running', 'canvas', 'mesh', 'knit', 'סניקרס', 'התעמלות', 'ריצה')) {
    return { roughness: 0.72, metalness: 0.02, envMapIntensity: 0.65 };
  }
  if (rawSlot === 'shoes' || rawSlot === 'belt' || rawSlot === 'bag') {
    return { roughness: 0.48, metalness: 0.04, envMapIntensity: 0.85 };
  }
  if (rawSlot === 'headwear') {
    return { roughness: 0.86, metalness: 0.01, envMapIntensity: 0.48 };
  }
  return { roughness: 0.76, metalness: 0.02, envMapIntensity: 0.72 };
}

const RE_OUTERWEAR_MIDLAYER_WORDS =
  /(?:(?:^|[^\p{L}\p{N}])(?:hoodies?|sweatshirts?|sweaters?|cardigans?|fleeces?|pullovers?|knitwear|knit|vests?|waistcoats?|gilets?|קפוצ['׳]?ון|קפוצ['׳]?ונים|סוודר|סוודרים|סווטשירט|קרדיגן|פליז|וסט|ווסט|هودي|كنزة|sudadera|suéter|felpa|maglione|худи|толстовка|свитер|हुडी|स्वेटर)(?=$|[^\p{L}\p{N}])|卫衣|毛衣|パーカー|セーター)/iu;

const RE_OUTERWEAR_COAT_SHELL_WORDS =
  /(?:rain\s*coat|rain\s*jacket|rainproof|waterproof|water[-\s]?resistant|softshell|hardshell|gore[-\s]?tex|overcoat|trench|parka|anorak|windbreaker|puffer|coat|jacket|blazer|מעיל|ז['׳]?קט|ג['׳]?קט|בלייזר|معطف|جاكيت|impermeable|chubasquero|gabardina|abrigo|chaqueta|imperméable|manteau|veste|doudoune|regenjacke|regenmantel|mantel|jacke|impermeabile|cappotto|giacca|piumino|impermeável|casaco|jaqueta|regenjas|winterjas|дождевик|ветровка|плащ|куртка|пальто|пуховик|雨衣|冲锋衣|风衣|大衣|羽绒服|夹克|レインコート|レインジャケット|コート|ジャケット|रेनकोट|कोट|जैकेट)/i;

export function isOuterwearMidLayer(garmentText = '') {
  return RE_OUTERWEAR_MIDLAYER_WORDS.test(String(garmentText || ''));
}

export function isOuterwearCoatShell(garmentText = '') {
  return RE_OUTERWEAR_COAT_SHELL_WORDS.test(String(garmentText || ''));
}

/**
 * Returns the physical layering renderOrder for each garment slot per SKILL.md:
 *  - Tucked Base Tops: 5
 *  - Bottoms (Trousers / Jeans / Skirts): 7
 *  - Untucked Tops / Corsets / Mid-Layers: 8
 *  - Dresses: 9
 *  - Necktie (under belt/vest/outerwear): 10
 *  - Waist Accessories (Belts / Sashes): 11
 *  - Outerwear Mid-Layers (Hoodies / Cardigans / Vests): 12, Outer Coat Shells: 12.5
 *  - Footwear (Low Shoes 13, Boots 14)
 *  - Outer Accessories (Scarves / Shawls / Bags / Headwear / Glasses / Watch / Gloves): 16
 */
export function resolveGarmentRenderOrder(rawSlot, garmentText = '', isTucked = false) {
  switch (rawSlot) {
    case 'top':
      return isTucked ? 5 : 8;
    case 'bottom':
      return 7;
    case 'dress':
      return 9;
    case 'necktie':
      return /(?:scarf|shawl|wrap|stole|pashmina|צעיף|שאל|מטפחת)/i.test(garmentText) ? 16 : 10;
    case 'belt':
      return 11;
    case 'outerwear':
      return (isOuterwearCoatShell(garmentText) && !isOuterwearMidLayer(garmentText)) ? 12.5 : 12;
    case 'shoes':
      return /(?:boot|chelsea|מגפיים|מגפי)/i.test(garmentText) ? 14 : 13;
    case 'scarf':
    case 'watch':
    case 'glasses':
    case 'headwear':
    case 'gloves':
    case 'bag':
    case 'accessory':
      return 16;
    default:
      return 10;
  }
}

/**
 * Resolves realistic physical fabric thickness in meters (0.2 mm to 3.0 mm = 0.0002m to 0.0030m).
 * Overlaid tops (sweaters, sweatshirts, hoodies, cardigans) and outerwear (jackets, coats, blazers)
 * are thicker (2.2 mm - 3.0 mm), while skirts, trousers, shirts, and silk blouses are 0.4 mm - 1.8 mm.
 */
export function resolveFabricThickness(fullText = '', rawSlot = 'top', isSkirt = false) {
  const has = (...words) => words.some((w) => fullText.includes(w));
  if (rawSlot === 'outerwear' || has('coat', 'overcoat', 'trench', 'parka', 'puffer', 'blazer', 'jacket', 'מעיל', "ז'קט", 'בלייזר')) {
    return has('heavy', 'puffer', 'winter', 'wool', 'fur', 'פוך', 'צמר') ? 0.0030 : 0.0027;
  }
  if (has('sweater', 'sweatshirt', 'hoodie', 'cardigan', 'fleece', 'knit', 'jumper', 'pullover', 'סוודר', 'סווטשירט', "קפוצ'ון", 'קרדיגן', 'סריג', 'פליז')) {
    return 0.0024;
  }
  if (rawSlot === 'bottom') {
    if (isSkirt) {
      if (has('silk', 'satin', 'chiffon', 'שיפון', 'משי', 'סאטן')) return 0.0008;
      return 0.0016; // <= 2.0 mm on the waistline
    }
    if (has('denim', 'jeans', 'cargo', 'corduroy', "ג'ינס", 'דגמ"ח')) return 0.0018;
    if (has('linen', 'silk', 'פשתן', 'משי')) return 0.0010;
    return 0.0015;
  }
  if (has('silk', 'chiffon', 'satin', 'lace', 'mesh', 'sheer', 'organza', 'משי', 'שיפון', 'סאטן', 'תחרה')) {
    return 0.0005;
  }
  if (has('linen', 'viscose', 'rayon', 'camisole', 'tank', 'גופיה', 'פשתן')) {
    return 0.0008;
  }
  if (rawSlot === 'dress') {
    if (has('velvet', 'knit', 'wool', 'קטיפה', 'סריג')) return 0.0020;
    return 0.0014;
  }
  // Standard T-shirt, polo, button-up shirt, blouse: ~1.2 mm
  return 0.0012;
}

const HOODED_KEYWORDS = [
  'hoodie', 'hooded', 'zip-up hood', 'zip hood', 'pullover hood',
  'קפוצ׳ון', "קפוצ'ון", 'קפוצון', 'עם כובע', 'כובע צמוד', 'סווטשירט קפוצ',
  'capuche', 'kapuze', 'capucha', 'cappuccio', 'капюшон', 'худи',
  '连帽', 'フード', 'パーカー', '후드', 'هودي',
];

const INHERENT_HOODED_OUTERWEAR_KEYWORDS = [
  'parka', 'anorak', 'duffle coat', 'duffel coat',
  'פארקה', 'אנורק', 'מעיל קפוצ',
];

const COAT_OR_JACKET_KEYWORDS = [
  'coat', 'overcoat', 'peacoat', 'parka', 'anorak', 'duster', 'trench',
  'puffer', 'down jacket', 'raincoat', 'windbreaker', 'jacket', 'duffle', 'duffel',
  'מעיל', "ג'קט", "ז'קט", 'ג׳קט', 'ז׳קט', 'פארקה', 'אנורק', 'טרנץ',
  'manteau', 'mantel', 'abrigo',
];

/**
 * Returns true when an upper-body garment carries a hood (hoodie, zip-hoodie,
 * hooded coat, parka, anorak, etc.).
 */
export function isHoodedGarment({
  rawSlot = '',
  garmentText = '',
  slot = '',
  category = '',
} = {}) {
  const effectiveSlot = String(rawSlot || slot || '').toLowerCase().trim();
  if (!effectiveSlot || (effectiveSlot !== 'top' && effectiveSlot !== 'outerwear')) {
    return false;
  }
  const text = `${garmentText} ${category} ${slot} ${rawSlot}`.toLowerCase();
  const has = (words) => words.some((w) => text.includes(w));
  if (has(INHERENT_HOODED_OUTERWEAR_KEYWORDS)) {
    return true;
  }
  if (has(HOODED_KEYWORDS)) {
    return true;
  }
  return has(COAT_OR_JACKET_KEYWORDS) && (text.includes('hood') || text.includes('קפוצ'));
}
