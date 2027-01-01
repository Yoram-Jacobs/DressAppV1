/**
 * Pure multilingual garment slot, headwear/glove, sleeve, neckline,
 * back-synthesis, layer collision, and PBR property classification
 * (Three.js-free, React-free).
 */
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch';
import { detectNecklineStyleFromText, detectExplicitNecklineStyleFromText } from './necklineClassifier';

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
  if (/(?:^|[^\p{L}\p{N}])(?:overcoat|trench|coat|coats|jacket|jackets|blazer|blazers|cardigan|cardigans|parka|parkas|windbreaker|bomber|overshirt|cape|capes|poncho|ponchos|[הו]?(?:מעיל|ז['’׳]קט|ג['’׳]קט|טרנץ['’׳]?|בלייזר|קרדיגן|שכמי[הת]|פונצ['’׳]?ו)|عباءة\s*كاب|كاب|بونشو|capa|manteau\s*cape|umhang|mantella|накидка|пончо|斗篷|披肩外套|ケープ|ポンチョ|케이프|판초|केप|पोंचो)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'outerwear';
  if (/(?:^|[^\p{L}\p{N}])(?:dress|dresses|gown|gowns|dirndl|jumpsuit|jumpsuits|romper|rompers|overalls?|bodysuit|bodysuits|one[-\s]?piece\s+swimsuit|swimsuit|swimsuits|bathing\s+suit|maillot|kaftan|caftan|abaya|anarkali|saree|sari|lehenga|thobe|galabiya|jalabiya|achkan|sherwani|kurta\s+set|[הו]?(?:שמלה|שמלת|אוברול|סרבל|בגד\s*גוף|בגד\s*ים|גלבייה|גלביה|עבאיה|כפתן|סארי|להנגה|שרוואני|סט\s+קורטה)|جمبسوت|رومبر|سالوبيت|بودي\s*سوت|مايوه|ملابس\s*سباحة)(?=$|[^\p{L}\p{N}])/iu.test(text) && !/(?:^|[^\p{L}\p{N}])(?:dress\s+(?:shirt|shirts|pants|trousers|shoes|socks|tights|watch)|swim\s+(?:trunks|shorts|briefs))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'dress';
  if (/(?:^|[^\p{L}\p{N}])(?:bikini\s+top|swim\s+top)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'top';
  if (/(?:^|[^\p{L}\p{N}])(?:bikini\s+bottoms?|swim\s+(?:trunks|shorts|briefs)|board\s*shorts?)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'bottom';
  if (/(?:^|[^\p{L}\p{N}])(?:bikini|bikinis|ביקיני|بيكيني|biquíni|бикини|比基尼|ビキニ|비키니|बिकिनी)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'dress';
  if (/(?:^|[^\p{L}\p{N}])(?:pants|jeans|trousers|chinos?|cargo|shorts|skirt|skirts|leggings|tights|pantyhose|stockings?|joggers|slacks|sweatpants|[הו]?(?:מכנס(?:יים|י)?|ג['’]ינס|חצאית|חצאיות|שורטס|טייץ|גרביונ(?:ים)?)|كولون|جوارب\s*طويلة|collants?|strumpfhose|collant|meia-?calça|panty|колготки|裤袜|连裤袜|丝袜|タイツ|パンスト|타이츠|스타킹|टाइट्स)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'bottom';
  if (/(?:^|[^\p{L}\p{N}])(?:t-?shirts?|tees?|shirt|shirts|blouse|blouses|sweater|sweaters|hoodie|hoodies|sweatshirt|sweatshirts|pullover|pullovers|polo|tank|camisole|bralettes?|bra\s*tops?|sports?\s*bras?|kurta|kurti|tunic|[הו]?(?:חולצ(?:ה|ת|ות)?|סוודר(?:ים)?|גופי(?:ה|יה|ית|יות)|ברלט|גוזי(?:ה|יה)|קורטה|כורטה|קורטי|טוניקה))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'top';
  if (/(?:^|[^\p{L}\p{N}])(?:shoes?|footwear|sneakers?|boots?|sandals?|loafers?|heels?|flats?(?!\s*(?:cap|hat|brim|crown|front|lay|knit))|[הו]?(?:הנעלה|נעליים|נעלי|מגפיים|מגפי|מגפונים|סנדלים))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'shoes';
  if (/(?:^|[^\p{L}\p{N}])(?:socks?|ankle\s*socks?|crew\s*socks?|knee\s*socks?|no-?show\s*socks?|footies|[הו]?(?:גרביים|גרבי|גרב)|جورب|جوارب|calcetines?|chaussettes?|socken|calzini|calze|meias?|sokken|носки|袜子|短袜|长袜|靴下|ソックス|양말|मोज़े|मोजे)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'accessory';
  if (/(?:^|[^\p{L}\p{N}])(?:earrings?|studs?|hoops?(?:\s+earrings?)?|drop\s+earrings?|[הו]?(?:עגיל(?:ים)?)|أقراط|حلق|pendientes?|aretes?|boucles?\s*d['’]oreilles?|ohrringe?|orecchini|brincos?|oorbellen|серьги|сережки|耳环|耳钉|ピアス|イヤリング|귀걸이|झुमके|इयररिंग्स?)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'accessory';
  if (/(?:^|[^\p{L}\p{N}])(?:rings?|signet\s+ring|band\s+ring|cocktail\s+ring|[הו]?(?:טבעת|טבעות)|خاتم|خواتم|anillo|bague|anello|anel|кольцо|кольца|戒指|指环|指輪|リング|반지|अंगूठी)(?=$|[^\p{L}\p{N}])/iu.test(text) && !/(?:^|[^\p{L}\p{N}])(?:ring\s+spun|o-?ring|d-?ring|key\s*ring)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'accessory';
  if (/(?:^|[^\p{L}\p{N}])(?:hats?|caps?|headwear|beanies?|berets?|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|visors?|snapbacks?|skullcaps?|toques?|tuques?|watch\s*cap|fedoras?|trilby|panama|bowler|derby|boater|sun\s*hat|cowboy|stetson|western\s*hat|ranch\s*hat|outback|cattleman|kippahs?|yarmulkes?|shtreimel|tarboush|fez|keffiyeh|kaffiyeh|shemagh|ghutra|newsboy|gatsby|cabbie|flat\s*cap|driver\s*cap|driving\s*cap|ivy\s*cap|scally|duckbill|baker\s*boy|hair\s*scarf|head\s*scarf|headscarf|headscarves|head\s*wrap|headwrap|turban|hijabs?|khimar|shayla|al-?amira|chador|niqab|jilbab|tichel|mitpachat|[הו]?(?:כובע|מגבעת|פדורה|קאובוי|באולר|דרבי|מצחייה|קסקט|מטפחת|כיסוי\s*ראש|טורבן|טיכל|כיפה|שטריימל|תרבוש|כאפייה|כאפיה|ברט|בנדנה|בנדנות|סרט\s*ראש|סרט\s*זיעה|קשת|חיג['’׳]?אב|חג['’׳]?אב)|حجاب|خمار|شيلة|طرحة|كوفية|شماغ|غترة|طربوش|히잡)(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'headwear';
  if (/(?:^|[^\p{L}\p{N}])(?:glasses|sunglasses|eyewear|[הו]?משקפ(?:יים|י))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'glasses';
  if (/(?:^|[^\p{L}\p{N}])(?:bags?|purse|tote|backpack|handbag|satchel|crossbody|wallets?|billfold|card\s*holder|cardholder|[הו]?(?:תיק|ארנק))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'bag';
  if (isGloveText(text)) return 'gloves';
  if (/(?:^|[^\p{L}\p{N}])(?:wristwatch|smartwatch|watch|watches|timepiece|bracelet|bracelets|bangle|[הו]?(?:שעון\s+יד|שעון|צמיד))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'watch';
  if (/(?:^|[^\p{L}\p{N}])(?:necktie|bow\s*tie|bowtie|cravat|necklace|pendant|choker|scarf|scarves|shawl|stole|pashmina|tie(?!\s*(?:dye|front|waist|belt|up|shoe))|[הו]?(?:עניבה|עניבת|פפיון|שרשרת|צ['’׳]?וקר|צעיף|צעיפים|שאל))(?=$|[^\p{L}\p{N}])/iu.test(text)) return 'necktie';
  if (/(?:^|[^\p{L}\p{N}])(?:belts?|[הו]?(?:חגורה|חגורת))(?=$|[^\p{L}\p{N}])/iu.test(text) && !/(?:^|[^\p{L}\p{N}])belt\s*(?:bag|loop)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    if (/(?:^|[^\p{L}\p{N}])(?:trench|coat|jacket|blazer|dress|jumpsuit|romper|overalls|cape|poncho|robe|pants|trousers|shirt|[הו]?(?:מעיל|טרנץ|שמלה|אוברול|סרבל|שכמיה|חלוק|מכנס|חולצה))(?=$|[^\p{L}\p{N}])/iu.test(text)) return null;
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
    r === 'shell' || r === 'shell_layer' ||
    r === 'cape' || r === 'poncho'
  ) return 'outerwear';
  if (
    r === 'dress' || r === 'full_body' || r === 'full body' || r === 'full-body' || r === 'one_piece' ||
    r === 'jumpsuit' || r === 'romper' || r === 'overalls' ||
    r === 'swimsuit' || r === 'swimwear' || r === 'bikini' || r === 'bodysuit'
  ) return 'dress';
  if (r === 'bottom' || r === 'pants' || r === 'skirt' || r === 'shorts' || r === 'tights') return 'bottom';
  if (r === 'top' || r === 'shirt' || r === 'base_layer' || r === 'base layer' || r === 'base-layer') return 'top';
  if (r === 'shoes' || r === 'footwear') return 'shoes';
  if (r === 'gloves' || r === 'glove' || r === 'mittens' || r === 'mitten') return 'gloves';
  if (r === 'watch' || r === 'wristwatch' || r === 'bracelet') return 'watch';
  if (r === 'necktie' || r === 'tie' || r === 'bowtie' || r === 'bow_tie' || r === 'necklace' || r === 'choker' || r === 'scarf' || r === 'shawl') return 'necktie';
  if (r === 'headwear' || r === 'hat' || r === 'hijab') return 'headwear';
  if (r === 'glasses') return 'glasses';
  if (r === 'belt') return 'belt';
  if (r === 'bag') return 'bag';
  if (r === 'socks' || r === 'sock' || r === 'stockings' || r === 'leg_warmers' || r === 'garter' || r === 'garter_belt' || r === 'earrings' || r === 'earring' || r === 'ring' || r === 'jewelry') return 'accessory';

  // 1a. Garters & legwear checked BEFORE belt so "garter belt" never becomes a waist belt
  if (/(?:^|[^\p{L}\p{N}])(?:garter\s*belts?|suspender\s*belts?|thigh\s*garters?|bridal\s*garters?|garters?|stockings?|stay[-\s]?ups?|hold[-\s]?ups?|leg\s*warmers?|ביריות|חגורת\s*ביריות|בירית|גרבי\s*ירך|חותלות|пояс\s*для\s*чулок|подвязк\p{L}*|чулки|гетры)(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return 'accessory';
  }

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
  if (/(?:(?:^|[^\p{L}\p{N}])(?:necktie|bow\s*tie|bowtie|cravat|necklace|pendant|choker|neck\s*scarf|scarf|scarves|shawl|stole|pashmina|cravate|collier|krawatte|halskette|corbata|collar|cravatta|collana|écharpe|echarpe|bufanda|schal|sciarpa|tie(?!\s*(?:dye|front|waist|belt|up|shoe))|עניבה|עניבת|פפיון|שרשרת|צ['’׳]?וקר|צעיף|צעיפים|שאל|ושאל|ربطة\s*عنق|ربطة\s*فراشة|قلادة|شوكر|وشاح|شال|галстук|бабочка|ожерелье|чокер|шарф|платок|шаль)(?=$|[^\p{L}\p{N}])|领带|领结|项链|项圈|围巾|披肩|ネクタイ|蝶ネクタイ|ネックレス|チョーカー|マフラー|ショール|넥타이|보타이|목걸이|초커|스카프|목도리|숄)/iu.test(text)) {
    return 'necktie';
  }
  const hasCoreClothingKeywords = /(?:(?:^|[^\p{L}\p{N}])(?:outerwear|jacket|jackets|coat|coats|blazer|blazers|cardigan|parka|overcoat|trench|windbreaker|bomber|shrug|bolero|cape|capes|poncho|ponchos|dress|dresses|gown|jumpsuit|romper|overalls|bodysuit|swimsuit|bikini|pants|jeans|trousers|shorts|skirt|skirts|leggings|tights|top|tops|shirt|shirts|blouse|sweater|hoodie|tee|tees|hat|cap|headwear|beanie|bandana|bandanna|headband|sweatband|[הו]?(?:מעיל|ז['’]קט|ג['’]קט|בלייזר|עליונית|קרדיגן|שכמי[הת]|פונצ['’׳]?ו|שמלה|שמלת|אוברול|סרבל|בגד\s*גוף|בגד\s*ים|ביקיני|מכנסיים|מכנס|חצאית|שורטס|גרביונ(?:ים)?|חולצה|חולצת|כובע|קורטה|כורטה|קורטי|טוניקה))(?=$|[^\p{L}\p{N}]))/iu.test(text);
  if (/(?:(?:^|[^\p{L}\p{N}])(?:belts?|cinturón|cinturon|ceinture|gürtel|guertel|cintura|cinto|riem|[הו]?(?:חגורה|חגורות|חגורת)|חגור|حزام|пояс|ремень)(?=$|[^\p{L}\p{N}])|腰带|皮带|ベルト|बेल्ट|벨트|허리띠)/iu.test(text) && !hasCoreClothingKeywords) {
    return 'belt';
  }

  // 2. Multi-lingual Outerwear (checked BEFORE general tops/bottoms)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:outerwear|mid\s*layer|outer\s*layer|shell\s*layer|jackets?|coats?|blazers?|cardigans?|parkas?|overcoats?|trench|windbreakers?|bombers?|shrugs?|boleros?|capes?|ponchos?|ropa de abrigo|cazadora|chaleco|capa\s*intermedia|capa\s*exterior|capa|vêtements?\s*d['’]extérieur|couche\s*intermédiaire|couche\s*externe|veste|manteau|gilet|outdoor-bekleidung|oberbekleidung|zwischenschicht|außenschicht|jacke|mantel|weste|umhang|capispalla|strato\s*intermedio|strato\s*esterno|giacca|cappotto|mantella|casacos e jaquetas|camada\s*intermediária|camada\s*externa|agasalho|jaqueta|casaco|cardigã|buitenmode|tussenlaag|buitenlaag|[הו]?(?:מעיל|ז['’]קט|ג['’]קט|בלייזר|עליונית|קרדיגן|שכמי[הת]|פונצ['’׳]?ו|שכבת\s*ביניים|שכבה\s*חיצונית|מעטפת)|וסט|ملابس\s*خارجية|طبقة\s*متوسطة|طبقة\s*خارجية|معطف|سترة|جاكيت|بليزر|كارديجان|كاب|بونشو|верхняя\s*одежда|средний\s*слой|внешний\s*слой|куртка|пальто|пиджак|блейзер|кардиган|накидка|пончо)(?=$|[^\p{L}\p{N}])|外套|大衣|夹克|西装|开衫|斗篷|斗蓬|披肩外套|中间层|外层|アウター|コート|ブレザー|カーディガン|ケープ|ポンチョ|ミッドレイヤー|アウターレイヤー|आउटरवियर|जैकेट|कोट|ब्लेज़र|केप|पोंचो|मध्य\s*परत|बाहरी\s*परत|아우터|재킷|코트|블레이저|가디건|케이프|판초)/iu.test(text)) {
    return 'outerwear';
  }

  // 3. Multi-lingual Dress & Full Body (including cultural attire, swimwear, bodysuit)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:dress|dresses|gown|gowns|dirndl|jumpsuits?|rompers?|overalls?|bodysuits?|swimsuits?|bikinis?|bathing\s*suits?|one_piece|full[\s_-]?body|abaya|kaftan|caftan|thobe|achkan|saree|sari|lehenga|anarkali|kurti|kimono|hanbok|kurta\s+set|cuerpo entero|vestido|mono|traje\s*de\s*baño|corps entier|robe|combinaison|maillot\s*de\s*bain|ganzkörper|kleid|badeanzug|completi e abiti|abito|tuta|costume\s*da\s*bagno|corpo inteiro|macacão|maiô|volledig lichaam|jurk|badpak|שמלה|שמלת|שמלות|אוברול|סרבל|בגד\s*גוף|בגד\s*ים|ביקיני|חלוק|גלבייה|גלביה|חלק\s*שלם|עבאיה|כפתן|סארי|להנגה|שרוואני|סט\s+קורטה|תוב|قطعة\s*كاملة|فستان|جمبسوت|رومبر|سالوبيت|بودي\s*سوت|مايوه|بيكيني|عباية|قفطان|ثوب|جلابية|полный\s*образ|плать[ея]|комбинезон|боди|купальник|бикини)(?=$|[^\p{L}\p{N}])|连体|套装|连衣裙|裙装|泳衣|比基尼|紧身衣|ワンピース|ドレス|オールインワン|水着|ビキニ|ボディスーツ|फुल बॉडी|साड़ी|लहंगा|स्विमसूट|बिकिनी|드레스|원피스|점프수트|수영복|비키니|바디수트)/iu.test(text) && !/(?:^|[^\p{L}\p{N}])(?:dress\s+(?:shirt|shirts|pants|trousers|shoes|socks|tights|watch)|swim\s+(?:trunks|shorts|briefs)|bikini\s+(?:top|bottom))(?=$|[^\p{L}\p{N}])/iu.test(text)) {
    return 'dress';
  }

  // 4. Multi-lingual Bottoms (pants, jeans, skirts, shorts, leggings, tights)
  if (/(?:(?:^|[^\p{L}\p{N}])(?:bottom|bottoms|pants|jeans|trousers|shorts|skirts?|leggings|tights|pantyhose|stockings?|sweatpants|joggers|slacks|chinos?|bikini\s+bottoms?|swim\s+(?:trunks|shorts|briefs)|inferior|parte inferior|pantalón|pantalones|falda|vaqueros|bas|pantalon|jupe|jean|collants?|unterteil|unterschicht|hose|rock|strumpfhose|pantaloni|gonna|partes de baixo|calça|calças|saia|meia-?calça|onderkleding|panty|(?:hot|booty|board|cargo|denim|chino|khaki|athletic|running|bermuda)\s+short|[הו]?(?:חלק\s*תחתון|תחתון|מכנסיים|מכנסי|מכנס|חצאית|חצאיות|ג['’]ינס|שורטס|טייץ|גרביונ(?:ים)?|דגמ["״]ח|ברמודה)|قطعة\s*سفلية|الطبقة\s*السفلية|بنطال|بنطلون|تنورة|شورت|جينز|كولون|низ|брюки|штаны|юбка|шорты|джинсы|колготки)(?=$|[^\p{L}\p{N}])|下装|下层|裤子|长裤|短裤|裙子|半身裙|牛仔裤|裤袜|连裤袜|ボトムス|ズボン|スカート|タイツ|बॉटम्स|पतलून|पेंट|सलवार|पायजामा|जींस|टाइट्स|하의|바지|팬츠|청바지|스커트|치마|반바지|타이츠)/iu.test(text)) {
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
  if (/(?:(?:^|[^\p{L}\p{N}])(?:hats?|caps?|headwear|beanies?|berets?|turbans?|hijabs?|fedoras?|panamas?|sombreros?|bonnets?|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|visors?|snapbacks?|skullcaps?|kippahs?|yarmulkes?|shtreimel|tarboush|fez|keffiyeh|kaffiyeh|shemagh|ghutra|gorros?|chapeaux|chapeau|kopfbedeckung|mütze|hut|copricapo|cappello|chapéus|chapéu|hoofddeksels|hoed|pet|[הו]?(?:כובע|מצחייה|כיפה|שטריימל|תרבוש|כאפייה|כאפיה|ברט|בנדנה|בנדנות|סרט\s*ראש|סרט\s*זיעה|קשת|כיסויי?\s*ראש|מטפחת|טורבן)|أغطية\s*الرأس|غطاء\s*رأس|قبعة|كوفية|شماغ|غترة|طربوش|головной\s*убор|шапка|шляпа|кепка)(?=$|[^\p{L}\p{N}])|头饰|帽子|キャップ|हेडवियर|टोपी|모자|캡|비니)/iu.test(text)) {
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
  if (/(?:(?:^|[^\p{L}\p{N}])(?:bags?|purses?|totes?|backpacks?|handbags?|clutches?|satchels?|crossbody|wallets?|billfold|card\s*holder|cardholder|bolso|mochila|sac|tasche|borsa|bolsa|tas|[הו]?(?:תיק|ארנק|תיק\s*יד|תרמיל)|حقيبة|شنطة|сумка|рюкзак)(?=$|[^\p{L}\p{N}])|包|手袋|背包|バッグ|鞄|बैग|पर्स|가방|핸드백|백팩)/iu.test(text)) {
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

const RE_SLEEVE_SLEEVELESS = buildUnicodeTermRegex([
  // en
  'sleeveless', 'no sleeves', 'without sleeves', 'tank', 'tank top', 'tanktop', 'singlet', 'vest', 'waistcoat', 'gilet',
  'tube', 'tube top', 'camisole', 'cami', 'halter', 'racerback', 'racer-back', 'racer back', 'y-back', 't-back',
  'bralette', 'bralettes', 'bra top', 'sports bra', 'strapless', 'corset', 'bustier', 'bandeau', 'spaghetti strap', 'spaghetti straps',
  // he
  'גופיה', 'גופייה', 'גופית', 'גופיית', 'גופיות', 'הגופיה', 'הגופייה', 'הגופית', 'הגופיית',
  'ברלט', 'גוזיה', 'גוזייה', 'רייסרבק', 'גב ספורטיבי',
  'וסט', 'ווסט', 'אפודה', 'סטרפלס', 'קורסט', 'מחוך', 'בוסטייה', 'בנדו', 'טיוב',
  'ללא שרוולים', 'בלי שרוולים', 'חסר שרוולים', 'כתפיות דקות',
  // ar
  'بدون أكمام', 'بلا أكمام', 'دون أكمام', 'بدون حمالات', 'كت', 'توب بدون أكمام', 'قميص بدون أكمام', 'كورسيه', 'كاميسول', 'تانك توب',
  // es
  'sin mangas', 'tirantes', 'camiseta de tirantes', 'sin tirantes', 'palabra de honor', 'chaleco', 'corsé', 'camisola', 'top de tirantes',
  // fr
  'sans manches', 'débardeur', 'caraco', 'bustier', 'sans bretelles', 'gilet', 'corset', 'dos nu', 'fines bretelles',
  // de
  'ärmellos', 'ärmelloses', 'ärmellose', 'ohne ärmel', 'tanktop', 'trägertop', 'unterhemd', 'weste', 'trägerlos', 'korsett', 'spaghettiträger',
  // it
  'senza maniche', 'smanicato', 'smanicata', 'canotta', 'canottiera', 'senza spalline', 'corsetto', 'bustino', 'top con spalline',
  // pt
  'sem mangas', 'regata', 'alcinha', 'camisola de alças', 'sem alças', 'tomara que caia', 'colete', 'corpete', 'espartilho',
  // nl
  'mouwloos', 'mouwloze', 'zonder mouwen', 'tanktop', 'hemdje', 'spaghettibandjes', 'strapless', 'korset', 'topje zonder mouwen',
  // ru
  'без рукавов', 'майка', 'топ на бретелях', 'на бретелях', 'без бретелей', 'жилет', 'жилетка', 'корсет', 'бюстье', 'камисоль', 'бралетт',
  // zh
  '无袖', '背心', '吊带', '吊带衫', '抹胸', '无肩带', '马甲', '小背心', '紧身胸衣',
  // ja
  'ノースリーブ', '袖なし', 'タンクトップ', 'キャミソール', 'ベアトップ', 'ストラップレス', 'ベスト', 'コルセット',
  // ko
  '민소매', '슬리브리스', '탱크탑', '나시', '캐미솔', '끈나시', '스트랩리스', '조끼', '베스트', '코르셋',
  // hi
  'बिना आस्तीन', 'स्लीवलेस', 'टैंक टॉप', 'कैमिसोल', 'कैमी', 'स्ट्रैपलेस', 'कॉर्सेट', 'वेस्ट', 'बिना बाजू',
]);

const RE_SLEEVE_CAP = buildUnicodeTermRegex([
  // en
  'cap sleeve', 'cap-sleeve', 'cap_sleeve', 'cap sleeves',
  // he
  'שרוול כנף', 'שרוול קפון', 'שרוולי כנף',
  // ar
  'كم كاب', 'أكمام كاب', 'كم قصير جداً',
  // es
  'manga casquillo', 'mangas casquillo', 'manga japonesa',
  // fr
  'mancheron', 'manche mancheron', 'manches mancheron',
  // de
  'flügelärmel', 'kappenärmel', 'überschnittene ärmel',
  // it
  'manica ad aletta', 'manica a cappello', 'maniche ad aletta',
  // pt
  'manga japonesa', 'manga cap',
  // nl
  'kapmouw', 'kapmouwtje', 'kapmouwen',
  // ru
  'рукав-крылышко', 'крылышко', 'короткий рукав-крылышко',
  // zh
  '飞袖', '包肩袖', '盖袖',
  // ja
  'フレンチスリーブ', 'キャップスリーブ',
  // ko
  '캡소매', '캡 소매',
  // hi
  'कैप स्लीव', 'कैप आस्तीन',
]);

const RE_SLEEVE_THREE_QUARTER = buildUnicodeTermRegex([
  // en
  '3/4', '3/4 sleeve', '3/4-sleeve', 'three-quarter', 'three quarter', 'three_quarter', 'elbow sleeve', 'elbow-sleeve', 'elbow length', 'elbow-length', 'mid sleeve', 'mid-sleeve',
  // he
  'שרוול 3/4', 'שרוולי 3/4', 'שרוול שלושת רבעי', 'שלושת רבעי', 'שרוול מרפק', 'עד המרפק',
  // ar
  'ثلاثة أرباع', 'ثلاث أرباع', 'كم 3/4', 'كم ثلاث أرباع', 'كم ثلاثة أرباع', 'أكمام ثلاثة أرباع', 'كم إلى المرفق', 'كم حتى الكوع', 'إلى الكوع',
  // es
  'manga tres cuartos', 'tres cuartos', 'manga 3/4', 'mangas 3/4', 'manga al codo', 'hasta el codo',
  // fr
  'manches trois-quarts', 'manche trois-quarts', 'trois-quarts', 'manches 3/4', 'manche 3/4', 'manche coude', 'au coude',
  // de
  'dreiviertelarm', 'dreiviertelärmel', '3/4-arm', '3/4 arm', '3/4-ärmel', '3/4 ärmel', 'ellbogenärmel', 'ellbogenlang', 'halbarm lang',
  // it
  'manica a tre quarti', 'maniche a tre quarti', 'tre quarti', 'manica 3/4', 'maniche 3/4', 'manica al gomito',
  // pt
  'manga três quartos', 'três quartos', 'tres quartos', 'manga 3/4', 'mangas 3/4', 'manga até o cotovelo',
  // nl
  'driekwartmouw', 'driekwart mouw', 'driekwartmouwen', '3/4 mouw', '3/4-mouw', 'elleboogmouw',
  // ru
  'рукав три четверти', 'три четверти', 'рукав 3/4', 'рукава 3/4', 'рукав до локтя', 'до локтя',
  // zh
  '七分袖', '中袖', '五分袖', '3/4袖', '及肘袖', '肘袖',
  // ja
  '七分袖', '7分袖', '五分袖', '5分袖', '3/4袖', '肘丈', 'ひじ丈',
  // ko
  '7부소매', '7부 소매', '7부', '칠부', '5부소매', '5부', '오부', '3/4소매', '팔꿈치 소매',
  // hi
  'तीन-चौथाई आस्तीन', 'तीन चौथाई आस्तीन', '3/4 आस्तीन', '3/4 स्लीव', 'थ्री-क्वार्टर', 'कोहनी तक आस्तीन', 'एल्बो स्लीव',
]);

const RE_SLEEVE_SHORT = buildUnicodeTermRegex([
  // en
  't-shirt', 'tshirt', 't shirt', 'tee', 'tees', 'polo', 'short sleeve', 'short-sleeve', 'short_sleeve', 'short sleeved', 'short-sleeved', 'half sleeve', 'half-sleeve',
  // he
  'חולצת טריקו', 'חולצת טי', 'טי שירט', 'טי-שירט', 'טישרט', 'טישירט', 'פולו', 'שרוול קצר', 'שרוולים קצרים', 'חולצה קצרה', 'שרוול חצי',
  // ar
  'نصف كم', 'كم قصير', 'أكمام قصيرة', 'بأكمام قصيرة', 'تيشيرت', 'تي شيرت', 'تي-شيرت', 'بولو',
  // es
  'manga corta', 'mangas cortas', 'media manga', 'camiseta', 'playera', 'remera', 'polo',
  // fr
  'manches courtes', 'manche courte', 't-shirt', 'tee-shirt', 'polo', 'demi-manches',
  // de
  'kurzarm', 'kurze ärmel', 'kurzärmelig', 'halbarm', 't-shirt', 'poloshirt', 'polohemd',
  // it
  'manica corta', 'maniche corte', 'mezza manica', 't-shirt', 'maglietta', 'polo',
  // pt
  'manga curta', 'mangas curtas', 'meia manga', 'camiseta', 't-shirt', 'polo',
  // nl
  'korte mouw', 'korte mouwen', 't-shirt', 'poloshirt', 'polo',
  // ru
  'короткий рукав', 'короткие рукава', 'с коротким рукавом', 'с короткими рукавами', 'футболка', 'поло',
  // zh
  '短袖', '半袖', 't恤', 't恤衫', 'polo衫', '保罗衫',
  // ja
  '半袖', 'ショートスリーブ', 'tシャツ', 'ティーシャツ', 'ポロシャツ', 'ポロ',
  // ko
  '반팔', '반소매', '숏슬리브', '티셔츠', '반팔티', '폴로',
  // hi
  'हाफ स्लीव', 'छोटी आस्तीन', 'शॉर्ट स्लीव', 'टी-शर्ट', 'टी शर्ट', 'पोलो', 'आधी आस्तीन',
]);

const RE_SLEEVE_LONG_EXPLICIT = buildUnicodeTermRegex([
  // en
  'long sleeve', 'long-sleeve', 'long_sleeve', 'long-sleeved', 'long sleeved', 'long_sleeved', 'longsleeve', 'full sleeve', 'full-sleeve', 'full length sleeve',
  // he
  'שרוול ארוך', 'שרוולים ארוכים', 'חולצה ארוכה', 'ארוך שרוול',
  // ar
  'كم طويل', 'أكمام طويلة', 'بأكمام طويلة', 'كم كامل',
  // es
  'manga larga', 'mangas largas', 'de manga larga',
  // fr
  'manches longues', 'manche longue', 'à manches longues',
  // de
  'langarm', 'lange ärmel', 'langärmelig', 'langärmlig',
  // it
  'manica lunga', 'maniche lunghe', 'a maniche lunghe',
  // pt
  'manga longa', 'mangas longas', 'mangas compridas', 'manga comprida',
  // nl
  'lange mouw', 'lange mouwen', 'met lange mouwen',
  // ru
  'длинный рукав', 'длинные рукава', 'с длинным рукавом', 'с длинными рукавами', 'лонгслив',
  // zh
  '长袖', '全袖', '长袖衫',
  // ja
  '長袖', 'ロングスリーブ', 'ロンt',
  // ko
  '긴팔', '긴소매', '롱슬리브', '긴팔티',
  // hi
  'फुल स्लीव', 'लंबी आस्तीन', 'लॉन्ग स्लीव', 'पूरी आस्तीन', 'पूरी बाजू',
]);

const RE_SLEEVE_LONG_GARMENTS = buildUnicodeTermRegex([
  'sweater', 'pullover', 'cardigan', 'knitwear', 'knit top', 'knitted', 'blazer', 'coat', 'jacket', 'hoodie', 'sweatshirt',
  'סוודר', 'סריג', 'בלייזר', "ג'קט", "ז'קט", 'ג׳קט', 'ז׳קט', 'מעיל', 'קרדיגן', "קפוצ'ון", 'קפוצ׳ון', 'סווטשירט',
  'سويتر', 'بليزر', 'جاكيت', 'معطف', 'كارديجان', 'هودي', 'كنزة',
  'suéter', 'sudadera', 'chaqueta', 'abrigo', 'cárdigan',
  'pull', 'sweat', 'manteau', 'cardigan',
  'strickjacke', 'jacke', 'mantel', 'sakko',
  'maglione', 'felpa', 'giacca', 'cappotto',
  'moletom', 'jaqueta', 'casaco', 'cardigã',
  'trui', 'jas', 'jasje', 'colbert',
  'свитер', 'джемпер', 'худи', 'толстовка', 'куртка', 'пальто', 'пиджак', 'блейзер', 'кардиган',
  '毛衣', '卫衣', '针织衫', '夹克', '大衣', '外套', '西装', '开衫',
  'セーター', 'ニット', 'パーカー', 'スウェット', 'ジャケット', 'コート', 'ブレザー', 'カーディガン',
  '스웨터', '니트', '맨투맨', '후드', '재킷', '코트', '블레이저', '가디건',
  'स्वेटर', 'हुडी', 'जैकेट', 'कोट', 'ब्लेज़र', 'कार्डिगन',
]);

function makeSleeveResult(type, factor, source) {
  const res = { type, factor };
  Object.defineProperty(res, 'source', { value: source, enumerable: false });
  return res;
}

/**
 * Detects sleeve style and relative arm-coverage factor (0.0 = sleeveless, 1.0 = wrist)
 * using garment taxonomy, multilingual name/description tokens (all 13 DressApp locales + ko),
 * slot role, and silhouette aspect ratio.
 */
export function detectSleeveStyle({ garmentText = '', rawSlot = '', aspect = 1.0, garment = null } = {}) {
  const gaSleeve = garment?.garment_anatomy?.sleeve_length || garment?.rawItem?.garment_anatomy?.sleeve_length;
  if (gaSleeve === 'sleeveless') return makeSleeveResult('sleeveless', 0.0, 'anatomy');
  if (gaSleeve === 'cap') return makeSleeveResult('cap', 0.18, 'anatomy');
  if (gaSleeve === 'short') return makeSleeveResult('short', 0.50, 'anatomy');
  if (gaSleeve === 'elbow' || gaSleeve === 'three_quarter') return makeSleeveResult('three_quarter', 0.65, 'anatomy');
  if (gaSleeve === 'long') return makeSleeveResult('long', 1.0, 'anatomy');

  const text = (garmentText || '').toLowerCase();

  // 1. Explicit sleeveless keywords (highest precedence)
  if (hasUnicodeTerm(text, RE_SLEEVE_SLEEVELESS)) {
    return makeSleeveResult('sleeveless', 0.0, 'explicit');
  }

  const hasExplicitLongTokens = hasUnicodeTerm(text, RE_SLEEVE_LONG_EXPLICIT);
  const isThreeQuarter = hasUnicodeTerm(text, RE_SLEEVE_THREE_QUARTER);
  const isCapSleeve = hasUnicodeTerm(text, RE_SLEEVE_CAP);
  const isExplicitShort = hasUnicodeTerm(text, RE_SLEEVE_SHORT);

  // 2. Explicit three-quarter / elbow sleeve
  if (isThreeQuarter && !hasExplicitLongTokens) {
    return makeSleeveResult('three_quarter', 0.65, 'explicit');
  }

  // 3. Explicit cap sleeve
  if (isCapSleeve && !hasExplicitLongTokens) {
    return makeSleeveResult('cap', 0.18, 'explicit');
  }

  // 4. Explicit short sleeve / T-shirt / polo (prioritize before generic shirt/button-down)
  if (isExplicitShort && !hasExplicitLongTokens) {
    return makeSleeveResult('short', 0.50, 'explicit');
  }

  // 5. Explicit long sleeve tokens
  if (hasExplicitLongTokens) {
    return makeSleeveResult('long', 1.0, 'explicit');
  }

  // 6. Outerwear / Knitwear / Cultural sleeved archetypes / Tailored Suit default to long
  const isTailoredSuit =
    (rawSlot === 'dress' || rawSlot === 'outerwear') &&
    /(?:^|[^\p{L}\p{N}])suit(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isDefaultLong =
    rawSlot === 'outerwear' ||
    isTailoredSuit ||
    hasUnicodeTerm(text, RE_KURTA_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_ROBE_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_SLEEVED_CULTURAL_ARCHETYPE) ||
    hasUnicodeTerm(text, RE_TUNIC_CUT) ||
    hasUnicodeTerm(text, RE_SLEEVE_LONG_GARMENTS) ||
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
    ));

  if (isDefaultLong) {
    return makeSleeveResult('long', 1.0, 'garment_default');
  }

  // 7. Silhouette aspect ratio fallback
  if (aspect < 0.78) {
    return makeSleeveResult('sleeveless', 0.0, 'aspect_fallback');
  } else if (aspect < 1.20) {
    return makeSleeveResult('short', 0.50, 'aspect_fallback');
  } else {
    return makeSleeveResult('long', 1.0, 'aspect_fallback');
  }
}

/**
 * Combines text/anatomy sleeve classification with an optional silhouette-mask estimate.
 * Explicit sleeve declarations (e.g. `polo`, `t-shirt`, `short sleeve`, `cap`, `3/4`,
 * `sleeveless`, or `garment_anatomy.sleeve_length`) are never inflated by flat-lay mask noise.
 */
export function resolveEffectiveSleeveFactor({ sleeveStyle, sleeveFromMask = null, suppress = false } = {}) {
  if (suppress || !sleeveStyle) return 0;
  const baseFactor = Number.isFinite(sleeveStyle.factor) ? sleeveStyle.factor : 0;
  if (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit') {
    return sleeveStyle.type === 'sleeveless' ? 0 : baseFactor;
  }
  const maskFactor = Number.isFinite(sleeveFromMask?.factor) ? sleeveFromMask.factor : null;
  if (sleeveStyle.source === 'garment_default') {
    return maskFactor != null ? Math.max(baseFactor, maskFactor) : baseFactor;
  }
  // aspect_fallback: trust the actual photo mask when available (including cap/short/long sleeves on tall dresses)
  return maskFactor != null ? maskFactor : baseFactor;
}

// ─── Bottom Rise, Closure, Sleeve Cut, Graphic Placement & Archetype Classifiers ───

const RE_RISE_HIGH = buildUnicodeTermRegex([
  'high-rise', 'high rise', 'high_rise', 'high-waisted', 'high waisted', 'high waist', 'high-waist', 'hi-rise',
  'גזרה גבוהה', 'מותן גבוהה', 'מותן גבוה',
  'خصر عالٍ', 'خصر عالي', 'خصر مرتفع',
  'tiro alto', 'cintura alta',
  'taille haute',
  'high-waist', 'hoher bund', 'hohe taille', 'hochbund',
  'vita alta',
  'hoge taille',
  'высокая посадка', 'высокая талия', 'завышенная талия',
  '高腰', 'ハイウエスト', 'ハイライズ', '하이웨이스트', '하이라이즈', 'हाई-राइज़', 'हाई वेस्ट',
]);

const RE_RISE_LOW = buildUnicodeTermRegex([
  'low-rise', 'low rise', 'low_rise', 'low-waisted', 'low waisted', 'low waist', 'low-waist', 'hip-hugger', 'hip hugger',
  'גזרה נמוכה', 'מותן נמוכה', 'מותן נמוך',
  'خصر منخفض', 'خصر واطي',
  'tiro bajo', 'cintura baja',
  'taille basse',
  'niedriger bund', 'hüfthose', 'hüfthoch', 'low-waist',
  'vita bassa',
  'cintura baixa',
  'lage taille',
  'низкая посадка', 'низкая талия', 'заниженная талия',
  '低腰', 'ローライズ', 'ローウエスト', '로우라이즈', '로우웨이스트', 'लो-राइज़', 'लो वेस्ट',
]);

const RE_RISE_MID = buildUnicodeTermRegex([
  'mid-rise', 'mid rise', 'mid_rise', 'mid-waisted', 'mid waisted', 'mid waist', 'mid-waist', 'regular rise', 'medium rise',
  'גזרה בינונית', 'גזרה רגילה', 'מותן בינונית',
  'خصر متوسط', 'خصر عادي',
  'tiro medio', 'cintura media',
  'taille normale', 'taille moyenne',
  'mittlere bundhöhe', 'normalbund', 'mid-waist',
  'vita media',
  'cintura média', 'cintura media',
  'middelhoge taille',
  'средняя посадка', 'средняя талия',
  '中腰', 'ミッドライズ', '미드라이즈', 'मिड-राइज़', 'मिड वेस्ट',
]);

/**
 * Detects bottom garment waistline rise.
 * @returns {'high' | 'mid' | 'low'}
 */
export function detectBottomRise({ garmentText = '', garment = null } = {}) {
  const raw = garment?.rawItem || {};
  const structured = String(
    garment?.garment_anatomy?.rise ||
    raw?.garment_anatomy?.rise ||
    garment?.rise ||
    raw?.rise ||
    ''
  ).toLowerCase().trim();
  if (structured === 'high' || structured === 'high_rise' || structured === 'high-rise') return 'high';
  if (structured === 'low' || structured === 'low_rise' || structured === 'low-rise') return 'low';
  if (structured === 'mid' || structured === 'mid_rise' || structured === 'mid-rise' || structured === 'medium' || structured === 'regular') return 'mid';

  const meta = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${meta}`.toLowerCase();
  if (hasUnicodeTerm(text, RE_RISE_HIGH)) return 'high';
  if (hasUnicodeTerm(text, RE_RISE_LOW)) return 'low';
  if (hasUnicodeTerm(text, RE_RISE_MID)) return 'mid';
  return 'mid';
}

const RE_CLOSURE_ZIP = buildUnicodeTermRegex([
  'zip-up', 'zip up', 'zip_up', 'zip-front', 'zip front', 'zipper', 'zipped', 'full-zip', 'full zip', 'half-zip', 'half zip', 'quarter-zip', 'quarter zip', '1/4 zip',
  'רוכסן', "ריצ'רץ'", 'ריצרץ', 'עם רוכסן', 'סגירת רוכסן',
  'سحاب', 'سوستة', 'بسحاب',
  'cremallera', 'cierre', 'con cremallera',
  'fermeture éclair', 'zippé', 'zippée',
  'reißverschluss', 'zipper', 'mit reißverschluss',
  'cerniera', 'zip',
  'zíper', 'ziper',
  'rits', 'ritssluiting',
  'молния', 'на молнии', 'зип', 'зипка',
  '拉链', '半拉链', '全拉链',
  'ジップ', 'ジップアップ', 'ファスナー', 'ハーフジップ',
  '지퍼', '집업', '하프집업',
  'ज़िप', 'जिप', 'ज़िप-अप',
]);

const RE_CLOSURE_WRAP = buildUnicodeTermRegex([
  'wrap', 'wrap-front', 'wrap front', 'wrap dress', 'wrap top', 'surplice', 'cache-coeur', 'cache-cœur',
  'מעטפת', 'שמלת מעטפת', 'חולצת מעטפת', 'חצאית מעטפת',
  'لف', 'فستان لف', 'تصميم لف',
  'cruzado', 'cruzada', 'envolvente',
  'portefeuille', 'croisé', 'croisée',
  'wickel', 'wickelkleid', 'wickeloptik',
  'incrociato', 'incrociata', 'a portafoglio', 'avvolgente',
  'transpassado', 'transpassada', 'envelope',
  'overslag', 'wikkel',
  'запах', 'на запах', 'с запахом',
  '裹身', '围裹', '系带裹身',
  'ラップ', 'カシュクール',
  '랩', '랩원피스',
  'रैप',
]);

const RE_CLOSURE_DRAWSTRING = buildUnicodeTermRegex([
  'drawstring', 'drawcord', 'lace-up', 'lace up', 'tie-front', 'tie front', 'tie waist', 'self-tie', 'corded',
  'שרוך', 'שרוכים', 'קשירה', 'עם קשירה', 'חוט קשירה',
  'رباط', 'برباط', 'ربطة أمامية',
  'cordón', 'cordon', 'lazada',
  'cordon de serrage', 'à nouer', 'lacets',
  'kordelzug', 'bindegürtel', 'schnürung',
  'coulisse', 'lacci', 'da annodare',
  'cordão', 'amarração',
  'trekkoord', 'veter',
  'кулиска', 'на завязках', 'шнуровка',
  '抽绳', '系带', '绑带',
  'ドローストリング', '紐', 'レースアップ',
  '드로스트링', '스트링', '끈 조절',
  'ड्रॉस्ट्रिंग', 'डोरी',
]);

const RE_CLOSURE_OPEN_FRONT = buildUnicodeTermRegex([
  'open-front', 'open front', 'open_front', 'no closure', 'drape front', 'waterfall front', 'unbuttoned', 'shrug', 'bolero', 'duster', 'cape', 'poncho',
  'פתוח מלפנים', 'פתוח', 'ללא סגירה', 'פרונט פתוח', 'שכמיה',
  'مفتوح من الأمام', 'مفتوح', 'بدون إغلاق',
  'abierto', 'abierta', 'sin cierre',
  'ouvert', 'ouverte', 'sans fermeture',
  'offen', 'offene front', 'ohne verschluss',
  'aperto', 'aperta', 'senza chiusura',
  'aberto', 'aberta', 'sem fechamento',
  'open voorkant', 'zonder sluiting',
  'открытый перед', 'без застежки', 'нараспашку',
  '开襟', '敞开', '无扣', '斗篷',
  'オープンフロント', '前開き', 'ボタンなし',
  '오픈프론트', '오픈형',
  'ओपन फ्रंट', 'खुला आगे',
]);

const RE_CLOSURE_BUTTON = buildUnicodeTermRegex([
  'button-up', 'button up', 'button_up', 'button-down', 'button down', 'button_down', 'button-front', 'button front', 'buttoned', 'buttons',
  'double-breasted', 'double breasted', 'single-breasted', 'single breasted', 'oxford shirt', 'dress shirt', 'henley', 'polo placket', 'snap button', 'snaps',
  'מכופתר', 'מכופתרת', 'כפתורים', 'עם כפתורים', 'שורה כפולה', 'סגירת כפתורים', 'תיקתקים',
  'أزرار', 'بأزرار', 'صف مزدوج', 'أزرار أمامية',
  'botones', 'abotonado', 'abotonada', 'con botones', 'doble botonadura',
  'boutonné', 'boutonnée', 'boutons', 'double boutonnage',
  'knopfleiste', 'geknöpft', 'knöpfe', 'zweireihig',
  'bottoni', 'abbottonato', 'abbottonata', 'doppiopetto',
  'botões', 'abotoado', 'abotoada',
  'knopen', 'knoopsluiting', 'knopenrij',
  'пуговицы', 'на пуговицах', 'двубортный', 'кнопки',
  '纽扣', '单排扣', '双排扣', '按扣', '排扣',
  'ボタン', '前ボタン', 'ダブルブレスト',
  '단추', '버튼업', '버튼다운', '더블브레스트',
  'बटन', 'बटन-अप', 'बटन-डाउन',
]);

const RE_TRUE_OPEN_FRONT_SILHOUETTE = buildUnicodeTermRegex([
  'cardigan', 'kimono', 'duster', 'shrug', 'bolero', 'poncho', 'cape', 'robe', 'abaya', 'kaftan', 'caftan',
  'קרדיגן', 'קימונו', 'עליונית', 'חלוק', 'שכמיה', 'עבאיה', 'כפתן',
  'كارديجان', 'كيمونو', 'عباية',
  'cárdigan', 'cardigã', 'strickjacke', 'gilet ouvert',
  'кардиган', 'кимоно', 'халат', 'накидка',
  '开衫', '和服', 'カーディガン', '가디건',
]);

const RE_CLOSED_OUTER_CLOSURE_HINT = buildUnicodeTermRegex([
  'raincoat', 'rain coat', 'rain jacket', 'windbreaker', 'wind jacket', 'anorak', 'parka', 'bomber',
  'puffer', 'down jacket', 'ski jacket', 'softshell', 'hardshell', 'track jacket', 'hoodie', 'fleece',
  'tactical jacket', 'thermal jacket', 'jacket', 'coat',
  'מעיל גשם', 'מעיל רוח', 'מעיל', 'ז׳קט', "ז'קט", 'ג׳קט', "ג'קט", 'קפוצ׳ון', "קפוצ'ון", 'פוך', 'פליז',
  'معطف', 'معطف مطر', 'سترة', 'هودي',
  'impermeable', 'chubasquero', 'imperméable', 'regenmantel', 'regenjacke', 'дождевик', 'куртка', 'ветровка',
  '雨衣', '冲锋衣', 'レインコート', '레인코트',
]);

const RE_BUTTON_OUTER_HINT = buildUnicodeTermRegex([
  'blazer', 'suit jacket', 'sport coat', 'tuxedo', 'peacoat', 'pea coat', 'trench', 'overcoat',
  'dress shirt', 'oxford shirt', 'button shirt', 'denim jacket', 'truck jacket', 'trucker jacket',
  'בלייזר', 'מקטורן', 'טרנץ', 'מכופתרת',
]);

/**
 * Detects garment front closure mechanism.
 * @returns {'button_up' | 'zip_up' | 'wrap' | 'pullover' | 'open_front' | 'drawstring'}
 */
export function detectClosureStyle({ garmentText = '', garment = null } = {}) {
  const raw = garment?.rawItem || {};
  const ga = garment?.garment_anatomy || raw?.garment_anatomy || null;
  const structured = String(
    ga?.closure_style || ga?.closure || garment?.closure_style || garment?.closure || raw?.closure_style || raw?.closure || ''
  ).toLowerCase().trim().replace(/[-\s]+/g, '_');

  if (structured) {
    if (['zip_up', 'zip', 'zipper', 'full_zip', 'half_zip', 'quarter_zip', 'zip_front'].includes(structured)) return 'zip_up';
    if (['button_up', 'button_down', 'buttons', 'button', 'button_front', 'double_breasted', 'single_breasted', 'snaps'].includes(structured)) return 'button_up';
    if (['wrap', 'surplice', 'wrap_front'].includes(structured)) return 'wrap';
    if (['drawstring', 'drawcord', 'tie', 'lace_up', 'tie_front'].includes(structured)) return 'drawstring';
    if (['open_front', 'open', 'no_closure', 'drape_front'].includes(structured)) return 'open_front';
    if (['pullover', 'slip_on', 'none', 'closed'].includes(structured)) return 'pullover';
  }

  const meta = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${meta}`.toLowerCase();

  if (hasUnicodeTerm(text, RE_CLOSURE_ZIP)) return 'zip_up';
  if (hasUnicodeTerm(text, RE_CLOSURE_WRAP)) return 'wrap';
  if (hasUnicodeTerm(text, RE_CLOSURE_DRAWSTRING)) return 'drawstring';
  if (hasUnicodeTerm(text, RE_CLOSURE_OPEN_FRONT)) return 'open_front';
  if (hasUnicodeTerm(text, RE_CLOSURE_BUTTON)) return 'button_up';
  if (ga?.has_front_opening === true) {
    // Gemini sets `has_front_opening: true` on zippered/buttoned coats and raincoats as well as
    // open-front cardigans. Only classify true open-front silhouettes as `'open_front'`;
    // default structured outerwear/raincoats/hoodies to closed `'zip_up'` / `'button_up'`.
    if (hasUnicodeTerm(text, RE_TRUE_OPEN_FRONT_SILHOUETTE)) return 'open_front';
    if (hasUnicodeTerm(text, RE_BUTTON_OUTER_HINT)) return 'button_up';
    if (hasUnicodeTerm(text, RE_CLOSED_OUTER_CLOSURE_HINT)) return 'zip_up';
    return 'button_up';
  }
  return 'pullover';
}

const RE_SLEEVE_CUT_COLD_SHOULDER = buildUnicodeTermRegex([
  'cold-shoulder', 'cold shoulder', 'cold_shoulder', 'open shoulder', 'cutout shoulder', 'cut-out shoulder',
  'כתפיים פתוחות', 'כתף גזורה', 'כתף חתוכה',
  'كتف مكشوف', 'أكتاف مفتوحة',
  'hombros abiertos', 'hombro descubierto',
  'épaule dénudée', 'épaules ouvertes',
  'cut-out schulter', 'offene schulter',
  'spalle tagliate', 'spalla scoperta',
  'ombro vazado', 'ombro aberto',
  'open schouder',
  'вырез на плече', 'открытые плечи вырез',
  '挖肩', '露肩袖', '冷肩',
  'オープンショルダー', '肩開き',
  '콜드숄더', '트임 어깨',
  'कोल्ड शोल्डर', 'ओपन शोल्डर',
]);

const RE_SLEEVE_CUT_RAGLAN = buildUnicodeTermRegex([
  'raglan', 'raglan sleeve', 'baseball sleeve', 'baseball tee',
  'רגלן', 'שרוול רגלן', 'שרוולי רגלן',
  'راجلان', 'كم راجلان',
  'ranglán', 'raglán', 'manga ranglán',
  'raglanärmel',
  'manica raglan',
  'manga raglan',
  'raglanmouw',
  'реглан', 'рукав реглан',
  '插肩袖', '插肩',
  'ラグラン', 'ラグランスリーブ',
  '래글런', '나그랑',
  'रैगलन',
]);

const RE_SLEEVE_CUT_PUFF = buildUnicodeTermRegex([
  'puff', 'puff sleeve', 'puffed sleeve', 'puffed', 'balloon sleeve', 'balloon', 'bubble sleeve', 'leg of mutton', 'blouson sleeve',
  'שרוול תפוח', 'שרוולים תפוחים', 'תפוח', 'שרוול בלון', 'נפוח',
  'كم منفوخ', 'أكمام منفوخة', 'كم بالون',
  'manga abullonada', 'abullonada', 'manga globo',
  'manche bouffante', 'manches bouffantes', 'manche ballon',
  'puffärmel', 'ballonärmel',
  'manica a sbuffo', 'manica a palloncino',
  'manga bufante', 'manga balão',
  'pofmouw', 'ballonmouw',
  'рукав-фонарик', 'пышный рукав', 'рукав баллон',
  '泡泡袖', '灯笼袖', '公主袖',
  'パフスリーブ', 'バルーンスリーブ', 'ボリューム袖',
  '퍼프', '퍼프소매', '벌룬소매',
  'पफ स्लीव', 'बैलून स्लीव',
]);

const RE_SLEEVE_CUT_BELL = buildUnicodeTermRegex([
  'bell sleeve', 'bell-sleeve', 'bell_sleeve', 'flared sleeve', 'flare sleeve', 'trumpet sleeve', 'bishop sleeve', 'flutter sleeve', 'butterfly sleeve', 'batwing', 'dolman',
  'שרוול פעמון', 'שרוולי פעמון', 'שרוול מתרחב', 'שרוול עטלף', 'שרוול פרפר',
  'أكمام جرس', 'كم جرس', 'كم واسع', 'كم فراشة',
  'manga campana', 'manga acampanada', 'manga murciélago',
  'manche cloche', 'manche évasée', 'manche papillon',
  'glockenärmel', 'trompetenärmel', 'fledermausärmel',
  'manica a campana', 'manica svasata', 'manica a pipistrello',
  'manga sino', 'manga boca de sino',
  'trompetmouw', 'vlindermouw',
  'рукав-колокол', 'расклешенный рукав', 'летучая мышь',
  '喇叭袖', '荷叶袖', '蝙蝠袖', '灯笼宽袖',
  'ベルスリーブ', 'フレアスリーブ', 'ドルマンスリーブ',
  '벨소매', '플레어소매', '나팔소매',
  'बेल स्लीव', 'फ्लेयर्ड स्लीव',
]);

/**
 * Detects sleeve structural cut/silhouette.
 * @returns {'standard' | 'raglan' | 'puff' | 'bell' | 'cap' | 'cold_shoulder'}
 */
export function detectSleeveCutStyle({ garmentText = '', garment = null } = {}) {
  const raw = garment?.rawItem || {};
  const ga = garment?.garment_anatomy || raw?.garment_anatomy || null;
  const structured = String(
    ga?.sleeve_cut || ga?.sleeve_style || garment?.sleeve_cut || raw?.sleeve_cut || ''
  ).toLowerCase().trim().replace(/[-\s]+/g, '_');

  if (['standard', 'raglan', 'puff', 'bell', 'cap', 'cold_shoulder'].includes(structured)) {
    return structured;
  }

  const meta = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${meta}`.toLowerCase();

  if (hasUnicodeTerm(text, RE_SLEEVE_CUT_COLD_SHOULDER)) return 'cold_shoulder';
  if (hasUnicodeTerm(text, RE_SLEEVE_CUT_RAGLAN)) return 'raglan';
  if (hasUnicodeTerm(text, RE_SLEEVE_CUT_PUFF)) return 'puff';
  if (hasUnicodeTerm(text, RE_SLEEVE_CUT_BELL)) return 'bell';
  if (ga?.sleeve_length === 'cap' || hasUnicodeTerm(text, RE_SLEEVE_CAP)) return 'cap';
  return 'standard';
}

const RE_GRAPHIC_ALL_OVER = buildUnicodeTermRegex([
  'all-over print', 'all over print', 'allover print', 'all-over', 'allover', 'aop', 'full print', 'repeating print', 'sublimation',
  'floral', 'striped', 'stripes', 'plaid', 'checkered', 'gingham', 'tartan', 'polka dot', 'polka dots', 'camo', 'camouflage', 'tie-dye', 'tie dye', 'leopard', 'zebra', 'animal print', 'paisley', 'herringbone', 'houndstooth', 'argyle', 'geometric print',
  'הדפס מלא', 'הדפס על כל', 'פסים', 'משובץ', 'משבצות', 'פרחוני', 'מנוקד', 'נקודות', 'מנומר', 'הסוואה',
  'طباعة كاملة', 'مخطط', 'منقط', 'مشجر', 'مربعات', 'تمويه',
  'estampado integral', 'estampado completo', 'rayas', 'cuadros', 'floral', 'lunares',
  'imprimé intégral', 'rayé', 'carreaux', 'fleuri', 'pois',
  'allover-print', 'gestreift', 'kariert', 'geblümt', 'gepunktet',
  'stampa integrale', 'righe', 'quadri', 'floreale', 'pois',
  'estampa total', 'listrado', 'xadrez', 'floral', 'poá',
  'all-over print', 'gestreept', 'geruit', 'gebloemd',
  'сплошной принт', 'в полоску', 'в клетку', 'цветочный', 'в горошек',
  '满印', '满版', '条纹', '格子', '碎花', '波点', '迷彩', '扎染',
  '総柄', 'ストライプ', 'ボーダー', 'チェック', '花柄', 'ドット', '迷彩',
  '올오버', '스트라이프', '체크', '플로럴', '도트', '카모',
  'ऑल-ओवर', 'धारीदार', 'चेक्ड', 'फ्लोरल',
]);

const RE_GRAPHIC_CHEST_LEFT = buildUnicodeTermRegex([
  'left chest', 'chest left', 'left-chest', 'pocket logo', 'left pocket', 'chest pocket logo',
  'חזה שמאל', 'בצד שמאל בחזה', 'כיס שמאל', 'לוגו קטן בשמאל',
  'صدر أيسر', 'الصدر الأيسر', 'جيب أيسر',
  'pecho izquierdo', 'bolsillo izquierdo',
  'poitrine gauche', 'poche gauche',
  'brust links', 'linke brust',
  'petto sinistro', 'taschino sinistro',
  'peito esquerdo',
  'linkerborst',
  'слева на груди', 'левый карман',
  '左胸', '左胸口', '左胸口袋',
  '左胸', '左胸ポケット', 'ワンポイント左胸',
  '왼쪽 가슴', '좌측 가슴',
  'बाएं सीने', 'लेफ्ट चेस्ट',
]);

const RE_GRAPHIC_CHEST_RIGHT = buildUnicodeTermRegex([
  'right chest', 'chest right', 'right-chest', 'right pocket logo',
  'חזה ימין', 'בצד ימין בחזה', 'כיס ימין',
  'صدر أيمن', 'الصدر الأيمن',
  'pecho derecho',
  'poitrine droite',
  'brust rechts', 'rechte brust',
  'petto destro',
  'peito direito',
  'rechterborst',
  'справа на груди',
  '右胸', '右胸口',
  '右胸',
  '오른쪽 가슴', '우측 가슴',
  'दाएं सीने', 'राइट चेस्ट',
]);

const RE_GRAPHIC_BACK = buildUnicodeTermRegex([
  'back print', 'back-print', 'back graphic', 'rear print', 'print on back', 'graphic on back', 'back logo', 'large back', 'back artwork',
  'הדפס בגב', 'הדפס גב', 'גרפיקה בגב', 'הדפס אחורי', 'לוגו בגב',
  'طباعة خلفية', 'طباعة على الظهر', 'على الظهر',
  'estampado espalda', 'estampado trasero', 'espalda estampada',
  'imprimé dos', 'imprimé au dos', 'logo dos',
  'rückenprint', 'rückendruck', 'backprint',
  'stampa schiena', 'stampa posteriore',
  'estampa costas', 'estampa nas costas',
  'rugprint', 'opdruk rug',
  'принт на спине', 'рисунок на спине',
  '背后印花', '后背印花', '背印',
  'バックプリント', '背面プリント',
  '등판 프린트', '백프린트', '등 프린트',
  'बैक प्रिंट', 'पीठ पर प्रिंट',
]);

const RE_GRAPHIC_HEM = buildUnicodeTermRegex([
  'hem print', 'hem logo', 'hem tag', 'bottom hem logo', 'lower print', 'border print', 'hem graphic',
  'הדפס בשוליים', 'לוגו בתחתית', 'הדפס בתחתית', 'תווית שוליים',
  'طباعة عند الحافة', 'شعار الحافة',
  'bajo estampado', 'estampado bajo',
  'ourlet imprimé', 'imprimé bas',
  'saumprint', 'saumlogo',
  'stampa orlo',
  'estampa barra', 'na barra',
  'zoomprint',
  'принт по низу', 'по краю',
  '下摆印花', '裙摆印花', '底边印花',
  '裾プリント', '裾ロゴ',
  '밑단 프린트', '밑단 로고',
  'हेम प्रिंट', 'बॉर्डर प्रिंट',
]);

const RE_GRAPHIC_CHEST_CENTER = buildUnicodeTermRegex([
  'graphic tee', 'graphic shirt', 'graphic top', 'graphic hoodie', 'graphic sweatshirt', 'graphic',
  'front print', 'front graphic', 'center chest', 'chest print', 'chest graphic', 'chest logo', 'logo tee', 'logo shirt', 'wordmark', 'slogan tee', 'band tee', 'printed logo', 'print front', 'emblem',
  'הדפס קדמי', 'הדפס בחזה', 'לוגו בחזה', 'חולצת הדפס', 'עם הדפס', 'הדפס', 'לוגו', 'כיתוב',
  'طباعة أمامية', 'شعار أمامي', 'تيشيرت مطبوع', 'مطبوع',
  'estampado frontal', 'estampado pecho', 'camiseta gráfica', 'logotipo frontal',
  'imprimé devant', 'imprimé poitrine', 't-shirt graphique',
  'frontprint', 'frontdruck', 'brustprint', 'logoshirt', 'grafikshirt',
  'stampa frontale', 'stampa petto', 't-shirt grafica',
  'estampa frontal', 'camiseta estampada',
  'voorprint', 'borstprint',
  'принт на груди', 'принт спереди', 'графическая футболка', 'логотип',
  '胸前印花', '正面印花', '印花t恤', '图案t恤', '字母印花',
  'フロントプリント', '胸プリント', 'ロゴt', 'グラフィックt',
  '프론트 프린트', '가슴 프린트', '그래픽 티셔츠', '로고 티셔츠',
  'फ्रंट प्रिंट', 'ग्राफिक टी', 'चेस्ट प्रिंट', 'लोगो टी',
]);

/**
 * Detects graphic / logo / print placement on a garment.
 * @returns {'chest_center' | 'chest_left' | 'chest_right' | 'back' | 'all_over' | 'hem' | 'none'}
 */
export function detectGraphicPlacement({ garmentText = '', garment = null } = {}) {
  const raw = garment?.rawItem || {};
  const ga = garment?.garment_anatomy || raw?.garment_anatomy || null;
  const structured = String(
    ga?.graphic_placement || garment?.graphic_placement || raw?.graphic_placement || ''
  ).toLowerCase().trim().replace(/[-\s]+/g, '_');

  if (['chest_center', 'chest_left', 'chest_right', 'back', 'all_over', 'hem', 'none'].includes(structured)) {
    return structured;
  }

  const meta = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${meta}`.toLowerCase();

  if (hasUnicodeTerm(text, RE_GRAPHIC_CHEST_LEFT)) return 'chest_left';
  if (hasUnicodeTerm(text, RE_GRAPHIC_CHEST_RIGHT)) return 'chest_right';
  if (hasUnicodeTerm(text, RE_GRAPHIC_BACK)) return 'back';
  if (hasUnicodeTerm(text, RE_GRAPHIC_HEM)) return 'hem';
  if (hasUnicodeTerm(text, RE_GRAPHIC_ALL_OVER)) return 'all_over';
  if (hasUnicodeTerm(text, RE_GRAPHIC_CHEST_CENTER)) return 'chest_center';
  return 'none';
}

const ARCHETYPE_SUBTYPE_MATCHERS = [
  // Jewelry & neckwear (specific before generic)
  ['bowtie', buildUnicodeTermRegex([
    'bow tie', 'bow-tie', 'bowtie', 'butterfly tie',
    'פפיון', 'עניבת פרפר',
    'ربطة فراشة', 'فيونكة',
    'pajarita', 'corbata de moño', 'nœud papillon', 'fliege', 'papillon', 'gravata borboleta', 'vlinderdas', 'бабочка', 'галстук-бабочка',
    '领结', '蝶ネクタイ', '보타이', '나비넥타이', 'बो टाई',
  ])],
  ['choker', buildUnicodeTermRegex([
    'choker', 'choker necklace', 'collar necklace',
    "צ'וקר", 'צ׳וקר', 'קולר צוואר',
    'شوكر', 'عقد ضيق',
    'gargantilla', 'ras du cou', 'choker-kette', 'girocollo gioiello', 'gargantilha', 'чокер',
    '项圈', '颈链', 'チョーカー', '초커', 'चोकर',
  ])],
  ['necklace', buildUnicodeTermRegex([
    'necklace', 'pendant', 'locket', 'chain necklace', 'pearl necklace', 'beaded necklace', 'statement necklace', 'collar',
    'שרשרת', 'תליון', 'ענק',
    'قلادة', 'عقد', 'سلسلة',
    'collar', 'colgante', 'collier', 'pendentif', 'halskette', 'kette', 'collana', 'ciondolo', 'colar', 'ketting', 'ожерелье', 'колье', 'кулон', 'подвеска',
    '项链', '吊坠', 'ネックレス', 'ペンダント', '목걸이', '펜던트', 'हार', 'नेकलेस', 'पेंडेंट',
  ])],
  ['earrings', buildUnicodeTermRegex([
    'earring', 'earrings', 'stud earrings', 'hoop earrings', 'drop earrings', 'dangle earrings', 'chandelier earrings',
    'עגיל', 'עגילים',
    'أقراط', 'قرط', 'حلق',
    'pendientes', 'aretes', "boucles d'oreilles", 'boucle d’oreille', 'ohrringe', 'ohrring', 'orecchini', 'brincos', 'oorbellen', 'серьги', 'сережки', 'серьга',
    '耳环', '耳钉', '耳坠', 'ピアス', 'イヤリング', '귀걸이', 'इयररिंग्स', 'झुमके', 'बालियां',
  ])],
  ['bracelet', buildUnicodeTermRegex([
    'bracelet', 'bracelets', 'bangle', 'bangles', 'cuff bracelet', 'tennis bracelet', 'charm bracelet', 'anklet',
    'צמיד', 'צמידים',
    'سوار', 'أساور',
    'pulsera', 'brazalete', 'bracelet', 'jonc', 'armband', 'armreif', 'bracciale', 'braccialetto', 'pulseira', 'armband', 'браслет',
    '手链', '手镯', 'ブレスレット', 'バングル', '팔찌', '뱅글', 'ब्रेसलेट', 'कंगन',
  ])],
  ['ring', buildUnicodeTermRegex([
    'ring', 'rings', 'signet ring', 'cocktail ring', 'wedding band', 'engagement ring', 'band ring',
    'טבעת', 'טבעות',
    'خاتم', 'خواتم',
    'anillo', 'sortija', 'bague', 'anneau', 'anello', 'anel', 'кольцо', 'кольца', 'перстень',
    '戒指', '指环', '指輪', 'リング', '반지', 'अंगूठी',
  ])],
  ['scarf', buildUnicodeTermRegex([
    'scarf', 'scarves', 'neck scarf', 'silk scarf', 'wool scarf', 'knit scarf', 'muffler', 'snood', 'neckerchief',
    'צעיף', 'צעיפים',
    'وشاح', 'سكارف',
    'bufanda', 'fular', 'écharpe', 'echarpe', 'schal', 'sciarpa', 'cachecol', 'sjaal', 'шарф', 'кашне',
    '围巾', '丝巾', 'マフラー', 'スカーフ', '스카프', '목도리', 'स्कार्फ', 'मफलर',
  ])],
  ['shawl', buildUnicodeTermRegex([
    'shawl', 'shawls', 'stole', 'pashmina', 'wrap shawl',
    'שאל', 'שכמייה דקה', 'פשמינה',
    'شال', 'شالات',
    'chal', 'pashmina', 'châle', 'stola', 'scialle', 'xale', 'sjaal omslag', 'шаль', 'палантин', 'пашмина',
    '披肩', '羊绒披肩', 'ショール', 'ストール', '숄', '파슈미나', 'शॉल', 'दुपट्टा',
  ])],
  ['necktie', buildUnicodeTermRegex([
    'necktie', 'cravat', 'tie',
    'עניבה', 'עניבת',
    'ربطة عنق',
    'corbata', 'cravate', 'krawatte', 'cravatta', 'gravata', 'stropdas', 'галстук',
    '领带', 'ネクタイ', '넥타이', 'टाई',
  ])],
  // One-piece full-body / swimwear
  ['jumpsuit', buildUnicodeTermRegex([
    'jumpsuit', 'jumpsuits', 'catsuit', 'boiler suit', 'boilersuit', 'flight suit', 'unitard',
    'אוברול', 'ג׳אמפסוט', "ג'אמפסוט",
    'جمبسوت', 'أفرول',
    'mono', 'combinaison', 'tuta', 'macacão', 'комбинезон',
    '连体裤', '工装连体裤', 'ジャンプスーツ', 'オールインワン', '점프수트', 'जंपसूट',
  ])],
  ['romper', buildUnicodeTermRegex([
    'romper', 'rompers', 'playsuit', 'playsuits',
    'רומפר', 'אוברול קצר', 'פלייסוט',
    'رومبر', 'أفرول قصير',
    'mono corto', 'combishort', 'romper suit', 'pagliaccetto', 'macaquinho', 'ромпер', 'комбинезон-шорты',
    '连体短裤', 'ロンパース', '롬퍼', 'रोम्पर',
  ])],
  ['overalls', buildUnicodeTermRegex([
    'overalls', 'overall', 'dungarees', 'bib overalls', 'pinafore', 'shortalls',
    'סרבל', 'סרבל ג׳ינס', "סרבל ג'ינס",
    'سالوبيت', 'أفرول بحمالات',
    'peto', 'salopette', 'latzhose', 'salopette', 'jardineira', 'tuinbroek', 'комбинезон на лямках', 'сарафан-комбинезон',
    '背带裤', '工装背带裤', 'オーバーオール', 'サロペット', '오버올', '멜빵바지', 'ओवरऑल',
  ])],
  ['bikini', buildUnicodeTermRegex([
    'bikini', 'bikinis', 'two-piece swimsuit', 'bikini top', 'bikini bottom', 'bandeau bikini',
    'ביקיני',
    'بيكيني',
    'bikini', 'biquíni', 'бикини',
    '比基尼', 'ビキニ', '비키니', 'बिकिनी',
  ])],
  ['swimsuit', buildUnicodeTermRegex([
    'swimsuit', 'swimsuits', 'swimwear', 'bathing suit', 'one-piece swimsuit', 'maillot', 'tankini', 'monokini', 'swim trunks', 'board shorts',
    'בגד ים', 'בגדי ים', 'מונוקיני', 'טנקיני',
    'مايوه', 'ملابس سباحة',
    'traje de baño', 'bañador', 'maillot de bain', 'badeanzug', 'costume da bagno', 'maiô', 'badpak', 'купальник',
    '泳衣', '泳装', '水着', 'ワンピース水着', '수영복', '스윔수트', 'स्विमसूट',
  ])],
  ['bodysuit', buildUnicodeTermRegex([
    'bodysuit', 'bodysuits', 'leotard', 'teddy',
    'בגד גוף',
    'بودي سوت', 'ليوتارد',
    'leotardo', 'justaucorps', 'боди', 'леотард',
    '紧身衣', '连体衣', 'ボディスーツ', 'レオタード', '바디수트', '보디슈트', 'बॉडीसूट',
  ])],
  // Capes / Ponchos
  ['cape', buildUnicodeTermRegex([
    'cape', 'capes', 'capelet', 'cloak', 'mantle',
    'שכמיה', 'שכמייה', 'שכמיית',
    'كاب', 'رداء',
    'capa', 'cape', 'umhang', 'mantella', 'накидка', 'кейп', 'плащ-накидка',
    '斗篷', '披风', 'ケープ', 'マント', '케이프', '망토', 'केप',
  ])],
  ['poncho', buildUnicodeTermRegex([
    'poncho', 'ponchos', 'ruana',
    'פונצ׳ו', "פונצ'ו", 'פונצו',
    'بونشو',
    'poncho', 'пончо',
    '斗篷披肩', '墨西哥披风', 'ポンチョ', '판초', 'पोंचो',
  ])],
  // Women's Intimates / Garters & Legwear (check garter BEFORE belt, stockings BEFORE tights)
  ['garter_belt', buildUnicodeTermRegex([
    'garter belt', 'suspender belt', 'thigh garter', 'bridal garter', 'wedding garter', 'leg garter', 'garter', 'garters',
    'חגורת ביריות', 'ביריות', 'בירית', 'בירית ירך',
    'пояс для чулок', 'подвязка', 'strumpfband', 'porte-jarretelles', 'liguero', 'giarrettiera',
    'ガーター', '가터', '吊袜带',
  ])],
  ['leg_warmers', buildUnicodeTermRegex([
    'leg warmers', 'leg warmer', 'חותלות', 'гетры', 'stulpen', 'guêtres', 'calentadores',
    'レッグウォーマー', '레그워머', '袜套',
  ])],
  ['stockings', buildUnicodeTermRegex([
    'thigh-high stockings', 'thigh high stockings', 'stockings', 'stay-ups', 'hold-ups',
    'גרבי ירך', 'גרביוני ירך', 'чулки', 'halterlose strümpfe', 'medias hasta el muslo',
    'ストッキング', '스타킹', '长筒丝袜',
  ])],
  // Legwear / Hosiery
  ['tights', buildUnicodeTermRegex([
    'tights', 'pantyhose', 'sheer tights', 'opaque tights', 'fishnets', 'fishnet tights',
    'גרביונים', 'גרביון',
    'كولون', 'جوارب طويلة', 'شراب طويل',
    'medias', 'leotardos', 'collants', 'collant', 'strumpfhose', 'calze', 'meia-calça', 'panty', 'колготки',
    '连裤袜', '裤袜', '丝袜', '打底袜', 'タイツ', 'パンスト', '타이츠', 'टाइट्स',
  ])],
  ['socks', buildUnicodeTermRegex([
    'socks', 'sock', 'ankle socks', 'crew socks', 'knee socks', 'no-show socks', 'thigh-high socks', 'footies', 'compression socks',
    'גרביים', 'גרב', 'גרבי',
    'جوارب', 'جورب', 'شراب',
    'calcetines', 'chaussettes', 'socken', 'strümpfe', 'calzini', 'meias', 'sokken', 'носки', 'гольфы',
    '袜子', '短袜', '中筒袜', '长筒袜', '靴下', 'ソックス', '양말', 'मोज़े', 'मोजे',
  ])],
  // Existing accessory archetypes
  ['hijab', buildUnicodeTermRegex([
    'hijab', 'khimar', 'shayla', 'niqab', 'chador', 'al-amira', 'tichel', 'mitpachat',
    "חיג'אב", 'חיג׳אב', 'כיסוי ראש', 'טיכל',
    'حجاب', 'خمار', 'شيلة', 'نقاب',
    '히잡', 'ヒジャブ', 'हिजाब',
  ])],
  ['gloves', GLOVE_ROLE_REGEX],
  ['watch', buildUnicodeTermRegex([
    'wristwatch', 'smartwatch', 'watch', 'watches', 'timepiece',
    'שעון יד', 'שעון', 'ساعة', 'montre', 'uhr', 'reloj', 'orologio', 'часы', '手表', '腕時計', '시계',
  ])],
  ['belt', buildUnicodeTermRegex([
    'belt', 'belts', 'waist belt', 'leather belt',
    'חגורה', 'חגורת', 'حزام', 'cinturón', 'ceinture', 'gürtel', 'cintura', 'cinto', 'riem', 'пояс', 'ремень', '腰带', 'ベルト', '벨트',
  ])],
  ['bag', buildUnicodeTermRegex([
    'bag', 'purse', 'tote', 'backpack', 'handbag', 'clutch', 'satchel', 'crossbody',
    'תיק', 'ארנק', 'תרמיל', 'حقيبة', 'شنطة', 'bolso', 'mochila', 'sac', 'tasche', 'borsa', 'сумка', 'рюкзак', '包', 'バッグ', '가방',
  ])],
  ['glasses', buildUnicodeTermRegex([
    'glasses', 'sunglasses', 'eyewear', 'spectacles',
    'משקפיים', 'משקפי', 'نظارات', 'gafas', 'lunettes', 'brille', 'occhiali', 'очки', '眼镜', '眼鏡', 'サングラス', '안경',
  ])],
  // Footwear subtypes
  ['boots', buildUnicodeTermRegex(['boot', 'boots', 'chelsea', 'ankle boot', 'combat boot', 'מגפיים', 'מגפי', 'מגפונים', 'جزمة', 'ботинки', 'сапоги', '靴子', 'ブーツ', '부츠'])],
  ['sandals', buildUnicodeTermRegex(['sandal', 'sandals', 'flip-flop', 'slide', 'slides', 'סנדלים', 'כפכפים', 'صندل', 'сандалии', '凉鞋', 'サンダル', '샌들'])],
  ['heels', buildUnicodeTermRegex(['heels', 'heel', 'stiletto', 'pumps', 'wedge', 'עקבים', 'סטילטו', 'كعب', 'туфли на каблуке', '高跟鞋', 'ヒール', '힐'])],
  ['sneakers', buildUnicodeTermRegex(['sneaker', 'sneakers', 'trainer', 'running shoe', 'סניקרס', 'נעלי ספורט', 'кроссовки', '运动鞋', 'スニーカー', '스니커즈'])],
  // Core apparel subtypes
  ['kurta', RE_KURTA_ARCHETYPE],
  ['kaftan', RE_SLEEVED_CULTURAL_ARCHETYPE],
  ['robe', RE_ROBE_ARCHETYPE],
  ['skirt', RE_SKIRT_TERMS],
  ['shorts', RE_SHORTS_TERMS],
  ['dress', buildUnicodeTermRegex(['dress', 'gown', 'sarafan', 'שמלה', 'שמלת', 'فستان', 'vestido', 'robe', 'kleid', 'abito', 'платье', '连衣裙', 'ドレス', '원피스'])],
  ['pants', buildUnicodeTermRegex(['pants', 'jeans', 'trousers', 'chinos', 'cargo', 'leggings', 'joggers', 'slacks', 'sweatpants', 'מכנסיים', 'מכנס', "ג'ינס", 'טייץ', 'بنطال', 'جينز', 'pantalón', 'pantalon', 'hose', 'pantaloni', 'брюки', 'джинсы', '裤子', '牛仔裤', 'ズボン', '바지'])],
  ['hoodie', buildUnicodeTermRegex(['hoodie', 'hoodies', 'sweatshirt', "קפוצ'ון", 'קפוצ׳ון', 'סווטשירט', 'هودي', 'sudadera', 'худи', '卫衣', 'パーカー', '후드'])],
  ['cardigan', buildUnicodeTermRegex(['cardigan', 'קרדיגן', 'كارديجان', 'cárdigan', 'strickjacke', 'кардиган', '开衫', 'カーディガン', '가디건'])],
  ['blazer', buildUnicodeTermRegex(['blazer', 'suit jacket', 'tuxedo', 'בלייזר', 'מקטורן', 'بليزر', 'sakko', 'americana', 'пиджак', 'блейзер', '西装', 'ブレザー', '블레이저'])],
  ['coat', buildUnicodeTermRegex(['overcoat', 'trench', 'coat', 'parka', 'anorak', 'raincoat', 'puffer', 'מעיל', 'טרנץ', 'פארקה', 'معطف', 'manteau', 'mantel', 'abrigo', 'cappotto', 'пальто', 'плащ', '大衣', '风衣', 'コート', '코트'])],
  ['jacket', buildUnicodeTermRegex(['jacket', 'bomber', 'biker', 'windbreaker', 'denim jacket', "ג'קט", "ז'קט", 'ג׳קט', 'ז׳קט', 'בומבר', 'جاكيت', 'chaqueta', 'veste', 'jacke', 'giacca', 'куртка', '夹克', 'ジャケット', '재킷'])],
  ['vest', buildUnicodeTermRegex(['vest', 'waistcoat', 'gilet', 'וסט', 'ווסט', 'אפודה', 'chaleco', 'weste', 'жилет', '马甲', 'ベスト', '조끼'])],
  ['sweater', buildUnicodeTermRegex(['sweater', 'pullover', 'jumper', 'knit', 'סוודר', 'סריג', 'سويتر', 'كنزة', 'suéter', 'maglione', 'свитер', '毛衣', 'セーター', '스웨터'])],
  ['tank', buildUnicodeTermRegex(['tank', 'tank top', 'camisole', 'cami', 'singlet', 'tube top', 'bandeau', 'גופיה', 'גופייה', 'גופית', 'تانك', 'débardeur', 'canotta', 'regata', 'майка', '背心', '吊带', 'タンクトップ', '탱크탑'])],
  ['tshirt', buildUnicodeTermRegex(['t-shirt', 'tshirt', 't shirt', 'tee', 'polo', 'טי שירט', 'טישרט', 'פולו', 'تي شيرت', 'camiseta', 'футболка', 't恤', 'tシャツ', '티셔츠'])],
  ['shirt', buildUnicodeTermRegex(['shirt', 'blouse', 'oxford', 'button-down', 'button-up', 'חולצה', 'מכופתרת', 'בלוזה', 'قميص', 'camisa', 'chemise', 'hemd', 'camicia', 'рубашка', 'блузка', '衬衫', 'シャツ', '셔츠'])],
];

/**
 * Classifies the fine-grained garment / accessory archetype subtype so 3D geometry builders
 * and Dressing Room coverage logic can dispatch cleanly without colliding on broad slots.
 */
export function detectGarmentArchetypeSubtype({ garmentText = '', rawSlot = '', garment = null } = {}) {
  const raw = garment?.rawItem || {};
  const identity = garment ? resolveGarmentIdentityText(garment) : '';
  const primaryHay = `${garmentText} ${identity}`.toLowerCase();
  const fullHay = garment ? `${primaryHay} ${resolveGarmentMetadataText(garment)}`.toLowerCase() : primaryHay;
  const r = String(rawSlot || garment?.slot || raw?.slot || '').toLowerCase().trim();

  // Structured anatomy / explicit item_type check first when exact match
  const gaSub = String(garment?.garment_anatomy?.archetype || raw?.garment_anatomy?.archetype || '').toLowerCase().trim();
  const directKnown = new Set([
    'jumpsuit', 'romper', 'overalls', 'socks', 'tights', 'stockings', 'leg_warmers', 'garter_belt',
    'cape', 'poncho', 'shawl',
    'swimsuit', 'bikini', 'bodysuit', 'necklace', 'choker', 'earrings', 'bracelet', 'ring',
    'bowtie', 'scarf', 'necktie', 'watch', 'belt', 'bag', 'glasses', 'gloves', 'hijab',
  ]);
  if (directKnown.has(gaSub)) return gaSub;

  const checkHay = (hay) => {
    if (!hay) return null;
    for (const [subtype, regex] of ARCHETYPE_SUBTYPE_MATCHERS) {
      // Avoid matching "ring spun" / "o-ring" / "key ring" as jewelry ring
      if (subtype === 'ring' && /(?:^|[^\p{L}\p{N}])(?:ring\s+spun|o-?ring|d-?ring|key\s*ring)(?=$|[^\p{L}\p{N}])/iu.test(hay)) {
        continue;
      }
      // Avoid matching shirt "collar" as necklace
      if (subtype === 'necklace' && !/(?:necklace|pendant|locket|chain|pearl|beaded|statement\s+necklace|שרשרת|תליון|قلادة|collier|halskette|collana|colar|ketting|ожерелье|колье|项链|ネックレス|목걸이|हार|नेकलेस)/iu.test(hay)) {
        continue;
      }
      if (hasUnicodeTerm(hay, regex)) return subtype;
    }
    return null;
  };

  const fromPrimary = checkHay(primaryHay);
  if (fromPrimary) return fromPrimary;

  if (directKnown.has(r)) return r;

  const fromFull = checkHay(fullHay);
  if (fromFull) return fromFull;

  // Tailored full-body "suit" renders as a 2-legged sleeved jumpsuit archetype rather than a skirted dress
  if (
    r === 'dress' &&
    /(?:^|[^\p{L}\p{N}])suit(?=$|[^\p{L}\p{N}])/iu.test(fullHay) &&
    !/(?:^|[^\p{L}\p{N}])(?:dress|gown|skirt|dirndl|swimsuit|bikini|bodysuit|tracksuit|bath|wet|space|ski|snow|suit\s+(?:jacket|pants|trousers|skirt|vest))(?=$|[^\p{L}\p{N}])/iu.test(fullHay)
  ) {
    return 'jumpsuit';
  }
  // Generic jewelry items without a more specific earring/ring/bracelet keyword render as a necklace
  if (
    /(?:^|[^\p{L}\p{N}])(?:jewelry|jewellery|תכשיט|תכשיטים)(?=$|[^\p{L}\p{N}])/iu.test(fullHay)
  ) {
    return 'necklace';
  }

  if (r === 'headwear') return 'headwear';
  if (r === 'shoes') return 'shoes';
  return 'standard';
}

// ─── Neckline & Collar Style Resolution ───

/**
 * Detects neckline / collar style from garment text, attributes, and slot.
 * Supported types:
 *  - 'strapless': Strapless, tube, corset, bustier, bandeau
 *  - 'sweetheart': Sweetheart neckline (twin-cup arch; preserves straps/cap sleeves when present)
 *  - 'off_shoulder': Off-the-shoulder / bardot / cold-shoulder
 *  - 'v_neck': V-neck, plunging neck
 *  - 'scoop': Scoop neck, low round neck, U-neck
 *  - 'square': Square neck
 *  - 'boat_neck': Boatneck, bateau
 *  - 'halter': Halter neck
 *  - 'high_neck': Turtleneck, mock neck, funnel neck, roll neck
 *  - 'collared': Collared shirt, button-down, polo, mandarin
 *  - 'crew_neck': Round crew neck
 *  - 'standard': Default
 */
export function detectExplicitNecklineStyle({ garmentText = '', garment = null } = {}) {
  const gaNeck = garment?.garment_anatomy?.neckline || garment?.rawItem?.garment_anatomy?.neckline;
  if (gaNeck) {
    const neckMap = {
      crew: 'crew_neck',
      v_neck: 'v_neck',
      open_lapel: 'v_neck',
      scoop: 'scoop',
      square: 'square',
      boat_neck: 'boat_neck',
      off_shoulder: 'off_shoulder',
      collar: 'collared',
      mandarin: 'collared',
      turtleneck: 'high_neck',
      strapless: 'strapless',
      sweetheart: 'sweetheart',
      halter: 'halter',
      one_shoulder: 'one_shoulder',
    };
    if (neckMap[gaNeck]) return neckMap[gaNeck];
  }
  const metaText = garment ? resolveGarmentMetadataText(garment) : '';
  const text = `${garmentText} ${metaText} ${garment?.neckline || ''}`.toLowerCase();
  return detectExplicitNecklineStyleFromText(text, garmentText);
}

export function detectNecklineStyle({ garmentText = '', garment = null } = {}) {
  return detectExplicitNecklineStyle({ garmentText, garment }) || 'crew_neck';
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

const RE_SLEEVELESS_VEST_TERMS =
  /(?:^|[^\p{L}\p{N}])(?:vests?|waistcoats?|gilets?|וסט|ווסט|אפודה|سترة|ستره|جيليه|جليكت|بدون\s*أكمام|weste|chaleco|colete|bodywarmer|жилет|马甲|背心|ベスト|वेस्ट)(?=$|[^\p{L}\p{N}])/iu;

export function isSleevelessVestText(garmentText = '') {
  const s = String(garmentText || '');
  if (/(?:long[\s-]*sleeve|short[\s-]*sleeve|שרוול\s*(?:ארוך|קצר)|كم\s*طويل|كم\s*قصير)/iu.test(s)) {
    return false;
  }
  return RE_SLEEVELESS_VEST_TERMS.test(s);
}

const RE_OUTERWEAR_MIDLAYER_WORDS =
  /(?:(?:^|[^\p{L}\p{N}])(?:hoodies?|sweatshirts?|sweaters?|cardigans?|fleeces?|pullovers?|knitwear|knit|vests?|waistcoats?|gilets?|קפוצ['׳]?ון|קפוצ['׳]?ונים|סוודר|סוודרים|סווטשירט|קרדיגן|פליז|וסט|ווסט|אפודה|سترة|ستره|جيليه|جليكت|هودي|كنزة|weste|chaleco|colete|bodywarmer|sudadera|suéter|felpa|maglione|худи|толстовка|свитер|жилет|हुडी|स्वेटर|वेस्ट)(?=$|[^\p{L}\p{N}])|卫衣|毛衣|马甲|背心|パーカー|セーター|ベスト)/iu;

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
    case 'socks':
      return 6;
    case 'garter':
      return 6.5;
    case 'bottom':
      return 7;
    case 'dress':
      return 9;
    case 'necktie':
      return /(?:scarf|shawl|wrap|stole|pashmina|צעיף|שאל|מטפחת|وشاح|شال|шарф|шаль|围巾|披肩|マフラー|ショール|스카프|숄)/i.test(garmentText) ? 16 : 10;
    case 'belt':
      return 11;
    case 'outerwear':
      if (/(?:^|[^\p{L}\p{N}])(?:cape|capes|poncho|ponchos|שכמי[הת]|פונצ['’׳]?ו|كاب|بونشو|кейп|пончо|斗篷|ケープ|ポンチョ|케이프|판초)(?=$|[^\p{L}\p{N}])/iu.test(garmentText)) {
        return 12.5;
      }
      if (isSleevelessVestText(garmentText)) {
        return 12.2;
      }
      return (isOuterwearCoatShell(garmentText) && !isOuterwearMidLayer(garmentText)) ? 12.5 : 12;
    case 'shoes':
      return /(?:boot|chelsea|מגפיים|מגפי)/i.test(garmentText) ? 14 : 13;
    case 'scarf':
    case 'watch':
    case 'glasses':
    case 'headwear':
    case 'gloves':
    case 'bag':
      return 16;
    case 'accessory':
      if (/(?:^|[^\p{L}\p{N}])(?:socks?|ankle\s*socks?|crew\s*socks?|knee\s*socks?|גרביים|גרב|جوارب|calcetines?|chaussettes?|socken|calzini|meias?|sokken|носки|袜子|靴下|양말|मोज़े)(?=$|[^\p{L}\p{N}])/iu.test(garmentText)) {
        return 6;
      }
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

/**
 * Classifies a sibling inside a closet `group_id` as either:
 *   - `{ kind: 'view', slot: hostSlot }` when it is another camera angle (back/side/top)
 *     of the same garment (e.g. front + back tank top, 4 angles of a hat), OR
 *   - `{ kind: 'set_piece', slot }` when it is a distinct garment belonging to a multi-piece
 *     set/outfit (e.g. 3-piece suit: Blazer + Formal Vest + Dress Pants).
 */
export function classifyGroupMemberRole(hostItem = null, memberItem = null, hostSlot = '') {
  const effHostSlot = String(hostSlot || resolveGarmentSlot(hostItem, hostItem?.category || '') || 'top').toLowerCase();
  if (!memberItem || typeof memberItem === 'string') {
    return { kind: 'view', slot: effHostSlot };
  }

  const hostText = resolveGarmentMetadataText(hostItem || {});
  const memberText = resolveGarmentMetadataText(memberItem);
  const hostSubtype = detectGarmentArchetypeSubtype({
    garmentText: hostText,
    rawSlot: effHostSlot,
    garment: hostItem,
  });
  const memberRawSlot = String(
    resolveGarmentSlot(memberItem, memberItem?.category || '') || ''
  ).toLowerCase();
  const memberSubtype = detectGarmentArchetypeSubtype({
    garmentText: memberText,
    rawSlot: memberRawSlot,
    garment: memberItem,
  });

  // 1. Distinct garment slot (e.g. bottom Dress Pants grouped with outerwear Blazer)
  if (memberRawSlot && memberRawSlot !== effHostSlot) {
    return { kind: 'set_piece', slot: memberRawSlot };
  }

  // 2. Formal vest stored under category "Outerwear" grouped with a blazer/jacket/coat:
  //    route the vest as 'mid_layer' (renders at 12.2 between base shirt 8 and outer blazer 12.5)
  if (
    memberSubtype === 'vest' &&
    effHostSlot === 'outerwear' &&
    hostSubtype !== 'vest'
  ) {
    return { kind: 'set_piece', slot: 'mid_layer' };
  }

  // 3. Symmetrical case: blazer/jacket/coat grouped under a vest host
  if (
    hostSubtype === 'vest' &&
    memberRawSlot === 'outerwear' &&
    ['blazer', 'jacket', 'coat'].includes(memberSubtype)
  ) {
    return { kind: 'set_piece', slot: 'outerwear' };
  }

  return { kind: 'view', slot: effHostSlot };
}
