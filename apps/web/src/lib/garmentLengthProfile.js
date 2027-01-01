/**
 * Pure, zero-THREE multilingual length, cut, headwear regex & silhouette profile module.
 * Extracted from garmentBuilder3D.js to break the garmentSilhouette.js <-> garmentBuilder3D.js cycle.
 */
import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch.js';
import {
  RE_KURTA_ARCHETYPE,
  RE_SLEEVED_CULTURAL_ARCHETYPE,
  RE_ROBE_ARCHETYPE,
  RE_TUNIC_CUT,
  RE_BLAZER_JACKET_CUT,
  RE_EXPLICIT_LONG_COAT,
} from './garmentClassifier';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function median(arr) {
  if (!arr || !arr.length) return 0;
  const s = arr.toSorted((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) * 0.5;
}

export function percentile(arr, q) {
  if (!arr || !arr.length) return 0;
  const s = arr.toSorted((a, b) => a - b);
  const idx = clamp((s.length - 1) * q, 0, s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

// ─── Multilingual Unicode Matchers (All 13 DressApp Languages) ───

export const RE_MINI_LENGTH = buildUnicodeTermRegex([
  'mini', 'micro', 'minidress', 'mini dress', 'mini-dress', 'mini_dress',
  'mini skirt', 'mini-skirt', 'mini_skirt', 'miniskirt', 'short dress', 'short skirt',
  'מיני', 'קצרה', 'קצרצרה', 'שמלת מיני', 'שמלה קצרה', 'חצאית מיני', 'חצאית קצרה',
  'ميني', 'قصير', 'قصيرة', 'فستان قصير', 'تنورة قصيرة',
  'corta', 'corto', 'minifalda', 'minivestido', 'vestido corto', 'falda corta',
  'courte', 'court', 'mini-robe', 'minijupe', 'robe courte', 'jupe courte',
  'kurz', 'kurze', 'minikleid', 'minirock',
  'minigonna', 'abito corto', 'gonna corta',
  'curta', 'curto', 'minissaia',
  'korte', 'kort', 'minirok', 'kort jurkje',
  'мини', 'короткая', 'короткое', 'мини-юбка', 'короткое платье',
  '迷你', '超短', '短裙', '短款', '超短裙',
  'ミニ', 'ミニスカート', 'ミニドレス', 'ショートドレス',
  '미니', '미니스커트', '미니드레스', '숏',
]);

export const RE_KNEE_LENGTH = buildUnicodeTermRegex([
  'knee', 'knee-length', 'knee length', 'knee_length',
  'ברך', 'עד הברך', 'אורך ברך', 'לברך',
  'ركبة', 'للركبة',
  'rodilla', 'genou', 'knie', 'ginocchio', 'joelho', 'до колена', 'колено',
  '及膝', '膝丈', '무릎',
]);

export const RE_ABOVE_KNEE_LENGTH = buildUnicodeTermRegex([
  'above-knee', 'above knee', 'above the knee',
  'מעל הברך', 'au-dessus du genou', 'über dem knie', 'encima de la rodilla', 'sopra il ginocchio',
  'acima do joelho', 'выше колена', '膝上', '무릎 위',
]);

export const RE_BELOW_KNEE_LENGTH = buildUnicodeTermRegex([
  'below-knee', 'below knee', 'below the knee', 'sub-knee', 'past the knee', 'past knee',
  'מתחת לברך', 'עד מתחת לברך', 'sous le genou', 'unter dem knie', 'bajo la rodilla',
  'sotto il ginocchio', 'abaixo do joelho', 'ниже колена', '过膝', '膝下', '무릎 아래',
]);

export const RE_ANKLE_CULTURAL_ARCHETYPE = buildUnicodeTermRegex([
  'kaftan', 'caftan', 'thobe', 'galabiya', 'jalabiya', 'abaya', 'evening gown', 'wedding dress', 'ballgown', 'ball gown',
  'כפתן', 'גלבייה', 'גלביה', 'עבאיה', 'תוב', 'שמלת ערב', 'שמלת כלה',
  'قفطان', 'جلابية', 'عباية', 'فستان سهرة',
]);

export const RE_MIDI_LENGTH = buildUnicodeTermRegex([
  'midi', 'tea-length', 'tea length', 'tea_length', 'calf', 'calf-length', 'mid-calf',
  'מידי', 'אמצע שוק', 'תלת רבעי',
  'ميدي', 'متوسط الطول',
  'מידי', 'миди',
  '中长', '中长款', '中裙',
  'ミディ', 'ミモレ',
  '미디',
]);

export const RE_EXPLICIT_MAXI_LENGTH = buildUnicodeTermRegex([
  'maxi', 'maxidress', 'maxi dress', 'maxi-dress', 'maxi_dress',
  'maxi skirt', 'maxi-skirt', 'maxi_skirt', 'floor-length', 'floor length', 'floor_length',
  'ankle-length', 'ankle length', 'full length', 'full-length', 'long dress', 'long skirt',
  'gown', 'ballgown', 'ball gown', 'evening gown', 'evening dress', 'wedding dress',
  'kaftan', 'caftan', 'abaya', 'galabiya', 'jalabiya', 'thobe', 'saree', 'sari', 'lehenga', 'jumpsuit',
  'מקסי', 'שמלת מקסי', 'שמלה ארוכה', 'חצאית מקסי', 'חצאית ארוכה', 'עד הרצפה', 'קרסול', 'עד הקרסול', 'שמלת ערב', 'כפתן', 'גלבייה', 'גלביה', 'עבאיה', 'אוברול',
  'ماكسي', 'فستان طويل', 'تنورة طويلة', 'عباية', 'قفطان', 'جلابية', 'جمبسوت', 'بطول الكاحل', 'طويلة جداً',
  'vestido largo', 'falda larga', 'hasta los tobillos', 'hasta el suelo', 'vestido de noche',
  'robe longue', 'jupe longue', 'robe de soirée',
  'maxikleid', 'maxirock', 'knöchellang', 'abendkleid', 'bodenlang',
  'abito lungo', 'gonna lunga', 'alla caviglia', 'abito da sera',
  'vestido longo', 'saia longa', 'até o tornozelo',
  'maxijurk', 'maxirok', 'enkellang', 'avondjurk',
  'макси', 'в пол', 'до щиколотки', 'вечернее платье', 'длинная юбка', 'длинное платье',
  '长裙', '及踝', '拖地', '礼服', '晚礼服', '长连衣裙',
  'マキシ', 'ロングドレス', 'ロングスカート', 'マキシ丈',
  '맥시', '롱드레스', '롱스커트', '발목 길이', '이브닝드레스',
]);

const RE_SLEEVE_LENGTH_MODIFIERS = /(?:^|[^\p{L}\p{N}])(?:(?:long|short|full|mid|three[-\s]?quarter|3\/4|half|cap|elbow)[-\s]*sleeve(?:d|s)?|שרוולי(?:ם)?\s*(?:ארוכ(?:ים|ות)?|ארוך|קצר(?:ים|ות)?|קצר|באורך\s*מלא|שלושת\s*רבעי|3\/4)|(?:ארוכ(?:ים|ות)?|קצר(?:ים|ות)?)\s*שרוול|كم\s*(?:طويل|قصير)|أكمام\s*(?:طويلة|قصيرة)|بأكمام\s*(?:طويلة|قصيرة)|mangas?\s*(?:largas?|cortas?|longas?|curtas?)|manches?\s*(?:longues?|courtes?)|manic(?:a|he)\s*(?:lung(?:a|he)|cort(?:a|e))|(?:lang|kurz)arm\p{L}*|langärm\p{L}*|lange\s*(?:mouwen|ärmel)|kurze\s*ärmel|длинн\p{L}*\s*рукав\p{L}*|коротк\p{L}*\s*рукав\p{L}*|长袖|短袖|長袖|半袖|긴팔|반팔)(?=$|[^\p{L}\p{N}])/giu;

const RE_STANDARD_SHIRT_OR_TEE = /(?:^|[^\p{L}\p{N}])(?:t-?shirts?|tshirt|tees?|tanks?|tank\s*tops?|singlets?|camisoles?|camis?|polos?|sweatshirts?|hoodies?|henleys?|pullovers?|sweaters?|blouses?|shirts?|חולצ(?:ה|ת|ות)|גופי(?:ה|יה|ית|יות)|טי\s*שירט|סווטשירט|סווטשרט|קפוצ['’׳]?ון|סוודר)(?=$|[^\p{L}\p{N}])/iu;

const RE_EXPLICIT_SLEEVELESS_PROFILE = /(?:^|[^\p{L}\p{N}])(?:sleeveless|tank(?:\s*tops?)?|singlet|vest|waistcoat|gilet|tube\s*top|camisole|cami|halter|strapless|bandeau|bustier|corset|[הו]?(?:גופי(?:ה|יה|ית|יות)|אפודה|וסט|סטרפלס|מחוך)|ללא\s*שרוולים|sin\s*mangas|sans\s*manches|ärmellos|بدون\s*أكمام)(?=$|[^\p{L}\p{N}])/iu;

export function stripSleeveLengthPhrases(text) {
  return String(text || '').replace(RE_SLEEVE_LENGTH_MODIFIERS, ' ').replace(/\s+/g, ' ').trim();
}

export const RE_MAXI_LENGTH = buildUnicodeTermRegex([
  'maxi', 'maxidress', 'maxi dress', 'maxi-dress', 'maxi_dress',
  'maxi skirt', 'maxi-skirt', 'maxi_skirt', 'floor-length', 'floor length', 'floor_length',
  'ankle-length', 'ankle length', 'full length', 'full-length', 'long dress', 'long skirt',
  'gown', 'ballgown', 'ball gown', 'evening gown', 'evening dress', 'wedding dress',
  'kaftan', 'caftan', 'abaya', 'galabiya', 'jalabiya', 'thobe', 'saree', 'sari', 'lehenga', 'jumpsuit',
  'מקסי', 'ארוכה', 'ארוך', 'שמלת מקסי', 'שמלה ארוכה', 'חצאית מקסי', 'חצאית ארוכה', 'עד הרצפה', 'קרסול', 'שמלת ערב', 'כפתן', 'גלבייה', 'גלביה', 'עבאיה', 'אוברול',
  'ماكسي', 'طويل', 'طويلة', 'فستان طويل', 'تنورة طويلة', 'سهرة', 'عباية', 'قفطان', 'جلابية', 'جمبسوت',
  'larga', 'largo', 'vestido largo', 'falda larga', 'tobillo', 'vestido de noche',
  'longue', 'long', 'robe longue', 'jupe longue', 'cheville', 'robe de soirée',
  'lang', 'lange', 'maxikleid', 'maxirock', 'knöchellang', 'abendkleid', 'bodenlang',
  'lunga', 'lungo', 'abito lungo', 'gonna lunga', 'caviglia', 'abito da sera',
  'longa', 'longo', 'tornozelo', 'vestido longo', 'saia longa',
  'lange', 'lang', 'maxijurk', 'maxirok', 'enkel', 'avondjurk',
  'макси', 'длинная', 'длинное', 'в пол', 'до щиколотки', 'вечернее платье', 'длинная юбка',
  '长款', '长裙', '及踝', '拖地', '礼服', '晚礼服', '长连衣裙',
  'マキシ', 'ロング', 'ロングドレス', 'ロングスカート', 'アンクル', 'マキシ丈',
  '맥시', '롱', '롱드레스', '롱스커트', '앵클', '이브닝드레스',
]);

export const RE_PENCIL_CUT = buildUnicodeTermRegex([
  'pencil', 'sheath', 'column', 'bodycon', 'fitted', 'slim', 'slim-fit', 'slim fit', 'tight', 'narrow', 'straight', 'tube', 'wiggle',
  'עיפרון', 'עפרון', 'חצאית עיפרון', 'שמלת עיפרון', 'ישרה', 'ישר', 'צמודה', 'צמוד', 'הדוקה', 'גזרה ישרה', 'גזרה צמודה', 'סקיני',
  'قلم رصاص', 'ضيقة', 'ضيق', 'مستقيمة', 'مستقيم',
  'lápiz', 'lapiz', 'tubo', 'recta', 'recto', 'ajustada', 'ajustado', 'ceñida', 'ceñido', 'entallada',
  'crayon', 'fourreau', 'droite', 'droit', 'moulante', 'moulant', 'cintrée', 'tube',
  'bleistift', 'etui', 'etuikleid', 'gerade', 'eng', 'figurbetont',
  'matita', 'tubino', 'dritto', 'dritta', 'aderente', 'stretto',
  'lápis', 'lapis', 'reto', 'reta', 'justo', 'justa',
  'koker', 'kokerrok', 'recht', 'rechte', 'aansluitend', 'strak',
  'карандаш', 'футляр', 'прямая', 'прямое', 'облегающая', 'облегающее', 'узкая', 'в обтяжку',
  '铅笔', '包臀', '直筒', '修身', '紧身',
  'ペンシル', 'タイト', 'ストレート', 'タイトスカート', 'Iライン',
  '펜슬', '타이트', '슬림', '일자', 'H라인',
]);

export const RE_ALINE_FLARE_CUT = buildUnicodeTermRegex([
  'a-line', 'a line', 'aline', 'flared', 'flare', 'skater', 'swing', 'trapeze', 'circle', 'circle skirt',
  'pleated', 'plisse', 'plissé', 'ruffled', 'tiered', 'ball gown', 'ballgown', 'princess', 'fit and flare', 'fit & flare',
  'גזרת a', 'גזרה מתרחבת', 'מתרחבת', 'מתרחב', 'מתנפנפת', 'פעמון', 'סקייטר', 'פליסה', 'קפלים', 'טרפז', 'גזרת פעמון',
  'واسعة', 'متسعة', 'منفوشة', 'بليسيه', 'كسرات', 'كلوش',
  'evasé', 'acampanada', 'acampanado', 'plisada', 'plisado', 'corte en a', 'vuelo',
  'évasée', 'évasé', 'trapèze', 'patineuse', 'plissée', 'plissé', 'ample',
  'a-linie', 'ausgestellt', 'tellerrock', 'faltenrock', 'plissee', 'weit',
  'svasato', 'svasata', 'ruota', 'plissettata', 'plissettato', 'a ruota',
  'evasê', 'rodada', 'godê', 'plissada', 'corte a',
  'a-lijn', 'uitlopend', 'uitlopende', 'geplooid', 'plooirok',
  'а-силуэт', 'клеш', 'клёш', 'расклешенная', 'расклешенное', 'пышная', 'пышное', 'солнце', 'плиссе', 'трапеция',
  'a字', '伞裙', '百褶', '蓬蓬', '大摆', '荷叶边', '蛋糕裙',
  'aライン', 'フレア', 'サーキュラー', 'プリーツ',
  'a라인', '플레어', '플리츠',
]);

export const RE_MERMAID_CUT = buildUnicodeTermRegex([
  'mermaid', 'fishtail', 'trumpet',
  'בת ים', 'זנב דג', 'טרומפט', 'חצוצרה',
  'حورية', 'حورية البحر',
  'sirena', 'trompeta', 'sirène', 'trompette', 'meerjungfrau', 'sereia', 'zeemeermin', 'русалка', 'годе',
  '鱼尾', 'マーメイド', '머메이드',
]);

export const RE_WRAP_OR_SLIT = buildUnicodeTermRegex([
  'slit', 'high slit', 'side slit', 'front slit', 'wrap', 'surplice',
  'שסע', 'מעטפת', 'שמלת מעטפת', 'חצאית מעטפת', 'שסע בצד', 'שסע קדמי',
  'شق', 'فتحة', 'لف',
  'abertura', 'raja', 'cruzado', 'cruzada', 'fente', 'portefeuille', 'schlitz', 'wickel',
  'spacco', 'avvolgente', 'fenda', 'transpassado', 'split', 'overslag', 'разрез', 'запах',
  '开叉', '裹身', 'スリット', 'ラップ', '슬릿', '랩',
]);

export const RE_ONE_SHOULDER = buildUnicodeTermRegex([
  'one-shoulder', 'one shoulder', 'asymmetrical', 'asymmetric',
  'כתף אחת', 'אסימטרי', 'אסימטרית',
  'كتف واحد', 'غير متماثل',
  'un hombro', 'asimétrico', 'asymétrique', 'eine schulter', 'asymmetrisch',
  'monospalla', 'um ombro só', 'één schouder', 'одно плечо', 'асимметричное',
  '单肩', '斜肩', '不对称', 'ワンショルダー', '원숄더', '언밸런스',
]);

export const RE_SWEETHEART_CUT = buildUnicodeTermRegex([
  'sweetheart', 'bustier', 'corset', 'push-up', 'push up',
  'קורסט', 'מחוך', 'בוסטייה', 'מחשוף לב',
  'كورسيه', 'مشد', 'بوستير',
  'corazón', 'cœur', 'coeur', 'herzausschnitt', 'cuore', 'корсет', 'сердечком',
  '抹胸', 'ハート', '코르셋',
]);

export const RE_BALLGOWN_CUT = buildUnicodeTermRegex([
  'ball gown', 'ballgown', 'ball-gown', 'ball dress', 'ball dresses', 'princess dress', 'princess gown', 'quinceanera', 'quinceañera',
  'prom gown', 'prom dress', 'שמלת נשף', 'שמלות נשף', 'бальное платье', '蓬蓬裙', 'プリンセスライン',
]);

export const RE_FIT_AND_FLARE_CUT = buildUnicodeTermRegex([
  'fit and flare', 'fit & flare', 'fit-and-flare', 'skater dress', 'skater', 'swing dress',
  'שמלת סקייטר', 'שמלה מתרחבת',
]);

export const RE_EMPIRE_CUT = buildUnicodeTermRegex([
  'empire', 'empire waist', 'empire-waist', 'empire dress', 'empire gown',
  'שמלת אמפייר', 'ампир',
]);

export const RE_BODYCON_CUT = buildUnicodeTermRegex([
  'bodycon', 'bandage dress', 'שמלת בודיקון', 'облегающее платье',
]);

export const RE_SHIFT_CUT = buildUnicodeTermRegex([
  'shift dress', 'tent dress', 'trapeze dress', 'sack dress', 'babydoll',
]);

export const RE_OFF_SHOULDER_CUT = buildUnicodeTermRegex([
  'off-shoulder', 'off shoulder', 'off-the-shoulder', 'off the shoulder', 'bardot', 'cold-shoulder', 'cold shoulder',
  'כתפיים חשופות', 'أكتاف مكشوفة', 'schulterfrei', 'hombros descubiertos', 'épaules dénudées',
  'spalle scoperte', 'オフショルダー', '오프숄더', 'открытые плечи', '露肩',
]);

export const RE_STRAPLESS_CUT = buildUnicodeTermRegex([
  'strapless', 'tube', 'tube top', 'bandeau', 'bustier', 'corset',
  'סטרפלס', 'בנדו', 'קורסט', 'מחוך', 'בוסטייה', 'טיוב',
  'بدون حمالات', 'كورسيه', 'مشد',
  'sans bretelles', 'trägerlos', 'korsett', 'palabra de honor', 'senza spalline',
  'sem alças', 'tomara que caia', 'strapless', 'без бретелей', 'бандо',
  '无肩带', '抹胸', 'ベアトップ', '스트랩리스',
]);

export const RE_CROP_TOP_CUT = buildUnicodeTermRegex([
  'crop', 'cropped', 'crop top', 'bralette', 'bra top', 'sports bra', 'bandeau', 'belly top', 'bolero', 'shrug',
  'קרופ', 'טופ קצר', 'חולצת בטן', 'ברלט', 'בולרו', 'עליונית קצרה', 'חזייה', 'חזיה', 'גוזייה', 'גוזיה',
  'قصير', 'توب قصير',
  'court', 'corto', 'corto top', 'bauchfrei', 'укороченная', 'кроп', 'бралетт', 'болеро',
  '露脐', '短款', 'クロップ', 'ショート', '크롭',
]);

export const RE_COAT_OUTER_CUT = buildUnicodeTermRegex([
  'overcoat', 'trench', 'trenchcoat', 'trench coat', 'duster', 'coat', 'parka',
  'anorak', 'raincoat', 'mac', 'peacoat', 'robe', 'kimono', 'cardigan', 'puffer',
  'מעיל', 'טרנץ', 'פארקה', 'אנורק', 'קרדיגן', 'קימונו', 'חלוק', 'מעיל גשם', 'מעיל צמר', 'מעיל פוך',
  'מעיל', 'טרנץ', 'מנטו', 'קרדיגן',
  'معطف', 'باركا', 'كارديجان',
  'manteau', 'mantel', 'abrigo', 'cappotto', 'casaco', 'jas', 'пальто', 'плащ', 'пуховик',
  '大衣', '风衣', '开衫', 'コート', 'トレンチ', '코트', '가디건',
]);

export const RE_HOODED_ITEM = buildUnicodeTermRegex([
  'hoodie', 'hooded', 'zip hoodie', 'pullover hood', 'parka', 'anorak', 'duffle coat',
  'קפוצ׳ון', "קפוצ'ון", 'קפוצון', 'עם כובע', 'פארקה', 'אנורק',
  'هودي', 'بغطاء رأس',
  'capuche', 'kapuze', 'capucha', 'cappuccio', 'капюшон', 'худи', 'толстовка',
  '连帽', '卫衣', 'フード', 'パーカー', '후드',
]);

export const RE_HOODIE_SWEATSHIRT_CUT = buildUnicodeTermRegex([
  'hoodie', 'hoodies', 'zip hoodie', 'zip-up hoodie', 'zip up hoodie', 'pullover hoodie',
  'sweatshirt', 'sweatshirts', 'pullover', 'fleece',
  'קפוצ׳ון', "קפוצ'ון", 'קפוצון', 'הודי', 'הודיס', 'סווטשירט', 'סווטשרט', 'פליז',
  'هودي', 'سويت شيرت',
  'sudadera', 'sweat à capuche', 'kapuzenpullover', 'felpa', 'moletom',
  'худи', 'толстовка', 'свитшот',
  '卫衣', '连帽卫衣', 'パーカー', 'スウェット', '후드', '후드티', '맨투맨',
]);

export const RE_HAT_TRAPPER = buildUnicodeTermRegex([
  'trapper', 'trapper hat', 'ushanka', 'aviator hat', 'bomber hat', 'trooper hat', 'earflap', 'ear flap', 'fur hat',
  'כובע טייס', 'כובע פרווה', 'כובע אוזניים', 'כובע ציידים', 'אושנקה', 'טראפר',
  'قبعة صياد', 'قبعة فراء', 'قبعة فرو', 'أوشانكا',
  'chapka', 'bonnet trappeur', 'trappeur', 'gorro trampero', 'gorro con orejeras', 'gorro de aviador',
  'fliegermütze', 'fellmütze', 'ohrenklappenmütze', 'pelzmütze', 'colbacco', 'cappello da aviatore',
  'pilotenmuts', 'bontmuts', 'ушанка', 'шапка-ушанка', 'меховая шапка',
  '雷锋帽', '护耳帽', '飞行员帽', 'フライトキャップ', 'パイロットキャップ', 'ロシア帽', '트래퍼햇', '군밤모자',
]);

export const RE_HAT_LEGIONNAIRE = buildUnicodeTermRegex([
  'legionnaire', 'legionnaire hat', 'legionnaire cap', 'sahara cap', 'sahara hat', 'neck flap', 'sun flap', 'cape hat', 'neck drape', 'flap cap', 'kepi',
  'neck shield', 'neck cover', 'neck protection', 'neck curtain', 'back flap', 'nape flap', 'nape shield', 'nape protection', 'flap hat',
  'כובע לגיונר', 'כובע ליגיונר', 'לגיונר', 'מגן עורף', 'מצחייה עם מגן עורף', 'כובע סהרה',
  'כיסוי עורף', 'כיסוי לעורף', 'הגנה לעורף', 'הגנה מלאה לעורף', 'הגנת עורף', 'בד עורף', 'כיסוי צוואר', 'מגן צוואר', 'כיסוי רחב מאחור',
  'قبعة صحراوية', 'قبعة بحماية رقبة',
  'casquette saharienne', 'saharienne', 'casquette légionnaire', 'képi',
  'gorra sahariana', 'gorra legionario', 'gorra con cubrenuca', 'cubrenuca',
  'nackenschutz', 'schirmmütze mit nackenschutz', 'cappello legionario', 'cappello sahariano',
  'кепка с защитой шеи', 'сахарка', '防晒护颈帽', '护颈帽', '护颈遮阳帽', 'たれ付き帽子', '日除け帽子', 'フラップキャップ', '플랩캡', '목가리개 모자',
]);

export const RE_HAT_HIKING_WIDE_BRIM = buildUnicodeTermRegex([
  'wide brim', 'wide-brim', 'wide brimmed', 'hiking', 'safari', 'boonie', 'bush hat',
  'sun hat', 'sunhat', 'outdoor hat', 'trail hat',
  'כובע טיולים', 'כובע שטח', 'כובע ספארי', 'רחב שוליים', 'שוליים רחבים', 'כובע שמש',
  'chapeau safari', 'sonnenhut', 'sombrero safari', 'પાઘડી', 'панама туристическая', '渔夫防晒帽', 'サファリハット',
]);

export const RE_HAT_NEWSBOY = buildUnicodeTermRegex([
  'newsboy', 'newsboy cap', 'newsboy hat', 'baker boy', 'bakerboy', 'gatsby', 'gatsby cap',
  'cabbie', 'cabbie cap', '8-panel', 'eight panel', 'applejack', 'poorboy', 'peaky', 'peaky blinders',
  'כובע ניוזבוי', 'כובע גטסבי', 'כובע קסקט נפוח',
  'casquette gavroche', 'gavroche', 'ballonmütze', 'gorra gavroche', 'coppola otto spicchi',
  'кепка-восьмиклинка', 'восьмиклинка', '报童帽', '八角帽', 'キャスケット', '뉴스보이캡', '팔각모',
]);

export const RE_HAT_FLAT_CAP = buildUnicodeTermRegex([
  'flat cap', 'flat-cap', 'flatcap', 'ivy cap', 'driver cap', 'driving cap',
  'scally', 'duckbill', 'tweed cap',
  'קסקט', 'כובע קסקט', 'כובע נהג', 'כובע שטוח', 'כובע טוויד',
  'schiebermütze', 'casquette plate', 'gorra plana', 'coppola', 'кепка плоская',
  'ハンチング', '鸭舌帽', '헌팅캡',
]);

export const RE_HAT_FASCINATOR = buildUnicodeTermRegex([
  'fascinator', 'פסינייטור', 'כובעון ערב', 'фасинатор', 'ファシネーター', '패시네이터',
]);

export const RE_HAT_PILLBOX = buildUnicodeTermRegex([
  'pillbox', 'pillbox hat', 'פילבוקס', 'шляпка-таблетка', 'шляпка таблетка', 'ピルボックス',
]);

export const RE_HAT_CLOCHE = buildUnicodeTermRegex([
  'cloche', 'cloche hat', 'קלוש', 'клош', 'クローシュ',
]);

export const RE_HAT_BOATER = buildUnicodeTermRegex([
  'boater', 'boater hat', 'בואטר', 'канотье', 'カンカン帽',
]);

export const RE_HAT_SUN_FLOPPY = buildUnicodeTermRegex([
  'sun hat', 'sunhat', 'floppy hat', 'floppy', 'straw hat', 'beach hat', 'wide brim', 'wide-brim',
  'כובע שמש', 'כובע קש', 'שוליים רחבים', 'соломенная шляпа', '麦わら帽子', '草帽', '밀짚모자',
]);

export const RE_HAT_VISOR = buildUnicodeTermRegex([
  'sun visor', 'tennis visor', 'golf visor', 'open-top visor', 'open top visor',
  'מצחיית שמש', 'מצחיית טניס', 'מצחיית גולף', 'козырек от солнца', 'サンバイザー', '선바이저',
]);

export const RE_HAT_BUCKET = buildUnicodeTermRegex([
  'bucket hat', 'bucket', 'כובע דלי', 'כובע טמבל', 'панама', 'バケットハット', '버킷햇', '渔夫帽',
]);

export const RE_HAT_CAP_EXPLICIT = buildUnicodeTermRegex([
  'baseball cap', 'baseball', 'trucker', 'snapback', 'dad hat', 'strapback',
  'בייסבול', 'כובע מצחייה בייסבול', 'قبعة بيسبول',
  'бейсболка', '棒球帽', '野球帽', '야구모자',
]);

export const RE_HAT_CAP = buildUnicodeTermRegex([
  'baseball cap', 'baseball', 'trucker', 'snapback', 'cap', 'visor',
  'מצחייה', 'מצחיה', 'בייסבול', 'כובע מצחייה',
  'كاب', 'قبعة بيسبول',
  'casquette', 'gorra', 'kappe', 'schirmmütze', 'berretto', 'boné', 'pet', 'бейсболка', 'кепка',
  '棒球帽', '鸭舌帽', 'キャップ', '野球帽', '야구모자', '캡',
]);

export const RE_HAT_BEANIE = buildUnicodeTermRegex([
  'beanie', 'knit hat', 'watch cap', 'toque', 'tuque', 'pom-pom', 'pom pom', 'skullcap', 'kippah', 'yarmulke',
  'כובע צמר', 'כובע גרב', 'כיפה',
  'قبعة صوف', 'طاقية',
  'bonnet', 'gorro', 'mütze', 'strickmütze', 'zuccotto', 'touca', 'muts', 'шапка', 'вязаная',
  '针织帽', '毛线帽', 'ニット帽', '비니', '니트모자',
]);

export const RE_HAT_BERET = buildUnicodeTermRegex([
  'beret', 'ברט', 'بيريه', 'béret', 'boina', 'baskenmütze', 'basco', 'берет', '贝雷帽', 'ベレー帽', '베레모',
]);

export const RE_HAT_COWBOY = buildUnicodeTermRegex([
  'cowboy', 'stetson', 'western hat', 'cattleman', 'קאובוי', 'בוקר', 'בוקרים', 'رعاة البقر',
  'vaquero', 'cowboyhut', 'ковбойская', '牛仔帽', 'カウボーイハット', '카우보이',
]);

export const RE_HAT_HEADBAND = buildUnicodeTermRegex([
  'headband', 'headbands', 'head band', 'sweatband', 'sweatbands', 'hairband', 'hairbands', 'hair band',
  'bandeau', 'stirnband',
  'סרט ראש', 'סרט זיעה', 'קשת',
  'عصابة رأس', 'повязка', '发带', 'ヘアバンド', '헤어밴드',
]);

export const RE_HAT_BANDANA = buildUnicodeTermRegex([
  'bandana', 'bandanas', 'bandanna', 'bandannas', 'do-rag', 'dorag', 'durag', 'kerchief',
  'בנדנה', 'בנדנות', 'باندانا', 'бандана', '头巾', 'バンダナ', '반다나',
]);

export const RE_HAT_HIJAB = buildUnicodeTermRegex([
  'hijab', 'hijabs', 'khimar', 'khimars', 'shayla', 'shaylas', 'sheila', 'sheilas',
  'niqab', 'niqabs', 'chador', 'chadors', 'al-amira', 'alamira', 'jilbab',
  'tudung', 'hiyab', 'hidschab', 'hijabista',
  'חיג׳אב', "חיג'אב", 'חיגאב', "חג'אב", 'כימאר', 'חימאר', 'שיילה', 'ניקאב', 'צ׳אדור', "צ'אדור", 'ג׳ילבאב',
  'حجاب', 'خمار', 'شيلة', 'نقاب', 'شادور', 'جلباب', 'أميرة',
  'хиджаб', 'химар', 'шейла', 'никаб', 'чадра', 'джильбаб',
  '히잡', '니캅', '차도르', 'ヒジャブ', 'ニカブ', 'チャドル',
  '希贾布', '盖头', '吉里巴甫', 'निقاب', 'हिजाब',
]);

export const RE_HAT_HEADSCARF = buildUnicodeTermRegex([
  'headscarf', 'head scarf', 'head wrap', 'headwrap',
  'tichel', 'mitpachat', 'turban', 'hijab', 'keffiyeh', 'kaffiyeh', 'shemagh', 'ghutra',
  'מטפחת', 'כיסוי ראש', 'טורבן', 'טיכל', 'כאפייה', 'כאפיה', 'חיג׳אב', "חיג'אב",
  'حجاب', 'توربان', 'منديل', 'كوفية', 'شماغ', 'غترة',
  'foulard', 'kopftuch', 'pañuelo', 'turbante', 'платок', 'тюрбан',
  'スカーフ', 'ターバン', '두건', '히잡',
]);

export const RE_HAT_BRIMMED = buildUnicodeTermRegex([
  'fedora', 'panama', 'trilby', 'sun hat', 'sunhat', 'floppy', 'straw hat', 'boater', 'bowler', 'derby', 'cloche', 'bucket hat', 'bucket',
  'פדורה', 'מגבעת', 'כובע שמש', 'כובע קש', 'כובע טמבל', 'באולר', 'דרבי',
  'قبعة شمس', 'فيدورا',
  'chapeau', 'sombrero', 'panamá', 'strohhut', 'cappello', 'chapéu', 'hoed', 'шляпа', 'панама',
  '渔夫帽', '草帽', '礼帽', 'ハット', 'バケットハット', '麦わら帽子', '페도라', '버킷햇', '밀짚모자',
]);

export const RE_DRESS_STRAPLESS = buildUnicodeTermRegex([
  'strapless', 'tube', 'bandeau',
  'סטרפלס', 'בנדו', 'טיוב',
  'sans bretelles', 'trägerlos', 'palabra de honor', 'sin tirantes',
  'بدون حمالات', 'без бретелей', '抹胸', 'チューブトップ',
]);

export const RE_DRESS_HALTER = buildUnicodeTermRegex([
  'halter', 'קולר', 'צווארון קולר', 'halterneck', 'dos nu', 'neckholder', 'cuello halter', 'холтер', '挂脖', 'ホルター', '홀터',
]);

export const RE_DRESS_VNECK = buildUnicodeTermRegex([
  'v-neck', 'v neck', 'vneck', 'plunge', 'surplice', 'wrap',
  'פתח וי', 'מחשוף וי', 'צווארון וי', 'עמוק', 'מעטפת',
  'col v', 'col en v', 'cuello en v', 'cuello v', 'escote en v', 'v-ausschnitt', 'scollo a v', 'v-hals', 'v-образный', 'v领', 'vネック', '브이넥',
]);

export const RE_DRESS_SQUARE = buildUnicodeTermRegex([
  'square neck', 'square-neck', 'צווארון מרובע', 'מחשוף מרובע', 'col carré', 'cuello cuadrado', 'karree', 'scollo quadrato', 'квадратный вырез', '方领', 'スクエアネック', '스퀘어넥',
]);

export const RE_DRESS_SCOOP = buildUnicodeTermRegex([
  'scoop', 'u-neck', 'u neck', 'מחשוף עגול', 'מחשוף נמוך', 'décolleté', 'decollete', 'escote redondo', 'rundausschnitt', 'scollo tondo',
]);

export const RE_DRESS_HIGH_NECK = buildUnicodeTermRegex([
  'turtleneck', 'mock neck', 'mock-neck', 'high neck', 'high-neck', 'roll neck', 'funnel',
  'גולף', 'צווארון גולף', 'צווארון גבוה', 'col roulé', 'rollkragen', 'cuello alto', 'dolcevita', 'водолазка', 'высокий ворот', '高领', 'ハイネック', '터틀넥',
]);

export const RE_DRESS_SLEEVELESS = buildUnicodeTermRegex([
  'sleeveless', 'strapless', 'tank', 'camisole', 'ללא שרוולים', 'גופייה', 'גופיה',
]);

export const HEM_LANDMARKS = Object.freeze({
  underbust: { M: 1.20, F: 1.158 },
  cropped: { M: 1.15, F: 1.10 },
  waist: { M: 1.04, F: 1.01 },
  high_hip: { M: 0.96, F: 0.93 },
  hip: { M: 0.89, F: 0.85 },
  upper_thigh: { M: 0.76, F: 0.72 },
  mid_thigh: { M: 0.66, F: 0.62 },
  above_knee: { M: 0.58, F: 0.54 },
  knee: { M: 0.50, F: 0.46 },
  below_knee: { M: 0.40, F: 0.36 },
  mid_calf: { M: 0.32, F: 0.28 },
  ankle: { M: 0.16, F: 0.12 },
  floor: { M: 0.06, F: 0.04 },
});

export function resolveHemLandmarkY(landmark, isMale = false) {
  const key = String(landmark || '').trim().toLowerCase().replace(/[-\s]+/g, '_');
  const entry = HEM_LANDMARKS[key];
  if (!entry) return null;
  return isMale ? entry.M : entry.F;
}

/**
 * Maps deskewed cutout `bottomHeightToWaistRatio` (anchored to waistCircumference / 2,
 * `flatWaistM = isMale ? 0.41 : 0.355` from `yWaist = isMale ? 1.08 : 1.05`) continuously
 * to avatar hem height `yBottom` (meters from floor).
 *
 * Calibrated landmarks:
 * - ratio >= 2.25       -> full-length (0.10-0.12 m trousers; 0.12 F / 0.16 M maxi skirt)
 * - ratio in 1.70..2.15 -> 7/8 & capri / midi (0.18-0.34 m continuously)
 * - ratio in 1.25..1.65 -> bermuda / knee (0.46-0.56 m continuously)
 * - ratio < 1.15        -> short shorts / mini skirt (0.62-0.76 m continuously)
 */
export function resolveBottomPhotoLength(ratio, isMale = false, isSkirt = false) {
  const yWaist = isMale ? 1.08 : 1.05;
  const flatWaistM = isMale ? 0.41 : 0.355;
  const estBottomDropM = ratio * flatWaistM;
  const rawPhotoY = clamp(yWaist - estBottomDropM, isMale ? 0.09 : 0.08, isMale ? 0.82 : 0.78);
  const fullY = isSkirt ? (isMale ? 0.16 : 0.12) : (isMale ? 0.11 : 0.10);

  let yBottom;
  if (ratio >= 2.25) {
    yBottom = fullY;
  } else if (ratio >= 2.15) {
    yBottom = lerp(0.18, fullY, (ratio - 2.15) / 0.10);
  } else if (ratio >= 1.70) {
    yBottom = lerp(0.34, 0.18, (ratio - 1.70) / 0.45);
  } else if (ratio >= 1.65) {
    yBottom = lerp(0.46, 0.34, (ratio - 1.65) / 0.05);
  } else if (ratio >= 1.25) {
    yBottom = lerp(0.56, 0.46, (ratio - 1.25) / 0.40);
  } else if (ratio >= 1.15) {
    yBottom = lerp(0.62, 0.56, (ratio - 1.15) / 0.10);
  } else {
    yBottom = lerp(0.76, 0.62, clamp((ratio - 0.70) / 0.45, 0, 1));
  }
  yBottom = clamp(yBottom, isMale ? 0.09 : 0.08, isMale ? 0.82 : 0.78);

  if (isSkirt) {
    const lengthType = ratio >= 2.25
      ? 'maxi_skirt'
      : ratio >= 1.70
        ? 'midi_skirt'
        : ratio >= 1.38
          ? 'knee_skirt'
          : ratio >= 1.20
            ? 'above_knee_skirt'
            : 'mini_skirt';
    return { lengthType, yBottom, estBottomDropM, rawPhotoY, source: 'photo' };
  }

  const lengthType = ratio >= 2.25
    ? 'full'
    : ratio >= 1.70
      ? 'capri'
      : ratio >= 1.25
        ? 'bermuda'
        : ratio < 0.90
          ? 'mini_shorts'
          : 'shorts';
  return { lengthType, yBottom, estBottomDropM, rawPhotoY, source: 'photo' };
}

function clampPhotoWithLandmark(yPhoto, landmarkY, minSlotY, maxSlotY, maxDrift = 0.16) {
  if (!Number.isFinite(landmarkY)) return clamp(yPhoto, minSlotY, maxSlotY);
  const loBound = Math.max(Math.min(minSlotY, landmarkY), landmarkY - maxDrift);
  const hiBound = Math.min(maxSlotY, landmarkY + maxDrift);
  return clamp(yPhoto, loBound, hiBound);
}

/**
 * Resolves garment hem height `yBottom` (meters from floor) across all vertical apparel slots
 * (`top`, `outerwear`, `dress`, `bottom`/skirt) image-first:
 * 1) When a valid segmented cutout (`shellMask` / `silhouetteProfile`) is present, compute drop
 *    from the avatar's known shoulder span (`tops`/`outerwear`/`dresses`) or waist / 2 (`bottoms`).
 * 2) Explicit anatomical length landmarks (`garment_anatomy.hem_landmark` or unambiguous length
 *    keywords like `maxi`/`floor-length`/`cropped`) only gently clamp extreme perspective distortion
 *    on upper-body garments and act as primary fallback when no valid cutout is present.
 * 3) Cultural & cut archetype defaults and `aspect` fallback when no cutout is available.
 */
export function resolveGarmentLength({
  garment = null,
  garmentText = '',
  slot = 'dress',
  isSkirt = false,
  shellMask = null,
  silhouetteProfile = null,
  aspect = 0.65,
  isMale = false,
} = {}) {
  const g = garment || {};
  const raw = g.rawItem || {};
  const ga = g.garment_anatomy || raw.garment_anatomy || null;
  const idOnlyText = [
    g.length,
    g.bottom_length,
    g.item_length,
    g.metadata?.length,
    raw.length,
    g.sub_category,
    g.subcategory,
    g.item_type,
    g.name,
    g.title,
    raw.sub_category,
    raw.subcategory,
    raw.item_type,
    raw.name,
    raw.title,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\u00a0/g, ' ')
    .toLowerCase();
  const metaText = [
    idOnlyText,
    g.category,
    g.caption,
    g.description,
    raw.caption,
    raw.description,
    garmentText,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\u00a0/g, ' ')
    .toLowerCase();
  const cutText = idOnlyText.trim() ? idOnlyText : metaText;

  const isDressSlot = slot === 'dress';
  const isOuterwearSlot = slot === 'outerwear';
  const isTopSlot = slot === 'top';
  const anatomyY = ga?.hem_landmark ? resolveHemLandmarkY(ga.hem_landmark, isMale) : null;

  // Explicit keywords across all 13 languages (strip sleeve-length modifiers like "long-sleeve" / "שרוול ארוך"
  // FIRST so sleeve descriptions never masquerade as maxi/ankle or mini hem lengths!)
  const checkScope = stripSleeveLengthPhrases((isOuterwearSlot || isTopSlot) ? cutText : metaText);
  const hemCutText = stripSleeveLengthPhrases(cutText);
  const isCropped = hasUnicodeTerm(checkScope, RE_CROP_TOP_CUT);
  const isMini = hasUnicodeTerm(checkScope, RE_MINI_LENGTH);
  const isBelowKnee = hasUnicodeTerm(checkScope, RE_BELOW_KNEE_LENGTH);
  const isAboveKnee = hasUnicodeTerm(checkScope, RE_ABOVE_KNEE_LENGTH);
  const isKnee = !isBelowKnee && !isAboveKnee && hasUnicodeTerm(checkScope, RE_KNEE_LENGTH);
  const isMidi = hasUnicodeTerm(checkScope, RE_MIDI_LENGTH);
  // Top & outerwear slots require unambiguous floor/ankle/maxi terms (bare "long" / "ארוך" / "longue"
  // on a shirt/hoodie/top never turns it into an ankle-length dress).
  const isMaxi = (isOuterwearSlot || isTopSlot)
    ? hasUnicodeTerm(checkScope, RE_EXPLICIT_MAXI_LENGTH)
    : hasUnicodeTerm(checkScope, RE_MAXI_LENGTH);

  const yShoulder = isMale ? 1.48 : 1.42;
  const refShoulderM = isMale ? 0.41 : 0.365;

  if (isSkirt) {
    // 1. Image-first waist-anchored cutout measurement BEFORE text presets
    const prof = silhouetteProfile || (shellMask ? extractApparelSilhouetteProfile({ shellMask, aspect, rawSlot: 'bottom', isSkirt: true, garment, garmentText }) : null);
    const skirtRatio = Number.isFinite(prof?.bottomHeightToWaistRatio) ? prof.bottomHeightToWaistRatio : prof?.heightToWaistRatio;
    if (prof && Number.isFinite(skirtRatio) && skirtRatio > 0.35) {
      return resolveBottomPhotoLength(skirtRatio, isMale, true);
    }

    // 2. Text / anatomy / aspect fallback when no valid segmented cutout is present
    if (isMini) return { lengthType: 'mini_skirt', yBottom: isMale ? 0.76 : 0.72, source: 'keyword' };
    if (isMaxi) return { lengthType: 'maxi_skirt', yBottom: isMale ? 0.16 : 0.12, source: 'keyword' };
    if (isBelowKnee) return { lengthType: 'below_knee_skirt', yBottom: isMale ? 0.42 : 0.36, source: 'keyword' };
    if (isAboveKnee) return { lengthType: 'above_knee_skirt', yBottom: isMale ? 0.60 : 0.56, source: 'keyword' };
    if (isKnee) return { lengthType: 'knee_skirt', yBottom: isMale ? 0.52 : 0.48, source: 'keyword' };
    if (isMidi) return { lengthType: 'midi_skirt', yBottom: isMale ? 0.42 : 0.36, source: 'keyword' };
    if (anatomyY != null && anatomyY <= (isMale ? 0.86 : 0.82)) {
      return { lengthType: `${ga.hem_landmark}_skirt`, yBottom: anatomyY, source: 'garment_anatomy' };
    }
    if (aspect < 0.48) return { lengthType: 'maxi_skirt', yBottom: isMale ? 0.16 : 0.12, source: 'aspect' };
    if (aspect > 0.95) return { lengthType: 'mini_skirt', yBottom: isMale ? 0.76 : 0.72, source: 'aspect' };
    return { lengthType: 'midi_skirt', yBottom: isMale ? 0.48 : 0.44, source: 'default' };
  }

  if (isDressSlot) {
    const isFloorLength =
      ga?.hem_landmark === 'floor' ||
      hasUnicodeTerm(cutText, RE_BALLGOWN_CUT) ||
      hasUnicodeTerm(metaText, RE_BALLGOWN_CUT) ||
      /\b(?:floor[-\s]?length|evening\s+gown|wedding\s+dress|bridal\s+gown|mermaid\s+(?:dress|gown)|formal\s+gown|gala\s+gown|(?:satin|embellished|beaded|sequin(?:ed)?|tulle|lace|princess)\s+gown)\b|שמלת\s*נשף|שמלת\s*ערב|שמלת\s*כלה|עד\s*הרצפה/iu.test(
        metaText
      );
    if (
      !isFloorLength &&
      !isMini &&
      !isMaxi &&
      !isBelowKnee &&
      !isAboveKnee &&
      !isKnee &&
      !isMidi &&
      anatomyY == null &&
      hasUnicodeTerm(cutText, RE_KURTA_ARCHETYPE)
    ) {
      return { lengthType: 'knee_kurta', yBottom: isMale ? 0.50 : 0.46, source: 'archetype' };
    }
    // 1. Image-first shoulder-anchored cutout measurement
    const prof = silhouetteProfile || (shellMask ? extractApparelSilhouetteProfile({ shellMask, aspect, rawSlot: 'dress', isSkirt: false, garment, garmentText }) : null);
    const dressRatio = Number.isFinite(prof?.heightToShoulderRatio) ? prof.heightToShoulderRatio : prof?.heightToTorsoRatio;
    if (prof && Number.isFinite(dressRatio) && dressRatio > 0.45) {
      const minSlotY = isFloorLength ? (isMale ? 0.02 : 0.015) : (isMale ? 0.14 : 0.12);
      const maxSlotY = isMale ? 0.82 : 0.78;
      const estDropM = dressRatio * refShoulderM;
      let yPhoto = clamp(yShoulder - estDropM, minSlotY, maxSlotY);
      const explicitLandmarkY = isFloorLength
        ? (isMale ? 0.025 : 0.018)
        : (anatomyY != null && anatomyY <= (isMale ? 0.86 : 0.82))
          ? anatomyY
          : isMini ? (isMale ? 0.78 : 0.74)
            : isMaxi ? (isMale ? 0.16 : 0.12)
              : isBelowKnee ? (isMale ? 0.42 : 0.38)
                : isAboveKnee ? (isMale ? 0.62 : 0.58)
                  : isKnee ? (isMale ? 0.56 : 0.52)
                    : isMidi ? (isMale ? 0.44 : 0.38)
                      : null;
      if (explicitLandmarkY != null) {
        yPhoto = clampPhotoWithLandmark(yPhoto, explicitLandmarkY, minSlotY, maxSlotY, isFloorLength ? 0.025 : 0.16);
      }
      const lengthType = isFloorLength
        ? 'maxi_dress'
        : yPhoto >= 0.64
          ? 'mini_dress'
          : yPhoto >= 0.50
            ? 'above_knee_dress'
            : yPhoto >= 0.42
              ? 'knee_dress'
              : yPhoto >= 0.24
                ? 'midi_dress'
                : 'maxi_dress';
      return { lengthType, yBottom: yPhoto, estDropM, source: 'photo' };
    }

    // 2. Text / anatomy / archetype / aspect fallback when no valid cutout exists
    if (isFloorLength) return { lengthType: 'maxi_dress', yBottom: isMale ? 0.025 : 0.018, source: 'keyword' };
    if (isMini) return { lengthType: 'mini_dress', yBottom: isMale ? 0.78 : 0.74, source: 'keyword' };
    if (isMaxi) return { lengthType: 'maxi_dress', yBottom: isMale ? 0.16 : 0.12, source: 'keyword' };
    if (isBelowKnee) return { lengthType: 'below_knee_dress', yBottom: isMale ? 0.42 : 0.38, source: 'keyword' };
    if (isAboveKnee) return { lengthType: 'above_knee_dress', yBottom: isMale ? 0.62 : 0.58, source: 'keyword' };
    if (isKnee) return { lengthType: 'knee_dress', yBottom: isMale ? 0.56 : 0.52, source: 'keyword' };
    if (isMidi) return { lengthType: 'midi_dress', yBottom: isMale ? 0.44 : 0.38, source: 'keyword' };
    if (anatomyY != null && anatomyY <= (isMale ? 0.86 : 0.82)) {
      return { lengthType: `${ga.hem_landmark}_dress`, yBottom: anatomyY, source: 'garment_anatomy' };
    }
    if (hasUnicodeTerm(cutText, RE_ROBE_ARCHETYPE)) {
      return { lengthType: 'below_knee_robe', yBottom: isMale ? 0.40 : 0.36, source: 'archetype' };
    }
    if (hasUnicodeTerm(cutText, RE_KURTA_ARCHETYPE)) {
      return { lengthType: 'knee_kurta', yBottom: isMale ? 0.50 : 0.46, source: 'archetype' };
    }
    if (aspect < 0.42) return { lengthType: 'maxi_dress', yBottom: isMale ? 0.16 : 0.12, source: 'aspect' };
    if (aspect > 0.85) return { lengthType: 'mini_dress', yBottom: isMale ? 0.78 : 0.74, source: 'aspect' };
    return { lengthType: 'midi_dress', yBottom: isMale ? 0.55 : 0.50, source: 'default' };
  }

  if (isOuterwearSlot) {
    const isBolero = hasUnicodeTerm(cutText, /\b(?:bolero|shrug)\b|בולרו|עליונית קצרה/i);
    if (isMaxi || hasUnicodeTerm(cutText, RE_ANKLE_CULTURAL_ARCHETYPE)) {
      return { lengthType: 'maxi_outerwear', yBottom: isMale ? 0.22 : 0.18, source: 'keyword' };
    }
    if (isCropped || isBolero) {
      return { lengthType: 'cropped_outerwear', yBottom: isMale ? 1.15 : 1.10, source: 'keyword' };
    }
    if (isBelowKnee || isMidi) {
      return { lengthType: 'below_knee_outerwear', yBottom: isMale ? 0.40 : 0.36, source: 'keyword' };
    }
    if (isAboveKnee) {
      return { lengthType: 'above_knee_outerwear', yBottom: isMale ? 0.58 : 0.54, source: 'keyword' };
    }
    if (isKnee) {
      return { lengthType: 'knee_outerwear', yBottom: isMale ? 0.50 : 0.46, source: 'keyword' };
    }
    const hasExplicitLongCoat = hasUnicodeTerm(cutText, RE_EXPLICIT_LONG_COAT);
    const hasCoatWord = hasExplicitLongCoat || hasUnicodeTerm(metaText, RE_COAT_OUTER_CUT);
    const hasLongArchetype =
      hasExplicitLongCoat ||
      hasCoatWord ||
      hasUnicodeTerm(hemCutText, RE_ROBE_ARCHETYPE) ||
      hasUnicodeTerm(hemCutText, RE_KURTA_ARCHETYPE) ||
      hasUnicodeTerm(hemCutText, RE_TUNIC_CUT);
    const isHoodieOrSweatshirt = !hasLongArchetype && hasUnicodeTerm(hemCutText, RE_HOODIE_SWEATSHIRT_CUT);
    const isSweaterOrKnit =
      !hasLongArchetype &&
      hasUnicodeTerm(hemCutText, /\b(?:sweaters?|jumpers?|knitwear|knits?|pullovers?|crewnecks?)\b|סוודר(?:ים)?|סריג(?:ים)?/iu);

    if (anatomyY != null && ((!isHoodieOrSweatshirt && !isSweaterOrKnit) || anatomyY >= (isMale ? 0.80 : 0.76))) {
      return { lengthType: `${ga.hem_landmark}_outerwear`, yBottom: anatomyY, source: 'garment_anatomy' };
    }
    if (hasUnicodeTerm(cutText, RE_ROBE_ARCHETYPE)) {
      return { lengthType: 'below_knee_robe', yBottom: isMale ? 0.40 : 0.36, source: 'archetype' };
    }
    if (hasUnicodeTerm(cutText, RE_KURTA_ARCHETYPE)) {
      return { lengthType: 'knee_kurta', yBottom: isMale ? 0.50 : 0.46, source: 'archetype' };
    }
    const isStandardBlazerOrJacket = !hasExplicitLongCoat && hasUnicodeTerm(cutText, RE_BLAZER_JACKET_CUT);
    if (isStandardBlazerOrJacket) {
      return { lengthType: 'hip_jacket', yBottom: isMale ? 0.89 : 0.85, source: 'archetype' };
    }
    if (isHoodieOrSweatshirt || isSweaterOrKnit) {
      return { lengthType: isSweaterOrKnit ? 'hip_sweater' : 'hip_hoodie', yBottom: isMale ? 0.89 : 0.85, source: 'archetype' };
    }
    if (hasCoatWord) {
      return { lengthType: 'knee_coat', yBottom: isMale ? 0.52 : 0.48, source: 'archetype' };
    }
    if (aspect <= 0.88) {
      const prof = silhouetteProfile || (shellMask ? extractApparelSilhouetteProfile({ shellMask, aspect, rawSlot: 'outerwear', isSkirt: false, garment, garmentText }) : null);
      if (prof && Number.isFinite(prof.heightToTorsoRatio) && prof.heightToTorsoRatio >= 2.2) {
        const yBottom = clamp((isMale ? 1.48 : 1.42) - prof.heightToTorsoRatio * (isMale ? 0.36 : 0.34), isMale ? 0.24 : 0.20, isMale ? 0.89 : 0.85);
        return { lengthType: yBottom <= 0.46 ? 'below_knee_coat' : 'knee_coat', yBottom, source: 'photo' };
      }
      return { lengthType: 'knee_coat', yBottom: isMale ? 0.52 : 0.48, source: 'aspect' };
    }
    return { lengthType: 'hip_jacket', yBottom: isMale ? 0.89 : 0.85, source: 'default' };
  }

  if (isTopSlot) {
    const hasTunicOrCultural =
      hasUnicodeTerm(hemCutText, RE_ROBE_ARCHETYPE) ||
      hasUnicodeTerm(hemCutText, RE_KURTA_ARCHETYPE) ||
      hasUnicodeTerm(hemCutText, RE_ANKLE_CULTURAL_ARCHETYPE) ||
      hasUnicodeTerm(hemCutText, RE_TUNIC_CUT);
    const isExplicitTeeOrTop = !hasTunicOrCultural && RE_STANDARD_SHIRT_OR_TEE.test(hemCutText);
    if (isCropped || ga?.hem_landmark === 'underbust') {
      const isBraletteLen =
        ga?.hem_landmark === 'underbust' ||
        /(?:bralette|bra\s*top|sports\s*bra|underbust|ברלט|גוזיה|גוזייה|бралетт)/iu.test(metaText) ||
        (isCropped && /(?:racerback|racer-back|racer\s*back|y-back|t-back|halter|רייסרבק)/iu.test(metaText));
      return { lengthType: isBraletteLen ? 'bralette_top' : 'cropped_top', yBottom: isBraletteLen ? (isMale ? 1.20 : 1.158) : (isMale ? 1.18 : 1.12), source: 'keyword' };
    }
    if (isMaxi || hasUnicodeTerm(hemCutText, RE_ANKLE_CULTURAL_ARCHETYPE)) {
      return { lengthType: 'ankle_top', yBottom: isMale ? 0.16 : 0.12, source: 'keyword' };
    }
    if (isBelowKnee) return { lengthType: 'below_knee_top', yBottom: isMale ? 0.40 : 0.36, source: 'keyword' };
    if (isMidi) return { lengthType: 'mid_calf_top', yBottom: isMale ? 0.34 : 0.30, source: 'keyword' };
    if (isKnee) return { lengthType: 'knee_top', yBottom: isMale ? 0.50 : 0.46, source: 'keyword' };
    if (isAboveKnee) return { lengthType: 'above_knee_top', yBottom: isMale ? 0.58 : 0.54, source: 'keyword' };
    if (isMini) return { lengthType: 'upper_thigh_top', yBottom: isMale ? 0.76 : 0.72, source: 'keyword' };
    if (anatomyY != null && (!isExplicitTeeOrTop || anatomyY >= (isMale ? 0.80 : 0.76))) {
      return { lengthType: `${ga.hem_landmark}_top`, yBottom: anatomyY, source: 'garment_anatomy' };
    }
    if (hasUnicodeTerm(hemCutText, RE_ROBE_ARCHETYPE)) {
      return { lengthType: 'below_knee_robe', yBottom: isMale ? 0.40 : 0.36, source: 'archetype' };
    }
    if (hasUnicodeTerm(hemCutText, RE_KURTA_ARCHETYPE)) {
      return { lengthType: 'knee_kurta', yBottom: isMale ? 0.50 : 0.46, source: 'archetype' };
    }
    if (hasUnicodeTerm(hemCutText, RE_TUNIC_CUT)) {
      return { lengthType: 'mid_thigh_tunic', yBottom: isMale ? 0.68 : 0.64, source: 'archetype' };
    }
    const prof = silhouetteProfile || (shellMask ? extractApparelSilhouetteProfile({ shellMask, aspect, rawSlot: 'top', isSkirt: false, garment, garmentText }) : null);
    if (!isExplicitTeeOrTop && prof && Number.isFinite(prof.heightToTorsoRatio) && prof.heightToTorsoRatio >= 2.25) {
      const yBottom = clamp((isMale ? 1.48 : 1.42) - prof.heightToTorsoRatio * (isMale ? 0.34 : 0.32), isMale ? 0.42 : 0.38, isMale ? 0.88 : 0.84);
      return { lengthType: yBottom <= 0.56 ? 'knee_top' : 'mid_thigh_top', yBottom, source: 'photo' };
    }
    return { lengthType: 'high_hip_top', yBottom: isMale ? 0.96 : 0.92, source: 'default' };
  }

  return { lengthType: 'standard', yBottom: isMale ? 0.50 : 0.46, source: 'default' };
}

// ─── Photo Silhouette & Cut Extractor (`shellMask.runsByRow`) ───

/**
 * Extracts normalized, deskewed vertical contour, waist placement, skirt flare shape,
 * neckline cut, sleeve reach, slit, and asymmetric hem profile from `shellMask`.
 */
export function extractApparelSilhouetteProfile({
  shellMask = null,
  aspect = 0.65,
  rawSlot = 'dress',
  isSkirt = false,
  garment = null,
  garmentText = '',
} = {}) {
  const runsByRow = shellMask?.runsByRow;
  const nx = shellMask?.nx || 0;
  const ny = shellMask?.ny || 0;
  if (!Array.isArray(runsByRow) || runsByRow.length < 6 || nx < 8 || ny < 8) {
    return null;
  }

  const vh = runsByRow.length;
  let jTop = 0;
  while (jTop < vh && (!runsByRow[jTop] || !runsByRow[jTop].length)) jTop++;
  let jBot = vh - 1;
  while (jBot >= 0 && (!runsByRow[jBot] || !runsByRow[jBot].length)) jBot--;
  const hRows = jBot - jTop;
  if (hRows < 6) return null;

  const colMid = nx * 0.5;
  const isDress = rawSlot === 'dress';
  const isUpperBody = rawSlot === 'dress' || rawSlot === 'top' || rawSlot === 'outerwear';
  const fullMeta = `${garmentText} ${garment?.fit || ''} ${garment?.cut || ''} ${garment?.title || ''} ${garment?.name || ''}`.replace(/\u00a0/g, ' ').toLowerCase();
  const isNonMermaidArchetype =
    hasUnicodeTerm(fullMeta, RE_KURTA_ARCHETYPE) ||
    hasUnicodeTerm(fullMeta, RE_ROBE_ARCHETYPE) ||
    hasUnicodeTerm(fullMeta, RE_SLEEVED_CULTURAL_ARCHETYPE);

  // Per-row trunk span + outer span extraction
  const rowTrunkLeft = new Float32Array(hRows + 1);
  const rowTrunkRight = new Float32Array(hRows + 1);
  const rowOuterLeft = new Float32Array(hRows + 1);
  const rowOuterRight = new Float32Array(hRows + 1);
  const rowCenters = [];
  let gapRowsUpper = 0;
  let gapTopWidthSum = 0;
  let gapBotWidthSum = 0;
  let gapCountTop = 0;
  let gapCountBot = 0;
  let slitRows = 0;
  let slitStartRel = 1.0;
  let separatedWingRows = 0;
  let separatedWingMaxRel = 0;

  for (let k = 0; k <= hRows; k++) {
    const j = jTop + k;
    const rel = k / hRows;
    const rawRuns = runsByRow[j] || [];
    // Prune tiny cutout noise slivers (< 4% grid width) when larger spans exist
    let runs = rawRuns;
    if (rawRuns.length > 1) {
      const maxW = Math.max(...rawRuns.map(([a, b]) => b - a));
      const minW = maxW >= nx * 0.2 ? Math.max(1.5, nx * 0.045) : 0;
      const filtered = minW > 0 ? rawRuns.filter(([a, b]) => (b - a) >= minW) : rawRuns;
      if (filtered.length) runs = filtered;
    }

    if (!runs.length) {
      const prev = Math.max(0, k - 1);
      rowTrunkLeft[k] = rowTrunkLeft[prev];
      rowTrunkRight[k] = rowTrunkRight[prev];
      rowOuterLeft[k] = rowOuterLeft[prev];
      rowOuterRight[k] = rowOuterRight[prev];
      continue;
    }

    let oMin = Infinity;
    let oMax = -Infinity;
    for (const [a, b] of runs) {
      if (a < oMin) oMin = a;
      if (b > oMax) oMax = b;
    }
    rowOuterLeft[k] = oMin;
    rowOuterRight[k] = oMax;

    let tL = oMin;
    let tR = oMax;
    if (isUpperBody && rel <= 0.96 && runs.length >= 2) {
      // Close narrow interior alpha holes (e.g. white chest lettering like "BACKSTAGE" punched out by rembg)
      // so interior graphic cutouts never split the torso into fake "separated sleeve wings" or collapse trunkW.
      // Preserve symmetric hanging-sleeve triplets (`[leftSleeve, trunk, rightSleeve]`) across ALL
      // upper-body garments (tops, jackets, hoodies, dresses, robes, kurtas) where real underarm slits
      // separate sleeves from the central torso/bodice.
      const isSymmetricSleeveTriplet =
        runs.length === 3 &&
        rel >= 0.16 &&
        (runs[1][1] - runs[1][0]) >= Math.max(runs[0][1] - runs[0][0], runs[2][1] - runs[2][0]) * 1.35 &&
        Math.abs((runs[1][0] - runs[0][1]) - (runs[2][0] - runs[1][1])) <= nx * 0.08;
      if (rel >= 0.16 && !isSymmetricSleeveTriplet) {
        const mergedRuns = [runs[0]];
        const maxInteriorHoleGap = nx * 0.10;
        for (let r = 1; r < runs.length; r++) {
          const prev = mergedRuns[mergedRuns.length - 1];
          const cur = runs[r];
          if (cur[0] - prev[1] <= maxInteriorHoleGap) {
            mergedRuns[mergedRuns.length - 1] = [prev[0], Math.max(prev[1], cur[1])];
          } else {
            mergedRuns.push(cur);
          }
        }
        runs = mergedRuns;
      }
    }

    if (isUpperBody && rel <= 0.96 && runs.length >= 2) {
      // Distinguish split straps/neck opening (`rel < 0.22`) from hanging sleeves (`rel 0.22..0.96`)
      if (rel < 0.22 && runs.length === 2) {
        const innerGap = runs[1][0] - runs[0][1];
        if (innerGap > nx * 0.03 && innerGap < (oMax - oMin) * 0.65) {
          gapRowsUpper++;
          if (rel < 0.11) {
            gapTopWidthSum += innerGap;
            gapCountTop++;
          } else {
            gapBotWidthSum += innerGap;
            gapCountBot++;
          }
          // Neck/strap span spans outer shoulder edges across notch
          tL = oMin;
          tR = oMax;
        }
      } else {
        // Separated sleeve runs beside central bodice: pick closest-to-center run as trunk
        let best = runs[0];
        let bestDist = Math.abs((best[0] + best[1]) * 0.5 - colMid);
        for (let r = 1; r < runs.length; r++) {
          const d = Math.abs((runs[r][0] + runs[r][1]) * 0.5 - colMid);
          if (d < bestDist) {
            bestDist = d;
            best = runs[r];
          }
        }
        tL = best[0];
        tR = best[1];
        const wingRelLimit = (isDress || isNonMermaidArchetype) ? 0.78 : 0.92;
        if (
          rel >= 0.16 &&
          rel <= wingRelLimit &&
          tL <= colMid + nx * 0.06 &&
          tR >= colMid - nx * 0.06 &&
          (oMax - oMin) / Math.max(1, tR - tL) > 1.18
        ) {
          separatedWingRows++;
          if (rel > separatedWingMaxRel) separatedWingMaxRel = rel;
        }
      }
    } else if (!isDress && !isSkirt && rel >= 0.45 && runs.length >= 2) {
      // Trousers: detect leg pair below crotch for pant leg width tracking
      tL = oMin;
      tR = oMax;
    } else if ((isDress || isSkirt) && rel >= 0.55 && runs.length >= 2) {
      const gap = runs[1][0] - runs[0][1];
      if (gap >= nx * 0.025) {
        slitRows++;
        if (rel < slitStartRel) slitStartRel = rel;
      }
    }

    rowTrunkLeft[k] = tL;
    rowTrunkRight[k] = tR;
    if (rel >= 0.15 && rel <= 0.85 && tR > tL) {
      rowCenters.push({ rel, cx: (tL + tR) * 0.5 });
    }
  }

  // Compute median horizontal skew slope dx/dv in normalized pixel space to deskew tilted hangers/photos
  let slopeSum = 0;
  let slopeWeight = 0;
  if (rowCenters.length >= 6) {
    const q1 = rowCenters.slice(0, Math.floor(rowCenters.length * 0.35));
    const q3 = rowCenters.slice(Math.floor(rowCenters.length * 0.65));
    if (q1.length && q3.length) {
      const rel1 = median(q1.map((c) => c.rel));
      const rel2 = median(q3.map((c) => c.rel));
      const cx1 = median(q1.map((c) => c.cx));
      const cx2 = median(q3.map((c) => c.cx));
      const dRel = Math.max(0.15, rel2 - rel1);
      const dxNorm = ((cx2 - cx1) / nx) * aspect;
      const dyNorm = dRel * (hRows / ny);
      const slope = dxNorm / Math.max(0.05, dyNorm);
      slopeSum = clamp(slope, -0.75, 0.75);
      slopeWeight = 1;
    }
  }
  const cosTilt = slopeWeight > 0 ? clamp(1 / Math.hypot(1, slopeSum), 0.78, 1.0) : 1.0;

  // Sample 33 vertical profile stations v ∈ [0..1]
  const nSamples = 33;
  const rawW = new Array(nSamples).fill(0);
  const outerW = new Array(nSamples).fill(0);
  for (let s = 0; s < nSamples; s++) {
    const rel = s / (nSamples - 1);
    const k0 = clamp(Math.floor((rel - 0.02) * hRows), 0, hRows);
    const k1 = clamp(Math.ceil((rel + 0.02) * hRows), k0, hRows);
    const ws = [];
    const os = [];
    for (let k = k0; k <= k1; k++) {
      ws.push(Math.max(1, rowTrunkRight[k] - rowTrunkLeft[k]) * cosTilt);
      os.push(Math.max(1, rowOuterRight[k] - rowOuterLeft[k]) * cosTilt);
    }
    rawW[s] = median(ws);
    outerW[s] = median(os);
  }

  // Smooth rawW lightly with edge-preserving 3-tap kernel
  const smoothW = rawW.map((w, i) => {
    if (i === 0 || i === nSamples - 1) return w;
    return 0.25 * rawW[i - 1] + 0.50 * w + 0.25 * rawW[i + 1];
  });

  // For trousers (`!isDress && !isSkirt`), also extract average leg width per leg in lower 45%
  let legToWaistRatio = null;
  if (!isDress && !isSkirt) {
    const legWidths = [];
    const waistW = percentile(smoothW.slice(0, 5), 0.65) || smoothW[0] || nx * 0.35;
    for (let k = Math.floor(hRows * 0.55); k <= Math.floor(hRows * 0.90); k++) {
      const runs = runsByRow[jTop + k] || [];
      if (runs.length >= 2) {
        const sorted = runs.toSorted((a, b) => (b[1] - b[0]) - (a[1] - a[0]));
        legWidths.push(0.5 * ((sorted[0][1] - sorted[0][0]) + (sorted[1][1] - sorted[1][0])) * cosTilt);
      } else if (runs.length === 1) {
        legWidths.push(0.46 * (runs[0][1] - runs[0][0]) * cosTilt);
      }
    }
    if (legWidths.length && waistW > 1) {
      legToWaistRatio = median(legWidths) / waistW;
    }
  }

  // Reference widths: waist & hip & chest
  // For bottoms (both trousers and skirts), extract waistband cleanly from the top 3%..14% of the deskewed cutout
  // (never 0.28..0.48, which on trousers hits wide hips/thighs or split legs).
  let topWaistW = null;
  if (!isUpperBody) {
    const wK0 = clamp(Math.floor(hRows * 0.03), 0, hRows);
    const wK1 = clamp(Math.ceil(hRows * 0.14), wK0, hRows);
    const topBandWs = [];
    for (let k = wK0; k <= wK1; k++) {
      const w = rowOuterRight[k] - rowOuterLeft[k];
      if (w > 1) topBandWs.push(w);
    }
    if (topBandWs.length) {
      const bandMax = Math.max(...topBandWs);
      const cleanTopWs = topBandWs.filter((w) => w >= bandMax * 0.45);
      topWaistW = Math.max(1, median(cleanTopWs.length ? cleanTopWs : topBandWs));
    } else {
      topWaistW = Math.max(1, rowOuterRight[0] - rowOuterLeft[0]);
    }
  }

  const waistBandSlice = !isUpperBody
    ? smoothW.slice(0, 4)
    : smoothW.slice(Math.floor(nSamples * 0.28), Math.floor(nSamples * 0.48));
  const waistW = Math.max(1, !isUpperBody ? (topWaistW * cosTilt) : Math.min(...waistBandSlice));
  const chestBand = smoothW.slice(Math.floor(nSamples * 0.18), Math.floor(nSamples * 0.36));
  const chestW = Math.max(1, percentile(chestBand, 0.30));
  const hemWPreview = median(smoothW.slice(Math.floor(nSamples * 0.84), nSamples - 1));
  const isFlaredDressWaist = isDress && !isNonMermaidArchetype && hemWPreview > chestW * 1.32;
  let waistIdx = 0;
  if (isUpperBody) {
    const wStart = isFlaredDressWaist ? Math.floor(nSamples * 0.16) : Math.floor(nSamples * 0.24);
    const wEnd = Math.min(nSamples - 1, Math.floor(nSamples * 0.50));
    let minVal = Infinity;
    waistIdx = wStart;
    for (let idx = wStart; idx <= wEnd; idx++) {
      if (smoothW[idx] < minVal) {
        minVal = smoothW[idx];
        waistIdx = idx;
      }
    }
  }
  const waistRelY = clamp(waistIdx / (nSamples - 1), 0, 0.55);

  const hipBand = isSkirt
    ? smoothW.slice(Math.floor(nSamples * 0.08), Math.floor(nSamples * 0.26))
    : smoothW.slice(Math.floor(nSamples * 0.36), Math.floor(nSamples * 0.56));
  const refLowerW = Math.max(1, isSkirt ? Math.max(waistW, percentile(hipBand, 0.70)) : Math.max(waistW, percentile(hipBand, 0.75)));

  // Image-first upper-body shoulder reference width (`rel in [0.10..0.34]`, separating outward sleeve wings
  // and skipping narrow collar/hood tips above shoulder flare) + shoulder crest `jShoulder` (excluding hood dome).
  const hasHoodHint = hasUnicodeTerm(fullMeta, RE_HOODED_ITEM);
  let shoulderTrunkW = null;
  let jShoulder = jTop;
  let bodyHeightRows = hRows;
  let hasMergedUpperWings = false;
  if (isUpperBody) {
    const isFlaredDressProfile = isFlaredDressWaist;
    const uK0 = clamp(Math.floor(hRows * (isFlaredDressProfile ? 0.06 : 0.10)), 0, hRows);
    const uK1 = clamp(Math.ceil(hRows * (isFlaredDressProfile ? 0.28 : 0.34)), uK0, hRows);
    const upperTrunkWs = [];
    const upperOuterWs = [];
    for (let k = uK0; k <= uK1; k++) {
      const wT = rowTrunkRight[k] - rowTrunkLeft[k];
      const wO = rowOuterRight[k] - rowOuterLeft[k];
      if (wT > 1) upperTrunkWs.push(wT);
      if (wO > 1) upperOuterWs.push(wO);
    }
    const uMaxT = upperTrunkWs.length ? Math.max(...upperTrunkWs) : Math.max(1, chestW);
    const cleanUpperTrunkWs = upperTrunkWs.filter((w) => w >= uMaxT * 0.58);
    const upperBandW = Math.max(1, median(cleanUpperTrunkWs.length ? cleanUpperTrunkWs : upperTrunkWs));

    // Also inspect torso band below sleeves (`0.42..0.90`, or waist band `0.24..0.40` on flared dresses
    // so wide ball-gown skirts never inflate `shoulderTrunkW`) to detect single-run merged wings.
    const lK0 = clamp(Math.floor(hRows * (isFlaredDressProfile ? 0.24 : 0.42)), 0, hRows);
    const lK1 = clamp(Math.ceil(hRows * (isFlaredDressProfile ? 0.40 : (isDress ? 0.62 : 0.90))), lK0, hRows);
    const lowerTrunkWs = [];
    for (let k = lK0; k <= lK1; k++) {
      const wT = rowTrunkRight[k] - rowTrunkLeft[k];
      if (wT > 1) lowerTrunkWs.push(wT);
    }
    const lowerTorsoRefW = lowerTrunkWs.length ? percentile(lowerTrunkWs, 0.25) : upperBandW;
    const mergedRatioThresh = isDress ? 1.42 : 1.28;
    if (lowerTorsoRefW > 1 && upperBandW > lowerTorsoRefW * mergedRatioThresh) {
      shoulderTrunkW = Math.max(1, lowerTorsoRefW);
      hasMergedUpperWings = true;
    } else {
      shoulderTrunkW = Math.max(1, upperBandW);
    }

    // Locate shoulder crest `jShoulder` by skipping narrow collar/hood dome rows above shoulder flare
    const outerBandRefWs = [];
    const oK0 = clamp(Math.floor(hRows * 0.12), 0, hRows);
    const oK1 = clamp(Math.ceil(hRows * 0.40), oK0, hRows);
    for (let k = oK0; k <= oK1; k++) {
      const wO = rowOuterRight[k] - rowOuterLeft[k];
      if (wO > 1) outerBandRefWs.push(wO);
    }
    const shoulderOuterRef = outerBandRefWs.length ? percentile(outerBandRefWs, 0.75) : shoulderTrunkW;
    const topRowOuterW = rowOuterRight[0] - rowOuterLeft[0];
    const shouldCheckDome = hasHoodHint || (shoulderOuterRef > 1 && topRowOuterW < shoulderOuterRef * 0.68);
    if (shouldCheckDome) {
      const maxScanK = Math.min(hRows - 4, Math.floor(hRows * 0.36));
      for (let k = 0; k <= maxScanK; k++) {
        const wO = rowOuterRight[k] - rowOuterLeft[k];
        const wT = rowTrunkRight[k] - rowTrunkLeft[k];
        const nextWO = rowOuterRight[Math.min(hRows, k + 1)] - rowOuterLeft[Math.min(hRows, k + 1)];
        const meetsShoulder = (wO >= shoulderOuterRef * 0.72 && nextWO >= shoulderOuterRef * 0.72) || wT >= shoulderTrunkW * 0.88;
        if (meetsShoulder) {
          jShoulder = jTop + k;
          break;
        }
      }
    }
    bodyHeightRows = Math.max(1, jBot - jShoulder);
  }

  const kneeW = median(smoothW.slice(Math.floor(nSamples * 0.62), Math.floor(nSamples * 0.76)));
  const hemW = median(smoothW.slice(Math.floor(nSamples * 0.84), nSamples - 1));

  // Continuous normalized width curve relative to reference hip/waist width
  const widthByV = smoothW.map((w) => clamp(w / refLowerW, 0.32, 2.40));

  const hemToHip = hemW / refLowerW;
  const kneeToHip = kneeW / refLowerW;
  const hemToWaist = hemW / Math.max(1, waistW);
  const hemToChest = hemW / Math.max(1, chestW);
  const waistToChest = isSkirt ? waistW / refLowerW : waistW / Math.max(1, chestW);
  const hasGownBallSilhouette =
    isDress &&
    !isNonMermaidArchetype &&
    /\bgown\b|שמלת\s*נשף|שמלת\s*ערב/iu.test(fullMeta) &&
    (hemToHip >= 1.32 || (hemToWaist >= 2.20 && hemToChest >= 1.85));

  // Classify dominant silhouette archetype (honoring explicit multilingual terms first)
  let skirtShape = 'straight';
  if (hasUnicodeTerm(fullMeta, RE_BALLGOWN_CUT)) {
    skirtShape = 'ballgown';
  } else if (hasUnicodeTerm(fullMeta, RE_MERMAID_CUT) || (!isNonMermaidArchetype && kneeToHip < 0.94 && hemToHip > kneeToHip * 1.18)) {
    skirtShape = 'mermaid';
  } else if (hasUnicodeTerm(fullMeta, RE_EMPIRE_CUT)) {
    skirtShape = 'empire';
  } else if (hasUnicodeTerm(fullMeta, RE_FIT_AND_FLARE_CUT)) {
    skirtShape = 'fit_and_flare';
  } else if (hasUnicodeTerm(fullMeta, RE_BODYCON_CUT)) {
    skirtShape = 'bodycon';
  } else if (hasUnicodeTerm(fullMeta, RE_SHIFT_CUT)) {
    skirtShape = 'shift';
  } else if (hasUnicodeTerm(fullMeta, RE_PENCIL_CUT)) {
    skirtShape = 'pencil';
  } else if (hasGownBallSilhouette) {
    skirtShape = 'ballgown';
  } else if (hasUnicodeTerm(fullMeta, RE_ALINE_FLARE_CUT)) {
    skirtShape = (hemToHip >= 1.55 || (isDress && hemToWaist >= 2.45 && hemToChest >= 2.0)) ? 'ballgown' : 'aline';
  } else if (hemToHip <= 1.04) {
    skirtShape = 'pencil';
  } else if (hemToHip >= 1.65 || (isDress && !isNonMermaidArchetype && hemToWaist >= 2.55 && hemToChest >= 2.10)) {
    skirtShape = 'ballgown';
  } else if (hemToHip >= 1.15) {
    skirtShape = 'aline';
  } else {
    skirtShape = 'straight';
  }

  // Proportions for image-first shoulder-anchored (tops/outerwear/dresses) & waist-anchored (bottoms) sizing
  const heightNorm = hRows / Math.max(1, ny);
  const waistNorm = (waistW / Math.max(1, nx)) * aspect;
  const torsoNorm = (chestW / Math.max(1, nx)) * aspect;
  const bottomHeightToWaistRatio = (!isUpperBody && topWaistW > 1)
    ? ((hRows / Math.max(1, ny)) / Math.max(0.06, (topWaistW / Math.max(1, nx)) * aspect)) * cosTilt
    : null;
  const heightToShoulderRatio = (isUpperBody && shoulderTrunkW > 1)
    ? ((bodyHeightRows / Math.max(1, ny)) / Math.max(0.06, (shoulderTrunkW / Math.max(1, nx)) * aspect)) * cosTilt
    : null;
  const heightToWaistRatio = !isUpperBody
    ? bottomHeightToWaistRatio
    : (heightNorm / Math.max(0.06, waistNorm));
  const heightToTorsoRatio = isUpperBody
    ? heightToShoulderRatio
    : (heightNorm / Math.max(0.06, torsoNorm));

  // One-shoulder / strap asymmetry check on upper 18% of cutout
  let jFirstLeft = jTop;
  let jFirstRight = jTop;
  const midColRounded = Math.round(colMid);
  for (let k = 0; k <= Math.min(hRows, Math.floor(hRows * 0.30)); k++) {
    if (rowTrunkLeft[k] < midColRounded - 1) {
      jFirstLeft = jTop + k;
      break;
    }
  }
  for (let k = 0; k <= Math.min(hRows, Math.floor(hRows * 0.30)); k++) {
    if (rowTrunkRight[k] > midColRounded + 1) {
      jFirstRight = jTop + k;
      break;
    }
  }
  const shoulderHeightAsym = Math.abs(jFirstLeft - jFirstRight) / Math.max(1, hRows);
  const isOneShoulder = hasUnicodeTerm(fullMeta, RE_ONE_SHOULDER) || shoulderHeightAsym > 0.085;

  // Sleeves heuristic from outer wings vs trunk (computed first so sleeved garments are never mistaken for strapless)
  // Never infer sleeves from alpha mask when the item metadata explicitly says sleeveless/tank/vest/camisole.
  const gaSleeveLen = String(garment?.garment_anatomy?.sleeve_length || garment?.rawItem?.garment_anatomy?.sleeve_length || '').toLowerCase();
  const isExplicitlySleeveless =
    gaSleeveLen === 'sleeveless' ||
    (RE_EXPLICIT_SLEEVELESS_PROFILE.test(fullMeta) &&
      !/\b(?:long[-\s]?sleeved?|short[-\s]?sleeved?|with\s+sleeves?)\b|שרוול\s*(?:ארוך|קצר)|שרוולים/i.test(fullMeta));
  let sleeveFromMask = null;
  let sleeveSpanRatio = 0;
  if (isUpperBody && !isExplicitlySleeveless) {
    let wingMaxRel = 0;
    let maxWingScale = 1.0;
    let cuffRelW = 1.0;
    let maxLatReachRatio = 0;
    const isLongBodyCanvas = isDress || isNonMermaidArchetype;
    const shoulderNorm = Math.max(0.06, (shoulderTrunkW / Math.max(1, nx)) * aspect);
    const bodyStartK = Math.max(0, jShoulder - jTop);
    const wingLimitK = Math.min(hRows, Math.floor(bodyStartK + bodyHeightRows * (isLongBodyCanvas ? 0.78 : 0.94)));

    for (let k = bodyStartK; k <= wingLimitK; k++) {
      const wO = rowOuterRight[k] - rowOuterLeft[k];
      const wT = rowTrunkRight[k] - rowTrunkLeft[k];
      const isSeparatedWing = wT > 1 && wO / wT > 1.18;
      const isMergedWing = !isSeparatedWing && hasMergedUpperWings && wO > shoulderTrunkW * 1.24;
      if (isSeparatedWing || isMergedWing) {
        const wingRel = Math.max(0, (jTop + k - jShoulder) / Math.max(1, bodyHeightRows));
        const ratio = isSeparatedWing ? (wO / Math.max(1, wT)) : (wO / Math.max(1, shoulderTrunkW));
        wingMaxRel = Math.max(wingMaxRel, wingRel);
        maxWingScale = Math.max(maxWingScale, ratio);
        cuffRelW = ratio;

        const latReach = isSeparatedWing
          ? Math.max(Math.max(0, rowTrunkLeft[k] - rowOuterLeft[k]), Math.max(0, rowOuterRight[k] - rowTrunkRight[k]))
          : Math.max(0, (wO - shoulderTrunkW * 1.04) * 0.5);
        const dxNorm = (latReach / Math.max(1, nx)) * aspect;
        const dyNorm = Math.max(0, (jTop + k - jShoulder) / Math.max(1, ny));
        const latRatio = (dxNorm / shoulderNorm) * cosTilt;
        const armArcRatio = (Math.hypot(dxNorm, Math.max(0, dyNorm - 0.08 * shoulderNorm)) / shoulderNorm) * cosTilt;
        if (latRatio > maxLatReachRatio) maxLatReachRatio = latRatio;
        if (armArcRatio > sleeveSpanRatio) sleeveSpanRatio = armArcRatio;
      }
    }
    if (separatedWingRows >= 3) {
      const sepRelFromShoulder = Math.max(0, ((jTop + separatedWingMaxRel * hRows) - jShoulder) / Math.max(1, bodyHeightRows));
      if (sepRelFromShoulder > wingMaxRel) wingMaxRel = sepRelFromShoulder;
    }

    const isBellSleeve = /\b(?:bell|flared|trumpet|bishop|batwing|dolman)\s*sleeves?\b|שרוול\s*פעמון/i.test(fullMeta);
    const longThresh = isLongBodyCanvas ? 0.44 : 0.68;
    const threeQThresh = isLongBodyCanvas ? 0.30 : 0.54;
    // Image-first sleeve classification: clearly measured wing reach (`wingMaxRel` + `sleeveSpanRatio`)
    // overrides generic t-shirt/sweater/jacket text assumptions without falsely promoting splayed flat-lay short sleeves.
    if ((wingMaxRel >= longThresh && sleeveSpanRatio >= 0.90) || (wingMaxRel >= 0.52 && sleeveSpanRatio >= 1.18) || maxLatReachRatio >= 1.12) {
      sleeveFromMask = { type: 'long', factor: 1.0, cuffScale: isBellSleeve ? clamp(cuffRelW * 0.78, 1.10, 1.35) : 1.0 };
    } else if ((wingMaxRel >= threeQThresh && sleeveSpanRatio >= 0.72) || (wingMaxRel >= 0.46 && sleeveSpanRatio >= 0.88) || maxLatReachRatio >= 0.92) {
      sleeveFromMask = { type: 'three_quarter', factor: 0.66, cuffScale: 1.0 };
    } else if (wingMaxRel >= 0.16 || sleeveSpanRatio >= 0.28) {
      sleeveFromMask = { type: 'short', factor: 0.44, cuffScale: 1.0 };
    } else if (wingMaxRel > 0.05 || sleeveSpanRatio >= 0.12) {
      sleeveFromMask = { type: 'cap', factor: 0.18, cuffScale: 1.0 };
    }
  }

  // Neckline heuristic: resolution-independent top-down central cutout scanner + per-column contour
  // Handles wide boat/scoop/square/V/plunge openings on full-length dresses AND shorter tops accurately.
  let necklineFromMask = null;
  let topDropByU = null;
  let isSweetheartFromMask = false;
  let neckCutout = null;
  if (isUpperBody) {
    const refShoulderPx = Math.max(2, shoulderTrunkW || chestW);
    const refShoulderWorldW = Math.max(0.06, (refShoulderPx / Math.max(1, nx)) * aspect);
    const topDownMaxK = Math.min(hRows, Math.floor(hRows * (isDress ? 0.30 : 0.42)));
    const gapWidths = [];
    let solidAfterGap = 0;
    let solidAtStart = 0;
    for (let k = 0; k <= topDownMaxK; k++) {
      const runs = runsByRow[jTop + k] || [];
      let foundGap = 0;
      if (runs.length >= 2) {
        const oMinRow = runs[0][0];
        const oMaxRow = runs[runs.length - 1][1];
        const rowSpan = Math.max(1, oMaxRow - oMinRow);
        for (let r = 0; r < runs.length - 1; r++) {
          const rL = runs[r];
          const rR = runs[r + 1];
          if (rL[1] <= colMid + nx * 0.12 && rR[0] >= colMid - nx * 0.12) {
            const g = rR[0] - rL[1];
            if (g >= Math.max(1.5, nx * 0.03) && g < rowSpan * 0.90) {
              foundGap = g;
              break;
            }
          }
        }
      }
      if (foundGap > 0) {
        gapWidths.push(foundGap);
        solidAfterGap = 0;
      } else if (gapWidths.length > 0) {
        solidAfterGap++;
        if (solidAfterGap >= 2) break;
      } else {
        solidAtStart++;
        if (solidAtStart >= 3) break;
      }
    }

    const gapRows = gapWidths.length;
    const depthWorldH = (gapRows / Math.max(1, ny)) * cosTilt;
    const depthOverShoulder = depthWorldH / refShoulderWorldW;
    const gapTopW = gapRows > 0 ? median(gapWidths.slice(0, Math.max(1, Math.ceil(gapRows * 0.28)))) : 0;
    const gapBotW = gapRows > 0 ? median(gapWidths.slice(Math.floor(gapRows * 0.70))) : 0;
    const widthOverShoulder = gapRows > 0 ? clamp(gapTopW / refShoulderPx, 0, 1.0) : 0;
    const botToTopRatio = gapTopW > 0 ? gapBotW / Math.max(1, gapTopW) : 0;

    // Merged cap-sleeve detection (sheath dresses & cap-sleeve blouses whose short wing merges into bodice)
    if (!sleeveFromMask && !isExplicitlySleeveless) {
      const capK0 = clamp(Math.floor(hRows * 0.04), 0, hRows);
      const capK1 = clamp(Math.ceil(hRows * 0.16), capK0, hRows);
      let capPeakOuterW = 0;
      for (let k = capK0; k <= capK1; k++) {
        const wO = rowOuterRight[k] - rowOuterLeft[k];
        if (wO > capPeakOuterW) capPeakOuterW = wO;
      }
      const uaK0 = clamp(Math.floor(hRows * 0.19), 0, hRows);
      const uaK1 = clamp(Math.ceil(hRows * 0.32), uaK0, hRows);
      const uaWs = [];
      for (let k = uaK0; k <= uaK1; k++) {
        const wO = rowOuterRight[k] - rowOuterLeft[k];
        if (wO > 1) uaWs.push(wO);
      }
      const underarmBodiceW = uaWs.length ? percentile(uaWs, 0.25) : 0;
      const topTipW = Math.min(
        rowOuterRight[0] - rowOuterLeft[0],
        rowOuterRight[Math.min(hRows, 1)] - rowOuterLeft[Math.min(hRows, 1)]
      );
      const hasShoulderSlopeOrOpenNeck = (capPeakOuterW > 1 && topTipW < capPeakOuterW * 0.92) || gapRows >= 2;
      if (hasShoulderSlopeOrOpenNeck && underarmBodiceW > 1 && capPeakOuterW >= underarmBodiceW * 1.18) {
        const capLatNorm = (((capPeakOuterW - underarmBodiceW) * 0.5) / Math.max(1, nx)) * aspect;
        const uaNorm = Math.max(0.06, (underarmBodiceW / Math.max(1, nx)) * aspect);
        const capLatRatio = (capLatNorm / uaNorm) * cosTilt;
        if (capLatRatio >= 0.09) {
          sleeveFromMask = { type: 'cap', factor: 0.20, cuffScale: 1.0 };
        }
      }
    }

    const topRatio = (rowTrunkRight[0] - rowTrunkLeft[0]) * cosTilt / Math.max(1, chestW);
    if (isOneShoulder) {
      necklineFromMask = 'one_shoulder';
    } else if (!sleeveFromMask && !isNonMermaidArchetype && gapRows === 0 && topRatio >= 0.92 && topRatio <= 1.22) {
      // Wide continuous flat top edge across full bust (no narrower shoulder/collar slopes or sleeve wings)
      const row3W = (rowTrunkRight[Math.min(hRows, 3)] - rowTrunkLeft[Math.min(hRows, 3)]) * cosTilt;
      const row6W = (rowTrunkRight[Math.min(hRows, 6)] - rowTrunkLeft[Math.min(hRows, 6)]) * cosTilt;
      if (row3W / Math.max(1, chestW) >= 0.90 && Math.abs(row6W - (rowTrunkRight[0] - rowTrunkLeft[0]) * cosTilt) <= chestW * 0.06) {
        necklineFromMask = 'strapless';
      }
    } else if (!sleeveFromMask && !isNonMermaidArchetype && rawSlot !== 'outerwear' && gapRows === 0 && topRatio <= 0.44) {
      necklineFromMask = 'halter';
    } else if (gapRows >= 2) {
      if (depthOverShoulder >= 0.24 && botToTopRatio < 0.46) {
        necklineFromMask = 'v_neck';
      } else if (depthOverShoulder >= 0.16 && botToTopRatio >= 0.72 && widthOverShoulder < 0.68) {
        necklineFromMask = 'square';
      } else if (widthOverShoulder >= 0.50 && depthOverShoulder >= 0.09 && depthOverShoulder <= 0.30 && botToTopRatio >= 0.40) {
        necklineFromMask = 'boat_neck';
      } else if (depthOverShoulder >= 0.16) {
        necklineFromMask = 'scoop';
      } else {
        necklineFromMask = 'crew_neck';
      }
    }

    // Per-column top contour across 9 horizontal buckets (captures sweetheart cups & plunge)
    const upperK = Math.min(hRows, Math.max(2, Math.floor(hRows * (isDress ? 0.32 : 0.44))));
    let topSpanL = rowOuterLeft[Math.min(hRows, Math.floor(hRows * 0.25))];
    let topSpanR = rowOuterRight[Math.min(hRows, Math.floor(hRows * 0.25))];
    for (let k = 0; k <= Math.min(hRows, Math.floor(hRows * 0.25)); k++) {
      if (rowOuterLeft[k] < topSpanL) topSpanL = rowOuterLeft[k];
      if (rowOuterRight[k] > topSpanR) topSpanR = rowOuterRight[k];
    }
    const topSpanW = Math.max(2, topSpanR - topSpanL);
    const nTopB = 9;
    topDropByU = new Array(nTopB).fill(0);
    for (let b = 0; b < nTopB; b++) {
      const colStart = Math.floor(topSpanL + (b / nTopB) * topSpanW);
      const colEnd = Math.ceil(topSpanL + ((b + 1) / nTopB) * topSpanW);
      let firstJ = jTop + upperK;
      for (let j = jTop; j <= jTop + upperK; j++) {
        const runs = runsByRow[j] || [];
        if (runs.some(([ra, rb]) => rb >= colStart && ra <= colEnd)) {
          firstJ = j;
          break;
        }
      }
      topDropByU[b] = clamp((firstJ - jTop) / Math.max(1, hRows), 0, 0.28);
    }

    // 17-sample shoulder-normalized neckline curve across upper trunk span
    const nCurveB = 17;
    const curveByU = new Array(nCurveB).fill(0);
    const neckSpanL = rowTrunkLeft[Math.min(hRows, Math.floor(hRows * 0.16))] ?? topSpanL;
    const neckSpanR = rowTrunkRight[Math.min(hRows, Math.floor(hRows * 0.16))] ?? topSpanR;
    const cSpanL = Math.min(topSpanL, neckSpanL);
    const cSpanR = Math.max(topSpanR, neckSpanR);
    const cSpanW = Math.max(2, cSpanR - cSpanL);
    for (let b = 0; b < nCurveB; b++) {
      const colStart = Math.floor(cSpanL + (b / nCurveB) * cSpanW);
      const colEnd = Math.ceil(cSpanL + ((b + 1) / nCurveB) * cSpanW);
      let firstJ = jTop + upperK;
      for (let j = jTop; j <= jTop + upperK; j++) {
        const runs = runsByRow[j] || [];
        if (runs.some(([ra, rb]) => rb >= colStart && ra <= colEnd)) {
          firstJ = j;
          break;
        }
      }
      curveByU[b] = clamp((((firstJ - jTop) / Math.max(1, ny)) * cosTilt) / refShoulderWorldW, 0, 0.72);
    }

    const cupMaxDrop = Math.min(topDropByU[2], topDropByU[6]);
    if (topDropByU[4] > cupMaxDrop + 0.032 && (topDropByU[1] > topDropByU[2] * 0.7 || topDropByU[7] > topDropByU[6] * 0.7)) {
      isSweetheartFromMask = true;
      if (!necklineFromMask || necklineFromMask === 'scoop' || necklineFromMask === 'v_neck' || necklineFromMask === 'strapless' || necklineFromMask === 'boat_neck') {
        necklineFromMask = 'sweetheart';
      }
    }
    // Never leave `necklineFromMask === 'strapless'` when center top row has a sweetheart/V/scoop dip
    if (necklineFromMask === 'strapless' && (isSweetheartFromMask || topDropByU[4] > 0.035 || gapRows > 0)) {
      necklineFromMask = isSweetheartFromMask ? 'sweetheart' : 'scoop';
    }

    if (gapRows >= 2 || isSweetheartFromMask) {
      neckCutout = {
        hasOpenCutout: gapRows >= 2,
        shape: necklineFromMask,
        depthOverShoulder,
        widthOverShoulder,
        botToTopRatio,
        isPlunge: depthOverShoulder >= 0.38,
        curveByU,
      };
    }
  }

  // Asymmetric / high-low hem curve across 9 horizontal buckets
  const hemBuckets = 9;
  const hemLiftByU = new Array(hemBuckets).fill(0);
  const botLeft = rowOuterLeft[hRows];
  const botRight = rowOuterRight[hRows];
  const botSpan = Math.max(2, botRight - botLeft);
  let minBotJ = jBot;
  const colBottomJ = new Int32Array(hemBuckets).fill(jBot);
  for (let b = 0; b < hemBuckets; b++) {
    const colStart = Math.floor(botLeft + (b / hemBuckets) * botSpan);
    const colEnd = Math.ceil(botLeft + ((b + 1) / hemBuckets) * botSpan);
    let lastJ = jTop;
    for (let j = jBot; j >= Math.max(jTop, jBot - Math.floor(hRows * 0.45)); j--) {
      const runs = runsByRow[j] || [];
      if (runs.some(([ra, rb]) => rb >= colStart && ra <= colEnd)) {
        lastJ = j;
        break;
      }
    }
    colBottomJ[b] = lastJ;
    if (lastJ < minBotJ) minBotJ = lastJ;
  }
  const hasAsymmetricHem = (jBot - minBotJ) / Math.max(1, hRows) > 0.042;
  if (hasAsymmetricHem) {
    for (let b = 0; b < hemBuckets; b++) {
      hemLiftByU[b] = clamp((jBot - colBottomJ[b]) / Math.max(1, hRows), 0, 0.34);
    }
  }

  return {
    cosTilt,
    skirtShape,
    waistRelY,
    waistToChest,
    hemToHip,
    kneeToHip,
    widthByV,
    legToWaistRatio,
    shoulderTrunkW,
    bodyHeightRows,
    jShoulder,
    heightToShoulderRatio,
    topWaistW,
    bottomHeightToWaistRatio,
    sleeveSpanRatio,
    heightToWaistRatio,
    heightToTorsoRatio,
    necklineFromMask,
    isSweetheartFromMask,
    neckCutout,
    topDropByU,
    isOneShoulder,
    oneShoulderSign: jFirstLeft > jFirstRight ? 1 : -1,
    sleeveFromMask,
    hasSlit: slitRows >= Math.max(3, Math.floor(hRows * 0.08)),
    slitStartRel,
    hasAsymmetricHem,
    hemLiftByU,
  };
}
