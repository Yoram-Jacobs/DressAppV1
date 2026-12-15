import React, { useMemo, useState, useEffect } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { buildAvatarMorphField, applyAvatarMorphsToGeometry } from '@/lib/avatarMorphField';
import { MALE_HEAD_POSTURE_SHIFT_Z } from '@/lib/avatarPosture';
import { MALE_GLB_URL, FEMALE_GLB_URL } from './AvatarMesh3D';
import {
  resolveFootwearSpec,
  createHeelGeometry,
  createFootwearHardwareGeometry,
  poseGeometry,
} from '@/lib/footwearFitting';
import {
  extractShoePhotoLayout,
  createRealisticFootwearGeometry,
  normalizeFlatFootwearSpec,
  normalizeFootwearSpecWithLayout,
} from '@/lib/footwearBuilder3D';
import { synthesizeBootSurfaceAtlas } from '@/lib/bootSurfaceAtlas';
import {
  resolveBagSpec,
  extractBagPhotoLayout,
  createRealisticBagGeometry,
} from '@/lib/bagBuilder3D';
import {
  isGloveText,
  resolveGloveSpec,
  extractGlovePhotoLayout,
  createRealisticGlovesGeometry,
} from '@/lib/gloveBuilder3D';
import {
  resolveBeltSpec,
  extractBeltPhotoLayout,
  drawBeltStrapTextureCanvas,
  createRealisticBeltGeometry,
} from '@/lib/beltBuilder3D';
import {
  DEFAULT_TORSO_FEMALE,
  DEFAULT_TORSO_MALE,
  DEFAULT_LEG_FEMALE,
  DEFAULT_LEG_MALE,
  sampleAnatomicalNeckRing,
  RE_SKIRT_TERMS,
  RE_BLAZER_JACKET_CUT,
  RE_COAT_OUTER_CUT,
  RE_EXPLICIT_LONG_COAT,
  RE_KURTA_ARCHETYPE,
  RE_ROBE_ARCHETYPE,
  RE_SLEEVED_CULTURAL_ARCHETYPE,
  RE_TUNIC_CUT,
  resolveGarmentLength,
  extractApparelSilhouetteProfile,
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
  createRealisticTopGeometry,
  createRealisticHeadwearGeometry,
} from '@/lib/garmentBuilder3D';
import { buildUnicodeTermRegex, hasUnicodeTerm } from '@/lib/unicodeMatch';
import { detectNecklineStyleFromText } from '@/lib/necklineClassifier';
import { isHoodedGarment } from '@/lib/garmentTemplatesCatalog';
import {
  resolveCollarLapelShaderConfig,
  attachCollarLapelShader,
  updateCollarLapelUniforms,
} from '@/lib/collarLapelShader';
import {
  isHijabGarment,
  createSynthesizedHijabTexture,
} from '@/lib/hijabTextureSynthesizer';

const RE_SHORTS_TERMS = buildUnicodeTermRegex([
  'shorts', 'short pants', 'bermuda', 'hotpants', 'booty short', 'trunks', 'boxers',
  'שורטס', 'שורט', 'ברמודה', 'קצרים', 'מכנסיים קצרים', 'מכנס קצר', 'מכנסי ים',
  'شورت', 'برمودا', 'pantalón corto', 'pantaloncini', 'kurze hose', 'шорты', 'бермуды',
  '短裤', '热裤', 'ハーフパンツ', 'ショートパンツ', '반바지', '쇼츠',
]);

const RE_NON_TUCKABLE_TOP = buildUnicodeTermRegex([
  'overcoat', 'trench', 'jacket', 'blazer', 'coat', 'hoodie', 'hooded', 'cardigan',
  'tunic', 'kurta', 'kurti', 'sherwani', 'robe', 'kimono', 'kaftan', 'caftan', 'thobe', 'abaya', 'duster',
  'peplum', 'corset', 'bustier', 'vest', 'waistcoat', 'gilet',
  'מעיל', "ז'קט", "ג'קט", 'בלייזר', 'קפוצ׳ון', "קפוצ'ון", 'קרדיגן', 'טוניקה', 'קורטה', 'כורטה', 'קורטי', 'שרוואני', 'שרואני', 'שרבני', 'שרבאני', 'חלוק', 'קימונו', 'כפתן', 'תוב', 'עבאיה', 'קורסט', 'מחוך', 'בוסטייה', 'וסט', 'אפודה',
  'بليزر', 'جاكيت', 'كورسيه', 'هودي', 'كورتا', 'قفطان', 'عباية',
]);

function checkTuckableTop(rawSlot, garmentText) {
  return rawSlot === 'top' && !hasUnicodeTerm(garmentText, RE_NON_TUCKABLE_TOP);
}
import {
  analyzeGarmentFit,
  chooseGridResolution,
  resampleAlphaMask,
  extractRowRuns,
  classifyGroupView,
  resolveGroupViews,
  synthesizeBackFabricData,
  resolveBottomLength,
} from '@/lib/garmentSilhouette';
import { buildMultiViewGarmentTextures } from '@/lib/multiViewTextureCompositor';

// ─── Anatomical Profiles Imported from Single Source of Truth (garmentBuilder3D) ───

export const TORSO_PROFILE_FEMALE = DEFAULT_TORSO_FEMALE;
export const TORSO_PROFILE_MALE = DEFAULT_TORSO_MALE;
export const LEG_PROFILE_FEMALE = DEFAULT_LEG_FEMALE;
export const LEG_PROFILE_MALE = DEFAULT_LEG_MALE;

/**
 * Piecewise linear interpolation across anatomical depth & contour profiles.
 */
function interpolateProfile(profile, y) {
  if (y >= profile[0].y) return { ...profile[0] };
  const last = profile[profile.length - 1];
  if (y <= last.y) return { ...last };

  for (let i = 0; i < profile.length - 1; i++) {
    const p1 = profile[i];
    const p2 = profile[i + 1];
    if (y <= p1.y && y >= p2.y) {
      const t = (p1.y - y) / (p1.y - p2.y);
      const res = {};
      Object.keys(p1).forEach((key) => {
        if (key === 'y') res.y = y;
        else res[key] = p1[key] * (1 - t) + p2[key] * t;
      });
      return res;
    }
  }
  return { ...last };
}

export function getTorsoSlice(y, isMale) {
  const profile = isMale ? TORSO_PROFILE_MALE : TORSO_PROFILE_FEMALE;
  return interpolateProfile(profile, y);
}

export function getLegSlice(y, isMale) {
  const profile = isMale ? LEG_PROFILE_MALE : LEG_PROFILE_FEMALE;
  return interpolateProfile(profile, y);
}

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
 * Backward compatibility helper for unit tests.
 */
export function extractImageAlphaBounds(img) {
  if (!img) return { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true };
  const w = img.naturalWidth || img.width || 1;
  const h = img.naturalHeight || img.height || 1;
  return { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: (w / h) > 0.80 };
}

// ─── High-Fidelity Garment Texture Loader with In-Memory Alpha Tight-Cropping ───

// Bounded LRU cache (capped at 16 textures) with automatic VRAM disposal
const MAX_TEXTURE_CACHE_ENTRIES = 16;
const textureCache = new Map();
const pendingTexturePromises = new Map();

function setTextureCache(key, entry) {
  if (textureCache.has(key)) {
    textureCache.delete(key);
  } else if (textureCache.size >= MAX_TEXTURE_CACHE_ENTRIES) {
    const oldestKey = textureCache.keys().next().value;
    const oldEntry = textureCache.get(oldestKey);
    if (oldEntry) {
      oldEntry.texture?.dispose?.();
      oldEntry.opaqueTexture?.dispose?.();
      oldEntry.filledTexture?.dispose?.();
      oldEntry.backTexture?.dispose?.();
      oldEntry.fabricTileTexture?.dispose?.();
      oldEntry.collarTexture?.dispose?.();
      oldEntry.hoodTexture?.dispose?.();
    }
    textureCache.delete(oldestKey);
  }
  textureCache.set(key, entry);
}

/** Mean colour, silhouette area and texture busyness of a cut-out canvas. */
function computeCanvasStats(canvas) {
  const S = 48;
  const aspect = canvas.width / Math.max(1, canvas.height);
  const sw = aspect >= 1 ? S : Math.max(8, Math.round(S * aspect));
  const sh = aspect >= 1 ? Math.max(8, Math.round(S / aspect)) : S;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(canvas, 0, 0, sw, sh);
  const d = cx.getImageData(0, 0, sw, sh).data;
  let r = 0, g = 0, b = 0, n = 0;
  const lum = [];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    lum.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  const mean = n ? [r / n, g / n, b / n] : [128, 128, 128];
  const meanLum = lum.length ? lum.reduce((a, v) => a + v, 0) / lum.length : 128;
  const variance = lum.length ? lum.reduce((a, v) => a + (v - meanLum) * (v - meanLum), 0) / lum.length : 0;
  return { mean, area: n / (sw * sh), aspect, stdev: Math.sqrt(variance) };
}

/**
 * Mirrors opaque garment pixels horizontally outward by `padDistance` pixels along each row.
 * Unlike nearest-neighbour smearing, mirror padding preserves the natural fabric grain, weave,
 * texture, and color variations seamlessly across the silhouette flank so side views never smear.
 */
function mirrorPadEdges(canvas, padDistance = 24) {
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;

    for (let y = 0; y < H; y++) {
      const row = y * W;
      const spans = [];
      let inSpan = false;
      let spanStart = 0;
      for (let x = 0; x < W; x++) {
        const a = d[(row + x) * 4 + 3];
        if (a >= 120) {
          if (!inSpan) {
            inSpan = true;
            spanStart = x;
          }
        } else {
          if (inSpan) {
            spans.push([spanStart, x - 1]);
            inSpan = false;
          }
        }
      }
      if (inSpan) {
        spans.push([spanStart, W - 1]);
      }

      for (let s = 0; s < spans.length; s++) {
        const [a, b] = spans[s];
        const spanLen = b - a + 1;
        if (spanLen < 2) continue;

        // Mirror to the left into transparent margin
        const leftLimit = s === 0 ? 0 : Math.floor((spans[s - 1][1] + a) / 2) + 1;
        const padL = Math.min(padDistance, a - leftLimit);
        for (let k = 1; k <= padL; k++) {
          const targetX = a - k;
          const targetO = (row + targetX) * 4;
          if (d[targetO + 3] >= 200) continue;
          const srcX = Math.min(a + 2, a + (k - 1));
          const srcO = (row + srcX) * 4;
          d[targetO] = d[srcO];
          d[targetO + 1] = d[srcO + 1];
          d[targetO + 2] = d[srcO + 2];
          d[targetO + 3] = 255;
        }

        // Mirror to the right into transparent margin
        const rightLimit = s === spans.length - 1 ? W - 1 : Math.ceil((b + spans[s + 1][0]) / 2) - 1;
        const padR = Math.min(padDistance, rightLimit - b);
        for (let k = 1; k <= padR; k++) {
          const targetX = b + k;
          const targetO = (row + targetX) * 4;
          if (d[targetO + 3] >= 200) continue;
          const srcX = Math.max(b - 2, b - (k - 1));
          const srcO = (row + srcX) * 4;
          d[targetO] = d[srcO];
          d[targetO + 1] = d[srcO + 1];
          d[targetO + 2] = d[srcO + 2];
          d[targetO + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  } catch (err) {
    console.warn('mirrorPadEdges failed:', err);
  }
}

/**
 * Dilates opaque edge RGB+alpha outward by `passes` pixels and bridges narrow interior
 * scanline pinholes so boundary triangles of the 3D silhouette shell never clip or tear.
 */
function dilateCanvasEdges(canvas, passes = 6) {
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;

    // 1. Solidify semi-opaque garment pixels and bridge tiny interior pinholes (<= 1.8% width)
    // Never bridge across separated pant legs or sleeve gaps!
    const maxGap = Math.max(2, Math.round(W * 0.018));
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let prevX = -1;
      for (let x = 0; x < W; x++) {
        const o = (row + x) * 4;
        if (d[o + 3] >= 80) {
          d[o + 3] = 255;
          if (prevX >= 0 && x - prevX > 1 && x - prevX - 1 <= maxGap) {
            const oL = (row + prevX) * 4;
            const span = x - prevX;
            for (let k = 1; k < span; k++) {
              const t = k / span;
              const oM = (row + prevX + k) * 4;
              d[oM] = Math.round(d[oL] * (1 - t) + d[o] * t);
              d[oM + 1] = Math.round(d[oL + 1] * (1 - t) + d[o + 1] * t);
              d[oM + 2] = Math.round(d[oL + 2] * (1 - t) + d[o + 2] * t);
              d[oM + 3] = 255;
            }
          }
          prevX = x;
        }
      }
    }

    // 1b. Bridge vertical gaps across interior rows in the upper half (e.g. horizontal cuts/creases across chest graphics <= 7% height)
    const maxVertGap = Math.max(4, Math.round(H * 0.07));
    const maxVertBridgeY = Math.round(H * 0.55);
    for (let x = 0; x < W; x++) {
      let prevY = -1;
      for (let y = 0; y < maxVertBridgeY; y++) {
        const o = (y * W + x) * 4;
        if (d[o + 3] >= 128) {
          if (prevY >= 0 && y - prevY > 1 && y - prevY - 1 <= maxVertGap) {
            const oTop = (prevY * W + x) * 4;
            const spanY = y - prevY;
            for (let k = 1; k < spanY; k++) {
              const t = k / spanY;
              const oM = ((prevY + k) * W + x) * 4;
              if (d[oM + 3] < 128) {
                d[oM] = Math.round(d[oTop] * (1 - t) + d[o] * t);
                d[oM + 1] = Math.round(d[oTop + 1] * (1 - t) + d[o + 1] * t);
                d[oM + 2] = Math.round(d[oTop + 2] * (1 - t) + d[o + 2] * t);
                d[oM + 3] = 255;
              }
            }
          }
          prevY = y;
        }
      }
    }

    // 2. Outward 4-neighbour RGB+alpha edge bleed
    for (let pass = 0; pass < passes; pass++) {
      const prev = new Uint8ClampedArray(d);
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const p = row + x;
          const o = p * 4;
          if (prev[o + 3] >= 200) continue;
          let r = 0, g = 0, b = 0, cnt = 0;
          if (x > 0 && prev[o - 1] >= 200) {
            r += prev[o - 4]; g += prev[o - 3]; b += prev[o - 2]; cnt++;
          }
          if (x < W - 1 && prev[o + 7] >= 200) {
            r += prev[o + 4]; g += prev[o + 5]; b += prev[o + 6]; cnt++;
          }
          if (y > 0 && prev[(p - W) * 4 + 3] >= 200) {
            const uo = (p - W) * 4;
            r += prev[uo]; g += prev[uo + 1]; b += prev[uo + 2]; cnt++;
          }
          if (y < H - 1 && prev[(p + W) * 4 + 3] >= 200) {
            const doff = (p + W) * 4;
            r += prev[doff]; g += prev[doff + 1]; b += prev[doff + 2]; cnt++;
          }
          if (cnt > 0) {
            d[o] = Math.round(r / cnt);
            d[o + 1] = Math.round(g / cnt);
            d[o + 2] = Math.round(b / cnt);
            d[o + 3] = 255;
          }
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  } catch {
    // ignore canvas security/read errors in headless mocks
  }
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
 * Detects smooth multi-tone fabric washes (e.g. washed indigo denim thighs/knees, ombre fades)
 * directly from front cutout pixels so garments lacking explicit wash tags still keep their wash.
 */
export function detectSmoothWashPattern(data, w, h) {
  if (!data || w < 16 || h < 16) return false;
  let yTop = -1;
  let yBottom = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (yTop < 0) yTop = y;
        yBottom = y;
        break;
      }
    }
  }
  if (yTop < 0 || yBottom - yTop < 16) return false;

  const oh = yBottom - yTop + 1;
  const yStart = Math.min(yBottom, yTop + Math.floor(oh * 0.34));
  const yEnd = Math.min(yBottom, yTop + Math.floor(oh * 0.88));
  const strideY = Math.max(2, Math.floor((yEnd - yStart + 1) / 28));
  let washRows = 0;
  let scannedRows = 0;

  for (let y = yStart; y <= yEnd; y += strideY) {
    const rowOff = y * w * 4;
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);

    for (const [xMin, xMax] of runs) {
      const span = xMax - xMin + 1;
      if (span < 18) continue;

      let eR = 0, eG = 0, eB = 0, eN = 0;
      const eL = Math.max(1, Math.floor(span * 0.12));
      const eRStart = Math.min(span - 1, Math.floor(span * 0.88));
      for (let i = Math.floor(span * 0.02); i < span; i++) {
        if (i >= eL && i < eRStart) continue;
        if (i > Math.floor(span * 0.98)) break;
        const o = rowOff + (xMin + i) * 4;
        if (data[o + 3] >= 96) {
          eR += data[o]; eG += data[o + 1]; eB += data[o + 2]; eN++;
        }
      }

      let mR = 0, mG = 0, mB = 0, mN = 0;
      const mStart = Math.floor(span * 0.30);
      const mEnd = Math.ceil(span * 0.70);
      let jumpSum = 0;
      let jumpN = 0;
      let prevLum = -1;
      for (let i = mStart; i <= mEnd; i += 2) {
        const o = rowOff + (xMin + i) * 4;
        if (data[o + 3] >= 96) {
          const r = data[o], g = data[o + 1], b = data[o + 2];
          mR += r; mG += g; mB += b; mN++;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (prevLum >= 0) {
            jumpSum += Math.abs(lum - prevLum);
            jumpN++;
          }
          prevLum = lum;
        }
      }

      if (eN >= 2 && mN >= 4) {
        scannedRows++;
        const dWash = Math.hypot(
          mR / mN - eR / eN,
          mG / mN - eG / eN,
          mB / mN - eB / eN
        );
        const avgJump = jumpN > 0 ? jumpSum / jumpN : 0;
        if (dWash >= 13 && avgJump < 12) {
          washRows++;
        }
      }
    }
  }

  return scannedRows >= 6 && (washRows / scannedRows) >= 0.35;
}

/**
 * Reconstructs clean back-view fabric data for washed/denim/gradient garments:
 *   - Keeps authentic washed pattern, thigh/knee fades, color gradients, and weave grain.
 *   - Smoothly removes front-only hardware (zipper fly, waistband button, front placket, rivets).
 */
export function synthesizeWashedBackData(data, w, h, rawSlot = 'bottom') {
  if (!data || w < 12 || h < 12) return data;

  let yTop = -1;
  let yBottom = -1;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (yTop < 0) yTop = y;
        yBottom = y;
        break;
      }
    }
  }
  if (yTop < 0 || yBottom - yTop < 12) return data;
  const opaqueH = yBottom - yTop + 1;

  const findRowRuns = (rowOff) => {
    const runs = [];
    let inRun = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] >= 96) {
        if (!inRun) {
          inRun = true;
          rStart = x;
        }
      } else if (inRun) {
        inRun = false;
        runs.push([rStart, x - 1]);
      }
    }
    if (inRun) runs.push([rStart, w - 1]);
    return runs;
  };

  const bridgeCenterWithFlankGrain = (rowOff, xMin, xMax, uL, uR, y) => {
    const span = xMax - xMin + 1;
    if (span < 16) return;
    const iL = Math.max(1, Math.floor(uL * span));
    const iR = Math.min(span - 2, Math.ceil(uR * span));
    if (iR <= iL + 2) return;

    const flStart = Math.max(0, Math.floor((uL - 0.16) * span));
    const flEnd = Math.max(flStart + 1, Math.floor((uL - 0.015) * span));
    const frStart = Math.min(span - 1, Math.ceil((uR + 0.015) * span));
    const frEnd = Math.min(span, Math.ceil((uR + 0.16) * span));

    const lPx = [];
    let lSumR = 0, lSumG = 0, lSumB = 0;
    for (let i = flStart; i < flEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] >= 96) {
        const px = [data[o], data[o + 1], data[o + 2]];
        lPx.push(px);
        lSumR += px[0]; lSumG += px[1]; lSumB += px[2];
      }
    }

    const rPx = [];
    let rSumR = 0, rSumG = 0, rSumB = 0;
    for (let i = frStart; i < frEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] >= 96) {
        const px = [data[o], data[o + 1], data[o + 2]];
        rPx.push(px);
        rSumR += px[0]; rSumG += px[1]; rSumB += px[2];
      }
    }
    if (lPx.length === 0 && rPx.length === 0) return;

    const cL = lPx.length > 0
      ? [lSumR / lPx.length, lSumG / lPx.length, lSumB / lPx.length]
      : [rSumR / rPx.length, rSumG / rPx.length, rSumB / rPx.length];
    const cR = rPx.length > 0
      ? [rSumR / rPx.length, rSumG / rPx.length, rSumB / rPx.length]
      : cL;

    const grainPool = [...lPx, ...rPx];
    const feather = 3;
    const fStart = Math.max(0, iL - feather);
    const fEnd = Math.min(span - 1, iR + feather);
    for (let i = fStart; i <= fEnd; i++) {
      const o = rowOff + (xMin + i) * 4;
      if (data[o + 3] < 96) continue;
      const t = (i - iL) / Math.max(1, iR - iL);
      const tc = Math.max(0, Math.min(1, t));
      const s = tc * tc * (3 - 2 * tc);
      const baseR = (1 - s) * cL[0] + s * cR[0];
      const baseG = (1 - s) * cL[1] + s * cR[1];
      const baseB = (1 - s) * cL[2] + s * cR[2];

      const gSample = grainPool[(i + y * 5) % grainPool.length];
      const gMean = s < 0.5 ? cL : cR;
      const synR = baseR + (gSample[0] - gMean[0]) * 0.72;
      const synG = baseG + (gSample[1] - gMean[1]) * 0.72;
      const synB = baseB + (gSample[2] - gMean[2]) * 0.72;

      let alphaBlend = 1;
      if (i < iL) alphaBlend = 1 - (iL - i) / (feather + 1);
      else if (i > iR) alphaBlend = 1 - (i - iR) / (feather + 1);

      data[o] = Math.max(0, Math.min(255, Math.round(data[o] * (1 - alphaBlend) + synR * alphaBlend)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] * (1 - alphaBlend) + synG * alphaBlend)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] * (1 - alphaBlend) + synB * alphaBlend)));
    }
  };

  if (rawSlot === 'bottom') {
    const yFlyEnd = Math.min(yBottom, yTop + Math.floor(opaqueH * 0.34));
    const yPocketEnd = Math.min(yBottom, yTop + Math.floor(opaqueH * 0.24));
    for (let y = yTop; y <= yBottom; y++) {
      const rowOff = y * w * 4;
      const runs = findRowRuns(rowOff);
      for (const [xMin, xMax] of runs) {
        if (y <= yFlyEnd && xMin <= w * 0.42 && xMax >= w * 0.58) {
          const tFly = (y - yTop) / Math.max(1, yFlyEnd - yTop);
          const flyHalf = 0.125 * (1 - 0.42 * tFly);
          bridgeCenterWithFlankGrain(rowOff, xMin, xMax, 0.5 - flyHalf, 0.5 + flyHalf, y);
        }
        // Suppress bright metallic rivets/hangtags in top front pocket corners without disturbing denim wash
        if (y <= yPocketEnd && (xMax - xMin) >= 24) {
          const span = xMax - xMin + 1;
          let sumR = 0, sumG = 0, sumB = 0, cnt = 0;
          for (let i = Math.floor(span * 0.10); i <= Math.ceil(span * 0.90); i += 3) {
            const o = rowOff + (xMin + i) * 4;
            if (data[o + 3] >= 96) {
              sumR += data[o]; sumG += data[o + 1]; sumB += data[o + 2]; cnt++;
            }
          }
          if (cnt >= 6) {
            const meanR = sumR / cnt, meanG = sumG / cnt, meanB = sumB / cnt;
            for (let i = 2; i < span - 2; i++) {
              const o = rowOff + (xMin + i) * 4;
              if (data[o + 3] < 96) continue;
              const dRow = Math.hypot(data[o] - meanR, data[o + 1] - meanG, data[o + 2] - meanB);
              if (dRow > 68) {
                const refI = i < span * 0.5 ? Math.max(2, i - 6) : Math.min(span - 3, i + 6);
                const ro = rowOff + (xMin + refI) * 4;
                if (data[ro + 3] >= 96 && Math.hypot(data[ro] - meanR, data[ro + 1] - meanG, data[ro + 2] - meanB) <= 45) {
                  data[o] = data[ro];
                  data[o + 1] = data[ro + 1];
                  data[o + 2] = data[ro + 2];
                }
              }
            }
          }
        }
      }
    }
    return data;
  }

  // Washed / denim top, jacket, or dress: bridge center placket & inner neck notch while keeping wash fades
  const yNeckEnd = yTop + Math.floor(opaqueH * 0.16);
  for (let y = yTop; y <= yBottom; y++) {
    const rowOff = y * w * 4;
    const runs = findRowRuns(rowOff);
    for (const [xMin, xMax] of runs) {
      if (xMin <= w * 0.42 && xMax >= w * 0.58) {
        const halfW = y <= yNeckEnd ? 0.11 : 0.08;
        bridgeCenterWithFlankGrain(rowOff, xMin, xMax, 0.5 - halfW, 0.5 + halfW, y);
      }
    }
  }
  return data;
}

/**
 * Synthesizes the clean back fabric canvas from the front garment canvas:
 *   - Preserves base fabric colors, washed denim fades, lighting gradients, and repeating
 *     patterns (stripes, plaid, herringbone, houndstooth, knit weave).
 *   - Bridges over center closures (zipper tracks, zipper pulls, button plackets, fly seams).
 *   - Excludes and inpaints front-only logos, graphic prints, and pocket hardware.
 *   - Restores authentic high-frequency fabric grain/weave so the back sheet looks
 *     like real woven cloth rather than a flat solid fill.
 */
export function synthesizeBackFabricCanvas(frontCanvas, dominantColor = '#CBD5E1', options = {}) {
  if (!frontCanvas || typeof document === 'undefined') return frontCanvas;
  const W = frontCanvas.width;
  const H = frontCanvas.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(frontCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, W, H);
    const origData = new Uint8ClampedArray(imgData.data);
    const profile = options?.preserveSurface !== undefined
      ? options
      : resolveBackSynthesisProfile(options);
    // Sleeve-to-torso luminance differences on A-pose jackets/tops must never be mistaken for leg washes.
    const hasBottomWash = profile.rawSlot === 'bottom' && detectSmoothWashPattern(imgData.data, W, H);

    if (profile.mode === 'wash_bottom' || profile.mode === 'wash_garment' || hasBottomWash) {
      synthesizeWashedBackData(imgData.data, W, H, profile.rawSlot || 'bottom');
      ctx.putImageData(imgData, 0, 0);
      return out;
    }

    const fabricTile = options?.fabricTile || null;
    const topUvLayout = options?.topUvLayout || null;
    synthesizeBackFabricData(imgData.data, W, H, fabricTile, topUvLayout);

    // If a front button placket was detected on a uniform fabric garment, cleanly inpaint the
    // narrow vertical placket seam strip with the seamless 2D fabric tile so zero button rims,
    // placket shadows, or vertical stitch lines bleed through to the back view.
    if (
      fabricTile &&
      fabricTile.data &&
      fabricTile.width >= 8 &&
      fabricTile.height >= 8 &&
      fabricTile.hasUniformFabric &&
      topUvLayout?.placketDetected &&
      Number.isFinite(topUvLayout.uTorsoCenter)
    ) {
      const px = imgData.data;
      const td = fabricTile.data;
      const tw = fabricTile.width;
      const th = fabricTile.height;
      const trunkSpanPx = Math.max(
        16,
        Math.round(((topUvLayout.uTorsoR ?? 0.72) - (topUvLayout.uTorsoL ?? 0.28)) * W)
      );
      const xCenter = Math.round(topUvLayout.uTorsoCenter * W);
      const halfPlacket = Math.max(5, Math.round(trunkSpanPx * 0.085));
      const feather = Math.max(3, Math.round(halfPlacket * 0.45));
      const x0 = Math.max(0, xCenter - halfPlacket - feather);
      const x1 = Math.min(W - 1, xCenter + halfPlacket + feather);
      for (let cy = Math.floor(H * 0.04); cy < Math.ceil(H * 0.96); cy++) {
        const rowOff = cy * W * 4;
        const ty = cy % th;
        for (let cx = x0; cx <= x1; cx++) {
          const o = rowOff + cx * 4;
          if (px[o + 3] < 96) continue;
          const dist = Math.abs(cx - xCenter);
          let blend = 1;
          if (dist > halfPlacket) {
            blend = Math.max(0, 1 - (dist - halfPlacket) / Math.max(1, feather));
          }
          const to = (ty * tw + (cx % tw)) * 4;
          px[o] = Math.round(px[o] * (1 - blend) + td[to] * blend);
          px[o + 1] = Math.round(px[o + 1] * (1 - blend) + td[to + 1] * blend);
          px[o + 2] = Math.round(px[o + 2] * (1 - blend) + td[to + 2] * blend);
        }
      }
    }

    // Second-pass solid/heather cloth cleanup:
    // On dark or solid garments (e.g. charcoal blazers, solid coats/shirts, raglan sweatshirts),
    // front lapels, buttons, piping, and pocket flaps can survive flank-thresholding.
    // Reconstruct ONLY the front-detail torso interior using the garment's true torso cloth color
    // + weave grain (NEVER sampling contrasting color-blocked sleeves into torso color, and NEVER
    // overwriting all-over patterned prints like floral dresses or plaid hoodies!).
    if (!profile.preserveSurface && !fabricTile?.isPatterned) {
      const px = imgData.data;
      const isColorBlocked = Boolean(topUvLayout?.isColorBlockedSleeves);
      const trunkX0 = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * W) : Math.floor(W * 0.22);
      const trunkX1 = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * W) : Math.ceil(W * 0.78);
      const trunkSpan = Math.max(16, trunkX1 - trunkX0);
      const wingRgb = Array.isArray(topUvLayout?.sleeveRgb) ? topUvLayout.sleeveRgb : null;
      const layoutTorsoRgb = Array.isArray(topUvLayout?.torsoRgb) ? topUvLayout.torsoRgb : null;
      const x0 = Math.max(0, trunkX0 + Math.floor(trunkSpan * 0.12));
      const x1 = Math.min(W, trunkX1 - Math.floor(trunkSpan * 0.12));
      const y0 = Math.floor(H * 0.28);
      const y1 = Math.ceil(H * 0.84);
      const rSamples = [];
      const gSamples = [];
      const bSamples = [];
      const step = Math.max(1, Math.floor(Math.min(W, H) / 64));
      for (let cy = y0; cy < y1; cy += step) {
        const rowOff = cy * W * 4;
        for (let cx = x0; cx < x1; cx += step) {
          const o = rowOff + cx * 4;
          if (px[o + 3] >= 200) {
            rSamples.push(px[o]);
            gSamples.push(px[o + 1]);
            bSamples.push(px[o + 2]);
          }
        }
      }
      if (rSamples.length >= 24) {
        const median = (arr) => {
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.floor(s.length / 2)];
        };
        const percentile = (arr, q) => {
          const s = arr.slice().sort((a, b) => a - b);
          return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
        };
        const medR = layoutTorsoRgb ? layoutTorsoRgb[0] : median(rSamples);
        const medG = layoutTorsoRgb ? layoutTorsoRgb[1] : median(gSamples);
        const medB = layoutTorsoRgb ? layoutTorsoRgb[2] : median(bSamples);
        let madSum = 0;
        for (let k = 0; k < rSamples.length; k++) {
          madSum += Math.abs(rSamples[k] - medR) + Math.abs(gSamples[k] - medG) + Math.abs(bSamples[k] - medB);
        }
        const mad = madSum / (rSamples.length * 3);
        const isContrastingSleeve = (r, g, b) => {
          if (!isColorBlocked || !wingRgb) return false;
          const dW = Math.hypot(r - wingRgb[0], g - wingRgb[1], b - wingRgb[2]);
          const dT = Math.hypot(r - medR, g - medG, b - medB);
          return dW < 46 && dW + 16 < dT;
        };
        if (mad < 18) {
          // Sample true base torso cloth color from clean outer torso flanks (and matching sleeves ONLY
          // when sleeves are NOT color-blocked!), avoiding dark V-neck/placket shadows and contrasting sleeves.
          const flankR = [];
          const flankG = [];
          const flankB = [];
          const collectRuns = (buf, rowOff) => {
            const runs = [];
            let inR = false;
            let sX = 0;
            for (let x = 0; x < W; x++) {
              if (buf[rowOff + x * 4 + 3] >= 96) {
                if (!inR) { inR = true; sX = x; }
              } else if (inR) {
                inR = false; runs.push([sX, x - 1]);
              }
            }
            if (inR) runs.push([sX, W - 1]);
            const merged = [];
            for (const r of runs) {
              const prev = merged[merged.length - 1];
              if (prev && r[0] - prev[1] <= Math.max(6, Math.floor(W * 0.12)) && prev[1] >= W * 0.30 && r[0] <= W * 0.70) {
                prev[1] = r[1];
              } else {
                merged.push(r);
              }
            }
            return merged;
          };

          for (let cy = Math.floor(H * 0.24); cy < Math.floor(H * 0.84); cy += Math.max(1, Math.floor(H / 48))) {
            const rowOff = cy * W * 4;
            const merged = collectRuns(origData, rowOff);
            for (const [rx0, rx1] of merged) {
              const sp = rx1 - rx0 + 1;
              if (sp < 12) continue;
              const isSleeve = merged.length > 1 && (rx1 < W * 0.38 || rx0 > W * 0.62);
              if (isSleeve && isColorBlocked) continue;
              const isWideMerged = !isSleeve && (rx0 < trunkX0 - W * 0.04 || rx1 > trunkX1 + W * 0.04);
              const effL = isWideMerged ? Math.max(rx0, trunkX0) : rx0;
              const effR = isWideMerged ? Math.min(rx1, trunkX1) : rx1;
              const effSp = effR - effL + 1;
              if (effSp < 12) continue;
              const sampleCols = isSleeve
                ? [Math.floor(effL + effSp * 0.3), Math.floor(effL + effSp * 0.5), Math.floor(effL + effSp * 0.7)]
                : [Math.floor(effL + effSp * 0.08), Math.floor(effL + effSp * 0.14), Math.floor(effL + effSp * 0.86), Math.floor(effL + effSp * 0.92)];
              for (const sx of sampleCols) {
                const o = rowOff + sx * 4;
                if (origData[o + 3] >= 200) {
                  const r = origData[o], g = origData[o + 1], b = origData[o + 2];
                  if (isContrastingSleeve(r, g, b)) continue;
                  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
                  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
                  const medLum = 0.299 * medR + 0.587 * medG + 0.114 * medB;
                  const isWhiteHalo = medLum < 150 && lum >= 205 && chroma <= 32;
                  const dMed = Math.abs(r - medR) + Math.abs(g - medG) + Math.abs(b - medB);
                  if (!isWhiteHalo && dMed <= (isColorBlocked ? 90 : 140)) {
                    flankR.push(r);
                    flankG.push(g);
                    flankB.push(b);
                  }
                }
              }
            }
          }

          // Use 65th-percentile clean torso flank tone (or fabricTile meanRgb on color-blocked garments)
          let refR = flankR.length >= 12 ? percentile(flankR, 0.65) : medR;
          let refG = flankG.length >= 12 ? percentile(flankG, 0.65) : medG;
          let refB = flankB.length >= 12 ? percentile(flankB, 0.65) : medB;
          if (isColorBlocked && Array.isArray(fabricTile?.meanRgb)) {
            const [tr, tg, tb] = fabricTile.meanRgb;
            if (Math.hypot(tr - medR, tg - medG, tb - medB) <= 45) {
              refR = tr; refG = tg; refB = tb;
            }
          }
          const refLum = 0.299 * refR + 0.587 * refG + 0.114 * refB;

          for (let cy = 0; cy < H; cy++) {
            const vRel = cy / Math.max(1, H - 1);
            const rowOff = cy * W * 4;
            const merged = collectRuns(origData, rowOff);
            for (const [rx0, rx1] of merged) {
              const sp = rx1 - rx0 + 1;
              if (sp < 12) continue;
              const isSleeve = merged.length > 1 && (rx1 < W * 0.38 || rx0 > W * 0.62);
              if (isSleeve) {
                // Sleeves never carry lapels/buttons/chest pockets — keep exact front sleeve color & stripes
                for (let cx = rx0; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  px[o] = origData[o];
                  px[o + 1] = origData[o + 1];
                  px[o + 2] = origData[o + 2];
                }
                continue;
              }

              // On color-blocked garments, preserve matching dark ribbed bottom hem (vRel >= 0.87)
              if (isColorBlocked && vRel >= 0.87) {
                let hemDark = 0, hemTot = 0;
                for (let cx = Math.max(rx0, trunkX0); cx <= Math.min(rx1, trunkX1); cx += 2) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 160) {
                    hemTot++;
                    if (isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) hemDark++;
                  }
                }
                if (hemTot >= 6 && hemDark / hemTot >= 0.65) continue;
              }

              // Reconstruct torso front-detail zone [tL .. tR], keeping outer sleeves, white stripes & raglan seams pristine.
              // On color-blocked tops, scan OUTWARD from the torso center until hitting >= 4 consecutive contrasting
              // sleeve pixels — immune to outer AA fringes, white sleeve stripes, and narrow raglan top rows,
              // while spanning the FULL clean torso width so bottom-right corner logos are 100% erased on the back!
              let tL = isColorBlocked
                ? Math.max(rx0, trunkX0)
                : Math.max(rx0 + Math.floor(sp * 0.06), Math.floor(W * 0.23));
              let tR = isColorBlocked
                ? Math.min(rx1, trunkX1)
                : Math.min(rx1 - Math.floor(sp * 0.06), Math.ceil(W * 0.77));
              if (isColorBlocked) {
                const xMidTorso = Math.round(
                  Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter * W : (trunkX0 + trunkX1) * 0.5
                );
                const centerClear = Math.max(5, Math.round(trunkSpan * 0.08));
                const limL = Math.max(rx0, trunkX0);
                const limR = Math.min(rx1, trunkX1);
                const startL = Math.max(limL, Math.min(limR, xMidTorso - centerClear));
                const startR = Math.max(limL, Math.min(limR, xMidTorso + centerClear));
                const MIN_SLEEVE_RUN = 4;
                tL = limL;
                let runL = 0;
                for (let cx = startL; cx >= limL; cx--) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] < 96 || isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) {
                    runL++;
                    if (runL >= MIN_SLEEVE_RUN) { tL = cx + MIN_SLEEVE_RUN; break; }
                  } else {
                    runL = 0;
                  }
                }
                tR = limR;
                let runR = 0;
                for (let cx = startR; cx <= limR; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] < 96 || isContrastingSleeve(origData[o], origData[o + 1], origData[o + 2])) {
                    runR++;
                    if (runR >= MIN_SLEEVE_RUN) { tR = cx - MIN_SLEEVE_RUN; break; }
                  } else {
                    runR = 0;
                  }
                }
                // Restore outer sleeve/raglan/white-stripe pixels outside [tL..tR] cleanly from origData
                for (let cx = rx0; cx < tL; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    px[o] = origData[o]; px[o + 1] = origData[o + 1]; px[o + 2] = origData[o + 2];
                  }
                }
                for (let cx = tR + 1; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    px[o] = origData[o]; px[o + 1] = origData[o + 1]; px[o + 2] = origData[o + 2];
                  }
                }
              }
              if (tR <= tL + 6) continue;

              const refChroma = Math.max(refR, refG, refB) - Math.min(refR, refG, refB);
              const sampleSideFlank = (a, b) => {
                let sR = 0, sG = 0, sB = 0, sN = 0;
                const samples = [];
                for (let sx = Math.max(rx0, a); sx <= Math.min(rx1, b); sx++) {
                  const o = rowOff + sx * 4;
                  if (origData[o + 3] >= 180) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    if (isContrastingSleeve(or, og, ob)) continue;
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= (isColorBlocked ? 72 : 68) && pxChroma <= refChroma + (isColorBlocked ? 28 : 22)) {
                      sR += or; sG += og; sB += ob; sN++;
                      samples.push([or, og, ob]);
                    }
                  }
                }
                if (sN < 2) return { col: [refR, refG, refB], rawMean: [refR, refG, refB], samples: [] };
                const mR = sR / sN, mG = sG / sN, mB = sB / sN;
                const mLum = 0.299 * mR + 0.587 * mG + 0.114 * mB;
                const refW = mLum < refLum - 6 ? 0.85 : 0.72;
                return {
                  col: [mR * (1 - refW) + refR * refW, mG * (1 - refW) + refG * refW, mB * (1 - refW) + refB * refW],
                  rawMean: [mR, mG, mB],
                  samples,
                };
              };

              const flankSpanW = Math.max(6, Math.floor((tR - tL) * 0.12));
              const fL = isColorBlocked
                ? sampleSideFlank(tL, tL + flankSpanW)
                : sampleSideFlank(tL - Math.max(6, Math.floor(sp * 0.10)), tL);
              const fR = isColorBlocked
                ? sampleSideFlank(tR - flankSpanW, tR)
                : sampleSideFlank(tR, tR + Math.max(6, Math.floor(sp * 0.10)));
              const grainPool = [...fL.samples, ...fR.samples];
              const feather = isColorBlocked ? 2 : Math.max(4, Math.floor((tR - tL) * 0.08));

              for (let cx = Math.max(rx0, tL - (isColorBlocked ? 0 : feather)); cx <= Math.min(rx1, tR + (isColorBlocked ? 0 : feather)); cx++) {
                const o = rowOff + cx * 4;
                if (px[o + 3] < 96) continue;
                const t = (cx - tL) / Math.max(1, tR - tL);
                const tc = Math.max(0, Math.min(1, t));
                const s = tc * tc * (3 - 2 * tc);
                const bR = fL.col[0] * (1 - s) + fR.col[0] * s;
                const bG = fL.col[1] * (1 - s) + fR.col[1] * s;
                const bB = fL.col[2] * (1 - s) + fR.col[2] * s;

                let weave = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                if (grainPool.length >= 4) {
                  const gIdx = (cx + cy * 5) % grainPool.length;
                  const gS = grainPool[gIdx];
                  const gRef = gIdx < fL.samples.length ? fL.rawMean : fR.rawMean;
                  weave = (gS[0] - gRef[0] + (gS[1] - gRef[1]) + (gS[2] - gRef[2])) / 3 * 0.55 + weave * 0.4;
                }
                weave = Math.max(-6.5, Math.min(6.5, weave));
                const synR = bR + weave;
                const synG = bG + weave;
                const synB = bB + weave;

                let blend = 1;
                if (!isColorBlocked) {
                  if (cx < tL) blend = 1 - (tL - cx) / (feather + 1);
                  else if (cx > tR) blend = 1 - (cx - tR) / (feather + 1);
                }

                // Keep outer shoulder/sleeve/arm pixels pristine outside front-detail core,
                // except high-chroma chest graphic tips falling inside the feather zone (force blend = 1).
                const baseO = origData[o + 3] >= 120 ? origData : px;
                const boCh = Math.max(baseO[o], baseO[o + 1], baseO[o + 2]) - Math.min(baseO[o], baseO[o + 1], baseO[o + 2]);
                const boDiff = Math.abs(baseO[o] - refR) + Math.abs(baseO[o + 1] - refG) + Math.abs(baseO[o + 2] - refB);
                if (blend < 1 && vRel >= 0.14 && vRel <= 0.60 && boCh > refChroma + 24 && boDiff > 64) {
                  blend = 1;
                }
                px[o] = Math.max(0, Math.min(255, Math.round(baseO[o] * (1 - blend) + synR * blend)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseO[o + 1] * (1 - blend) + synG * blend)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseO[o + 2] * (1 - blend) + synB * blend)));
              }

              // Restore clean outer arms/flanks from origData when outer pixels were dimmed by Pass 1,
              // while inpainting any high-chroma front chest graphic tips extending past tR (e.g. wide chest lettering).
              if (!isColorBlocked) {
                for (let cx = rx0; cx < Math.max(rx0, tL - feather); cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= 68 && pxChroma <= refChroma + 22) {
                      px[o] = or; px[o + 1] = og; px[o + 2] = ob;
                    } else if (vRel >= 0.14 && vRel <= 0.60 && (pxChroma > refChroma + 22 || dRef > 68)) {
                      const wv = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                      px[o] = Math.max(0, Math.min(255, Math.round(fL.col[0] + wv)));
                      px[o + 1] = Math.max(0, Math.min(255, Math.round(fL.col[1] + wv)));
                      px[o + 2] = Math.max(0, Math.min(255, Math.round(fL.col[2] + wv)));
                    }
                  }
                }
                for (let cx = Math.min(rx1, tR + feather) + 1; cx <= rx1; cx++) {
                  const o = rowOff + cx * 4;
                  if (origData[o + 3] >= 120) {
                    const or = origData[o], og = origData[o + 1], ob = origData[o + 2];
                    const dRef = Math.abs(or - refR) + Math.abs(og - refG) + Math.abs(ob - refB);
                    const pxChroma = Math.max(or, og, ob) - Math.min(or, og, ob);
                    if (dRef <= 68 && pxChroma <= refChroma + 22) {
                      px[o] = or; px[o + 1] = og; px[o + 2] = ob;
                    } else if (vRel >= 0.14 && vRel <= 0.60 && (pxChroma > refChroma + 22 || dRef > 68)) {
                      const wv = (((cx * 17 + cy * 31) % 7) - 3) * 0.75;
                      px[o] = Math.max(0, Math.min(255, Math.round(fR.col[0] + wv)));
                      px[o + 1] = Math.max(0, Math.min(255, Math.round(fR.col[1] + wv)));
                      px[o + 2] = Math.max(0, Math.min(255, Math.round(fR.col[2] + wv)));
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return out;
  } catch {
    ctx.fillStyle = dominantColor;
    ctx.fillRect(0, 0, W, H);
    return out;
  }
}

/**
 * Builds the texture for the BACK sheet of a garment, aligned to the front cut-out:
 *   1. Always uses the front garment canvas aligned 1:1 with uvBack === uvFront,
 *      excluding graphics, prints, pockets, zippers, and fine details while preserving
 *      the front garment's texture, colors, and pattern (stripes, plaid, herringbone).
 *   2. When a consistent back photo exists in the item group, lays the mirrored back
 *      photo on top of the silhouette.
 */
/**
 * Heals narrow enclosed cutout transparency bites on light garment details (e.g. white
 * sleeve stripes or piping that rembg eroded near outer borders) and trims only 1-2px
 * semi-transparent studio background halo (< 215 alpha) on dark garments.
 */
export function healCutoutDetailNotches(rgba, w, h) {
  if (!rgba || w < 8 || h < 8) return rgba;
  const maxGap = Math.max(12, Math.round(h * 0.045));
  const lumArr = new Float32Array(w * h);
  let sumOpaqueLum = 0;
  let cntOpaque = 0;
  for (let p = 0; p < w * h; p++) {
    const o = p * 4;
    const lum = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    lumArr[p] = lum;
    if (rgba[o + 3] >= 200) {
      sumOpaqueLum += lum;
      cntOpaque++;
    }
  }
  const coreLum = cntOpaque > 0 ? sumOpaqueLum / cntOpaque : 128;

  // Heal narrow vertical detail notches bounded immediately above & below by opaque garment
  const healedAlpha = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) healedAlpha[p] = rgba[p * 4 + 3];
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (rgba[(y * w + x) * 4 + 3] < 190) {
        const y0 = y;
        while (y < h && rgba[(y * w + x) * 4 + 3] < 190) y++;
        const y1 = y - 1;
        const gapLen = y1 - y0 + 1;
        if (
          y0 > 0 &&
          y1 < h - 1 &&
          gapLen <= maxGap &&
          rgba[((y0 - 1) * w + x) * 4 + 3] >= 150 &&
          rgba[((y1 + 1) * w + x) * 4 + 3] >= 150
        ) {
          for (let yy = y0; yy <= y1; yy++) {
            const p = yy * w + x;
            const alp = rgba[p * 4 + 3];
            if (lumArr[p] >= 190 && alp >= 2) {
              healedAlpha[p] = 245;
            }
          }
        }
      } else {
        y++;
      }
    }
  }
  for (let p = 0; p < w * h; p++) {
    rgba[p * 4 + 3] = healedAlpha[p];
  }

  // Also recover narrow enclosed transparent (alpha === 0) top-sleeve stripe slots punched out by
  // background removal when the adjacent sleeve or mirrored opposite sleeve preserves bright stripes.
  const topMargin = Math.max(20, Math.round(h * 0.055));
  const yMirrorWin = Math.max(8, Math.round(h * 0.05));
  const wingLimitL = Math.floor(w * 0.34);
  const wingLimitR = Math.ceil(w * 0.66);
  const findColTop = (x) => {
    for (let y = 0; y < h; y++) {
      if (healedAlpha[y * w + x] >= 150) return y;
    }
    return -1;
  };
  for (let x = 0; x < w; x++) {
    if (x >= wingLimitL && x <= wingLimitR) continue;
    const yt = findColTop(x);
    if (yt < 0) continue;
    let y = yt + 2;
    const scanMax = Math.min(h - 1, yt + topMargin + maxGap);
    while (y < scanMax) {
      if (healedAlpha[y * w + x] < 140) {
        const y0 = y;
        while (y < scanMax && healedAlpha[y * w + x] < 140) y++;
        const y1 = y - 1;
        const gapLen = y1 - y0 + 1;
        let botOpaque = 0;
        for (let k = 1; k <= 14 && y1 + k < h; k++) {
          if (healedAlpha[(y1 + k) * w + x] >= 150) botOpaque++;
        }
        if (y0 - yt >= 2 && y0 - yt <= topMargin && gapLen >= 2 && gapLen <= maxGap && botOpaque >= 10) {
          let sumR = 0, sumG = 0, sumB = 0, cntB = 0;
          const searchCol = (cx) => {
            if (cx < 0 || cx >= w) return;
            const cYt = findColTop(cx);
            if (cYt < 0) return;
            const sy0 = Math.max(cYt + 1, y0 - yMirrorWin);
            const sy1 = Math.min(h - 1, y1 + yMirrorWin);
            for (let sy = sy0; sy <= sy1; sy++) {
              const sp = sy * w + cx;
              if (healedAlpha[sp] >= 180 && lumArr[sp] >= 180 && lumArr[sp] - coreLum >= 60) {
                sumR += rgba[sp * 4];
                sumG += rgba[sp * 4 + 1];
                sumB += rgba[sp * 4 + 2];
                cntB++;
              }
            }
          };
          for (let dx = -16; dx <= 16; dx++) searchCol(x + dx);
          if (cntB === 0) {
            const mx = w - 1 - x;
            for (let dx = -16; dx <= 16; dx++) searchCol(mx + dx);
          }
          if (cntB > 0) {
            const sr = Math.round(sumR / cntB);
            const sg = Math.round(sumG / cntB);
            const sb = Math.round(sumB / cntB);
            for (let yy = y0; yy <= y1; yy++) {
              const p = yy * w + x;
              rgba[p * 4] = sr;
              rgba[p * 4 + 1] = sg;
              rgba[p * 4 + 2] = sb;
              rgba[p * 4 + 3] = 245;
              healedAlpha[p] = 245;
            }
          }
        }
      } else {
        y++;
      }
    }
  }

  // Peel up to 2 passes of bright studio background halo bordering dark garments:
  // both semi-transparent fringe (< 215 alpha) and 1-2px opaque bright neutral studio rims
  // where pixels 4px inward are dark garment cloth (keeps 4px+ white stripes & trims intact).
  if (coreLum < 170) {
    for (let pass = 0; pass < 2; pass++) {
      const toZero = [];
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const p = row + x;
          const a = rgba[p * 4 + 3];
          if (a < 20) continue;
          const bgL = x === 0 || rgba[(p - 1) * 4 + 3] < 32;
          const bgR = x === w - 1 || rgba[(p + 1) * 4 + 3] < 32;
          const bgU = y === 0 || rgba[(p - w) * 4 + 3] < 32;
          const bgD = y === h - 1 || rgba[(p + w) * 4 + 3] < 32;
          if (!bgL && !bgR && !bgU && !bgD) continue;

          if (a < 215 && lumArr[p] > coreLum + 55) {
            toZero.push(p * 4 + 3);
            continue;
          }
          if (coreLum < 120) {
            const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2];
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            if (lumArr[p] >= 145 && lumArr[p] - coreLum >= 80 && chroma <= 28) {
              const inDx = bgL && !bgR ? 4 : (bgR && !bgL ? -4 : 0);
              const inDy = bgU && !bgD ? 4 : (bgD && !bgU ? -4 : 0);
              const ix = Math.max(0, Math.min(w - 1, x + inDx));
              const iy = Math.max(0, Math.min(h - 1, y + inDy));
              const ip = iy * w + ix;
              if (rgba[ip * 4 + 3] >= 180 && lumArr[ip] <= coreLum + 45) {
                toZero.push(p * 4 + 3);
              }
            }
          }
        }
      }
      if (toZero.length === 0) break;
      for (let k = 0; k < toZero.length; k++) rgba[toZero[k]] = 0;
    }
  }
  return rgba;
}

/**
 * Strips 1-3px opaque bright neutral studio cutout halos along outer borders/slits
 * AND 1-3px white cutout hairline creases on dark non-patterned garments (sleeves & hems)
 * while preserving genuine >= 4px white cuffs, trims, or stripes.
 */
export function stripOpaqueBrightStudioHalos(rgba, w, h) {
  if (!rgba || w < 12 || h < 12) return rgba;
  const lumSamples = [];
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 3600)));
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const o = (y * w + x) * 4;
      if (rgba[o + 3] >= 200) {
        lumSamples.push(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
      }
    }
  }
  lumSamples.sort((a, b) => a - b);
  const coreLum = lumSamples.length > 0 ? lumSamples[Math.floor(lumSamples.length * 0.5)] : 128;
  if (coreLum >= 165) return rgba;

  const lumAt = (p) => {
    const o = p * 4;
    return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  };

  // 1. Peel up to 4px of bright neutral studio rim adjacent to transparent borders/slits
  for (let pass = 0; pass < 4; pass++) {
    const toZero = [];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        if (rgba[p * 4 + 3] < 32) continue;
        const bgL = x === 0 || rgba[(p - 1) * 4 + 3] < 64;
        const bgR = x === w - 1 || rgba[(p + 1) * 4 + 3] < 64;
        const bgU = y === 0 || rgba[(p - w) * 4 + 3] < 64;
        const bgD = y === h - 1 || rgba[(p + w) * 4 + 3] < 64;
        if (!bgL && !bgR && !bgU && !bgD) continue;

        const r = rgba[p * 4], g = rgba[p * 4 + 1], b = rgba[p * 4 + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum >= 115 && lum - coreLum >= 58 && chroma <= 42) {
          // Protect genuine white sleeve stripes/cuffs/trims touching the silhouette edge:
          // skip if >= 5 neighboring opaque pixels in a 5x5 window are also bright, EXCEPT
          // when this is a vertical neutral studio halo rim (chroma <= 24, lum >= 182) running
          // continuously >= 6px down an open left/right border (bgL !== bgR) with dark garment cloth inward!
          let brightNbrs = 0;
          for (let ny = Math.max(0, y - 2); ny <= Math.min(h - 1, y + 2); ny++) {
            for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) {
              const np = ny * w + nx;
              if (rgba[np * 4 + 3] >= 180 && lumAt(np) >= 165) brightNbrs++;
            }
          }
          let isVerticalNeutralRim = false;
          if (brightNbrs >= 5 && bgL !== bgR && !bgU && !bgD && lum >= 182 && chroma <= 24) {
            let vRun = 0;
            for (let dy = -3; dy <= 3; dy++) {
              const sy = y + dy;
              if (sy < 0 || sy >= h) continue;
              const sp = sy * w + x;
              const sA = rgba[sp * 4 + 3];
              const sR = rgba[sp * 4], sG = rgba[sp * 4 + 1], sB = rgba[sp * 4 + 2];
              const sLum = 0.299 * sR + 0.587 * sG + 0.114 * sB;
              const sCh = Math.max(sR, sG, sB) - Math.min(sR, sG, sB);
              if (sA >= 64 && sLum >= 178 && sCh <= 26) vRun++;
            }
            if (vRun >= 6) isVerticalNeutralRim = true;
          }
          if (brightNbrs >= 5 && !isVerticalNeutralRim) continue;
          const inDx = bgL && !bgR ? 4 : (bgR && !bgL ? -4 : 0);
          const inDy = bgU && !bgD ? 4 : (bgD && !bgU ? -4 : 0);
          const ix = Math.max(0, Math.min(w - 1, x + inDx));
          const iy = Math.max(0, Math.min(h - 1, y + inDy));
          const ip = iy * w + ix;
          if (rgba[ip * 4 + 3] >= 160 && lumAt(ip) <= coreLum + 45) {
            toZero.push(p * 4 + 3);
          }
        }
      }
    }
    if (toZero.length === 0) break;
    for (let k = 0; k < toZero.length; k++) rgba[toZero[k]] = 0;
  }

  // 1b. Clear large neutral pale-grey/white un-matted rembg underarm shadow blobs (`>= 7px` thick
  // in both axes touching a transparent gap in y >= 20%) when garment itself is dark or chromatic.
  if (coreLum <= 145) {
    const isNeutralStudio = (p) => {
      const o = p * 4;
      if (rgba[o + 3] < 120) return false;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const ch = Math.max(r, g, b) - Math.min(r, g, b);
      return lum >= 176 && lum - coreLum >= 58 && ch <= 24;
    };
    const seen = new Uint8Array(w * h);
    const yBlobMin = Math.floor(h * 0.20);
    const yBlobMax = Math.ceil(h * 0.92);
    for (let y = yBlobMin; y < yBlobMax; y++) {
      for (let x = 1; x < w - 1; x++) {
        const startP = y * w + x;
        if (seen[startP] || !isNeutralStudio(startP)) continue;
        const touchesBg =
          rgba[(startP - 1) * 4 + 3] < 64 ||
          rgba[(startP + 1) * 4 + 3] < 64 ||
          rgba[(startP - w) * 4 + 3] < 64 ||
          rgba[(startP + w) * 4 + 3] < 64;
        const inLowerSideSlitZone =
          y >= Math.floor(h * 0.44) &&
          y <= Math.floor(h * 0.78) &&
          ((x >= Math.floor(w * 0.16) && x <= Math.floor(w * 0.28)) ||
            (x >= Math.ceil(w * 0.72) && x <= Math.floor(w * 0.84)));
        const sO = startP * 4;
        const sLum = 0.299 * rgba[sO] + 0.587 * rgba[sO + 1] + 0.114 * rgba[sO + 2];
        const sCh = Math.max(rgba[sO], rgba[sO + 1], rgba[sO + 2]) - Math.min(rgba[sO], rgba[sO + 1], rgba[sO + 2]);
        const isEnclosedUnderarmWhite =
          !touchesBg &&
          inLowerSideSlitZone &&
          sLum >= 222 &&
          sCh <= 14;
        if (!touchesBg && !isEnclosedUnderarmWhite) continue;
        const comp = [];
        const q = [startP];
        seen[startP] = 1;
        let touchesBgComp = touchesBg;
        let bMinX = x, bMaxX = x, bMinY = y, bMaxY = y;
        let interiorDeepCnt = 0;
        for (let qi = 0; qi < q.length; qi++) {
          const cp = q[qi];
          comp.push(cp);
          const cx = cp % w;
          const cy = (cp - cx) / w;
          if (cx < bMinX) bMinX = cx;
          if (cx > bMaxX) bMaxX = cx;
          if (cy < bMinY) bMinY = cy;
          if (cy > bMaxY) bMaxY = cy;
          if (!touchesBgComp && cx > 0 && cx < w - 1 && cy > 0 && cy < h - 1) {
            if (rgba[(cp - 1) * 4 + 3] < 64 || rgba[(cp + 1) * 4 + 3] < 64 ||
              rgba[(cp - w) * 4 + 3] < 64 || rgba[(cp + w) * 4 + 3] < 64) {
              touchesBgComp = true;
            }
          }
          // Count pixels buffered >= 3px away from non-neutral garment cloth on left/right/up/down
          if (cx >= 3 && cx < w - 3 && cy >= 3 && cy < h - 3 &&
            isNeutralStudio(cp - 3) && isNeutralStudio(cp + 3) &&
            isNeutralStudio(cp - w * 3) && isNeutralStudio(cp + w * 3)) {
            interiorDeepCnt++;
          }
          const nbrs = [
            cx > 0 ? cp - 1 : -1,
            cx + 1 < w ? cp + 1 : -1,
            cy > 0 ? cp - w : -1,
            cy + 1 < h ? cp + w : -1,
          ];
          for (let ni = 0; ni < 4; ni++) {
            const np = nbrs[ni];
            if (np < 0 || seen[np] || !isNeutralStudio(np)) continue;
            const ny = (np / w) | 0;
            if (ny < yBlobMin || ny >= yBlobMax) continue;
            seen[np] = 1;
            q.push(np);
          }
        }
        const bw = bMaxX - bMinX + 1;
        const bh = bMaxY - bMinY + 1;
        // Ribbons/stripes/cuffs are narrow in at least one dimension (interiorDeepCnt ≈ 0);
        // un-matted underarm shadow triangles have genuine >= 7x12 extent and deep interior studio pixels.
        const minW = touchesBgComp ? 7 : 10;
        const minH = touchesBgComp ? 12 : 22;
        const minLen = touchesBgComp ? 90 : 160;
        const minDeep = touchesBgComp ? 8 : 16;
        if (bw >= minW && bh >= minH && comp.length >= minLen && interiorDeepCnt >= minDeep) {
          for (let ci = 0; ci < comp.length; ci++) {
            rgba[comp[ci] * 4 + 3] = 0;
          }
        }
      }
    }
  }

  // 2. Heal narrow 1-2px enclosed bright white hairlines sandwiched inside dark lower cuff/slit regions
  // while strictly preserving genuine 2-4px twin/triple diagonal or upper-arm white garment stripes!
  const darkCap = coreLum + 40;
  const isBrightNeutral = (p) => {
    const o = p * 4;
    if (rgba[o + 3] < 120) return false;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    return lum >= 130 && lum - coreLum >= 65 && chroma <= 28;
  };
  const isDarkOpaque = (p) => rgba[p * 4 + 3] >= 180 && lumAt(p) <= darkCap;

  // Horizontal bright hairlines <= 2px tall only in lower cuff/hem crease zone (y >= 72% height)
  // and NEVER if another bright stripe runs parallel within 3..18px vertically (paired sleeve stripes!).
  for (let x = 0; x < w; x++) {
    for (let y = Math.max(3, Math.floor(h * 0.72)); y < h - 3; y++) {
      if (!isBrightNeutral(y * w + x)) continue;
      let y1 = y;
      while (y1 + 1 < h - 3 && y1 - y < 4 && isBrightNeutral((y1 + 1) * w + x)) y1++;
      const thick = y1 - y + 1;
      if (thick <= 2 && isDarkOpaque((y - 2) * w + x) && isDarkOpaque((y1 + 2) * w + x)) {
        let hasParallelStripe = false;
        for (let dy = 3; dy <= 18; dy++) {
          if ((y - dy >= 0 && isBrightNeutral((y - dy) * w + x)) || (y1 + dy < h && isBrightNeutral((y1 + dy) * w + x))) {
            hasParallelStripe = true;
            break;
          }
        }
        if (!hasParallelStripe) {
          const tO = ((y - 2) * w + x) * 4;
          const bO = ((y1 + 2) * w + x) * 4;
          const mr = Math.round((rgba[tO] + rgba[bO]) * 0.5);
          const mg = Math.round((rgba[tO + 1] + rgba[bO + 1]) * 0.5);
          const mb = Math.round((rgba[tO + 2] + rgba[bO + 2]) * 0.5);
          for (let yy = y; yy <= y1; yy++) {
            const o = (yy * w + x) * 4;
            rgba[o] = mr; rgba[o + 1] = mg; rgba[o + 2] = mb;
          }
        }
      }
      y = y1;
    }
  }

  // Vertical bright hairlines <= 2px wide along sleeve-to-torso slit boundaries (strictly below upper-arm stripe zone y >= 36%)
  for (let y = Math.floor(h * 0.36); y < h; y++) {
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      const inSlitZone = (x >= w * 0.16 && x <= w * 0.40) || (x >= w * 0.60 && x <= w * 0.84);
      if (!inSlitZone || !isBrightNeutral(row + x)) continue;
      let x1 = x;
      while (x1 + 1 < w - 3 && x1 - x < 4 && isBrightNeutral(row + x1 + 1)) x1++;
      const thick = x1 - x + 1;
      if (thick <= 2 && isDarkOpaque(row + x - 2) && isDarkOpaque(row + x1 + 2)) {
        let hasParallelStripe = false;
        for (let dx = 3; dx <= 18; dx++) {
          if ((x - dx >= 0 && isBrightNeutral(row + x - dx)) || (x1 + dx < w && isBrightNeutral(row + x1 + dx))) {
            hasParallelStripe = true;
            break;
          }
        }
        if (!hasParallelStripe) {
          const lO = (row + x - 2) * 4;
          const rO = (row + x1 + 2) * 4;
          const mr = Math.round((rgba[lO] + rgba[rO]) * 0.5);
          const mg = Math.round((rgba[lO + 1] + rgba[rO + 1]) * 0.5);
          const mb = Math.round((rgba[lO + 2] + rgba[rO + 2]) * 0.5);
          for (let xx = x; xx <= x1; xx++) {
            const o = (row + xx) * 4;
            rgba[o] = mr; rgba[o + 1] = mg; rgba[o + 2] = mb;
          }
        }
      }
      x = x1;
    }
  }

  return rgba;
}

/**
 * Detects the normalized horizontal centerline (`uCenter`) of a front button placket
 * (single-breasted or double-breasted) inside the isolated garment trunk `[uTrunkL, uTrunkR]`.
 * Immune to diamond brocade, plaid, stripes, dark pockets, and all-over polka dots.
 */
export function detectFrontPlacketCenter(rgba, w, h, uTrunkL = 0.25, uTrunkR = 0.75) {
  if (!rgba || w < 24 || h < 24) return null;
  const xL = Math.max(0, Math.round(uTrunkL * w));
  const xR = Math.min(w - 1, Math.round(uTrunkR * w));
  const trunkW = xR - xL;
  if (trunkW < 18) return null;

  const innerL = xL + Math.floor(trunkW * 0.20);
  const innerR = xR - Math.floor(trunkW * 0.20);
  let yTop = -1;
  let yBot = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let opaque = 0;
    for (let x = innerL; x <= innerR; x += 2) {
      if (rgba[(row + x) * 4 + 3] >= 160) opaque++;
    }
    if (opaque >= Math.max(3, Math.floor((innerR - innerL) * 0.25))) {
      if (yTop < 0) yTop = y;
      yBot = y;
    }
  }
  if (yTop < 0 || yBot - yTop < 24) return null;
  const trunkH = yBot - yTop;

  // Compute robust trunk core color median & 85th-percentile fabric spread
  const rs = [];
  const gs = [];
  const bs = [];
  const sampleStepY = Math.max(1, Math.floor(trunkH / 40));
  const sampleStepX = Math.max(1, Math.floor(trunkW / 32));
  const coreY0 = yTop + Math.floor(trunkH * 0.10);
  const coreY1 = yBot - Math.floor(trunkH * 0.10);
  const coreX0 = xL + Math.floor(trunkW * 0.10);
  const coreX1 = xR - Math.floor(trunkW * 0.10);
  for (let y = coreY0; y <= coreY1; y += sampleStepY) {
    const row = y * w;
    for (let x = coreX0; x <= coreX1; x += sampleStepX) {
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 180) {
        rs.push(rgba[o]);
        gs.push(rgba[o + 1]);
        bs.push(rgba[o + 2]);
      }
    }
  }
  if (rs.length < 24) return null;
  const pickQ = (arr, q) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
  };
  const medR = pickQ(rs, 0.50);
  const medG = pickQ(gs, 0.50);
  const medB = pickQ(bs, 0.50);

  const searchY0 = yTop + Math.floor(trunkH * 0.05);
  const searchY1 = yBot - Math.floor(trunkH * 0.06);
  const searchX0 = xL + Math.floor(trunkW * 0.16);
  const searchX1 = xR - Math.floor(trunkW * 0.16);
  const minRunW = Math.max(2, Math.floor(trunkW * 0.012));
  const maxRunW = Math.max(8, Math.ceil(trunkW * 0.15));
  const flankL0 = xL + Math.floor(trunkW * 0.06);
  const flankL1 = xL + Math.floor(trunkW * 0.22);
  const flankR0 = xR - Math.floor(trunkW * 0.22);
  const flankR1 = xR - Math.floor(trunkW * 0.06);

  // Build representative multi-tone cloth palette from clean outer trunk flanks so high-contrast
  // two-tone patterns (diamond brocade, houndstooth, plaid) never inflate button thresholds.
  const flankPalette = [];
  const pStepY = Math.max(2, Math.floor(trunkH / 24));
  const pStepX = Math.max(1, Math.floor(Math.max(1, flankL1 - flankL0) / 4));
  for (let py = searchY0; py <= searchY1; py += pStepY) {
    const pRow = py * w;
    for (let fx = flankL0; fx <= flankL1; fx += pStepX) {
      const o = (pRow + fx) * 4;
      if (rgba[o + 3] >= 180) flankPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    for (let fx = flankR0; fx <= flankR1; fx += pStepX) {
      const o = (pRow + fx) * 4;
      if (rgba[o + 3] >= 180) flankPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
  }
  // Subsample to <= 64 representative cloth colors & compute nearest-neighbor palette radius
  const compactPalette = [];
  const cpStep = Math.max(1, Math.floor(flankPalette.length / 64));
  for (let k = 0; k < flankPalette.length; k += cpStep) compactPalette.push(flankPalette[k]);
  let p95Nn = 14;
  if (compactPalette.length >= 6) {
    const nnD = [];
    for (let a = 0; a < compactPalette.length; a++) {
      let best = Infinity;
      for (let b = 0; b < compactPalette.length; b++) {
        if (a === b) continue;
        const d = Math.hypot(
          compactPalette[a][0] - compactPalette[b][0],
          compactPalette[a][1] - compactPalette[b][1],
          compactPalette[a][2] - compactPalette[b][2]
        );
        if (d < best) best = d;
      }
      if (Number.isFinite(best)) nnD.push(best);
    }
    if (nnD.length) p95Nn = pickQ(nnD, 0.95);
  }
  const threshMed = 52;
  const threshFlank = Math.max(46, Math.min(84, p95Nn * 2.0 + 34));

  // Collect compact horizontal outlier runs per row & merge into 2D button blobs
  const blobs = [];
  const xLinkTol = Math.max(3, Math.round(trunkW * 0.045));
  for (let y = searchY0; y <= searchY1; y++) {
    const row = y * w;
    // Combine per-row flank samples (rejects horizontal stripes) with trunk cloth palette
    const rowFlank = compactPalette.slice();
    const fStep = Math.max(1, Math.floor((flankL1 - flankL0) / 6));
    for (let fx = flankL0; fx <= flankL1; fx += fStep) {
      const o = (row + fx) * 4;
      if (rgba[o + 3] >= 180) rowFlank.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    for (let fx = flankR0; fx <= flankR1; fx += fStep) {
      const o = (row + fx) * 4;
      if (rgba[o + 3] >= 180) rowFlank.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    if (rowFlank.length < 4) continue;

    const isOutlierPx = (x) => {
      const o = (row + x) * 4;
      if (rgba[o + 3] < 160) return false;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      const dMed = Math.hypot(r - medR, g - medG, b - medB);
      if (dMed <= threshMed) return false;
      let minFlank = Infinity;
      for (let k = 0; k < rowFlank.length; k++) {
        const d = Math.hypot(r - rowFlank[k][0], g - rowFlank[k][1], b - rowFlank[k][2]);
        if (d < minFlank) minFlank = d;
      }
      return minFlank > threshFlank;
    };

    let x = searchX0;
    while (x <= searchX1) {
      if (!isOutlierPx(x)) {
        x++;
        continue;
      }
      const r0 = x;
      while (x <= searchX1 && isOutlierPx(x)) x++;
      const r1 = x - 1;
      const runW = r1 - r0 + 1;
      if (runW < minRunW || runW > maxRunW) continue;

      // Require normal opaque trunk fabric immediately left & right (exclude neckline/cutout edges)
      const checkL = Math.max(xL + 1, r0 - 3);
      const checkR = Math.min(xR - 1, r1 + 3);
      if (
        rgba[(row + checkL) * 4 + 3] < 160 ||
        rgba[(row + checkR) * 4 + 3] < 160 ||
        isOutlierPx(checkL) ||
        isOutlierPx(checkR)
      ) {
        continue;
      }

      let sR = 0, sG = 0, sB = 0;
      for (let rx = r0; rx <= r1; rx++) {
        const o = (row + rx) * 4;
        sR += rgba[o]; sG += rgba[o + 1]; sB += rgba[o + 2];
      }
      const cx = (r0 + r1) * 0.5;
      let attached = null;
      for (let bi = blobs.length - 1; bi >= 0; bi--) {
        const bl = blobs[bi];
        if (y - bl.maxY > 2) break;
        if (Math.abs(bl.cx - cx) <= xLinkTol) {
          attached = bl;
          break;
        }
      }
      if (attached) {
        attached.minX = Math.min(attached.minX, r0);
        attached.maxX = Math.max(attached.maxX, r1);
        attached.maxY = y;
        attached.sumX += cx * runW;
        attached.sumY += y * runW;
        attached.sumR += sR;
        attached.sumG += sG;
        attached.sumB += sB;
        attached.n += runW;
        attached.cx = attached.sumX / attached.n;
        attached.cy = attached.sumY / attached.n;
      } else {
        blobs.push({
          minX: r0,
          maxX: r1,
          minY: y,
          maxY: y,
          sumX: cx * runW,
          sumY: y * runW,
          sumR: sR,
          sumG: sG,
          sumB: sB,
          n: runW,
          cx,
          cy: y,
        });
      }
    }
  }

  // Filter for button-shaped compact blobs
  const minBtnH = Math.max(2, Math.floor(trunkH * 0.008));
  const maxBtnH = Math.max(10, Math.ceil(trunkH * 0.090));
  const buttons = blobs
    .map((b) => {
      const bw = b.maxX - b.minX + 1;
      const bh = b.maxY - b.minY + 1;
      return {
        cx: b.cx,
        cy: b.cy,
        bw,
        bh,
        r: b.sumR / b.n,
        g: b.sumG / b.n,
        b: b.sumB / b.n,
      };
    })
    .filter((b) => {
      if (b.bh < minBtnH || b.bh > maxBtnH) return false;
      const ar = b.bw / Math.max(1, b.bh);
      return ar >= 0.35 && ar <= 2.85;
    });

  if (buttons.length < 2) return null;

  const colTol = Math.max(4, trunkW * 0.048);
  const minVertGap = Math.max(4, trunkH * 0.025);
  const midTrunkX = (xL + xR) * 0.5;
  const candidateCols = [];

  for (let i = 0; i < buttons.length; i++) {
    const seed = buttons[i];
    const members = buttons
      .filter(
        (b) =>
          Math.abs(b.cx - seed.cx) <= colTol &&
          Math.hypot(b.r - seed.r, b.g - seed.g, b.b - seed.b) <= 78
      )
      .sort((a, b) => a.cy - b.cy);

    // Count vertically distinct buttons along this column
    const distinct = [];
    for (const m of members) {
      if (!distinct.length || m.cy - distinct[distinct.length - 1].cy >= minVertGap) {
        distinct.push(m);
      }
    }
    const minCount = trunkH / Math.max(1, trunkW) < 1.35 ? 2 : 3;
    if (distinct.length < minCount) continue;
    const vSpan = distinct[distinct.length - 1].cy - distinct[0].cy;
    if (vSpan < trunkH * 0.16) continue;
    const xsSorted = distinct.map((m) => m.cx).sort((a, b) => a - b);
    const medX = xsSorted[Math.floor(xsSorted.length / 2)];
    candidateCols.push({
      medX,
      count: distinct.length,
      vSpan,
      distMid: Math.abs(medX - midTrunkX),
      members: distinct,
    });
  }

  if (!candidateCols.length) return null;
  candidateCols.sort((a, b) => b.count - a.count || b.vSpan - a.vSpan || a.distMid - b.distMid);

  // Merge overlapping columns into disjoint vertical button lines
  const distinctCols = [];
  for (const col of candidateCols) {
    if (distinctCols.every((c) => Math.abs(c.medX - col.medX) > colTol * 2.0)) {
      distinctCols.push(col);
    }
  }

  // Polka-dot / all-over stud guard: 3+ distinct vertical columns means repeating motif, not a placket
  if (distinctCols.length >= 3) return null;

  // Double-breasted guard: two symmetric parallel button columns -> center is their midpoint
  if (distinctCols.length === 2) {
    const [c0, c1] = distinctCols;
    const sep = Math.abs(c0.medX - c1.medX);
    if (
      c0.count >= 2 &&
      c1.count >= 2 &&
      Math.abs(c0.count - c1.count) <= 1 &&
      sep >= trunkW * 0.12 &&
      sep <= trunkW * 0.52
    ) {
      const midDb = (c0.medX + c1.medX) * 0.5;
      if (midDb >= xL + trunkW * 0.22 && midDb <= xR - trunkW * 0.22) {
        return { uCenter: midDb / w, count: c0.count + c1.count, doubleBreasted: true };
      }
    }
  }

  const best = distinctCols[0];
  if (
    best.medX < xL + trunkW * 0.22 ||
    best.medX > xR - trunkW * 0.22 ||
    best.distMid > trunkW * 0.14
  ) {
    return null;
  }
  return { uCenter: best.medX / w, count: best.count, doubleBreasted: false };
}

/**
 * Extracts a clean, seamless, illumination-leveled repeating fabric swatch directly from
 * the garment's interior trunk cloth (strictly excluding buttons, chest pockets, cuffs,
 * sleeves, and outer cutout borders) for isotropic 3D sleeve and side-flank tiling.
 * Pure pixel-buffer function (no DOM) so it can be unit-tested directly in Node/Jest.
 */
export function extractSeamlessFabricTile(rgba, w, h, { topUvLayout = null, dominantColor = '#CBD5E1' } = {}) {
  if (!rgba || w < 24 || h < 24) return null;

  const uL = Number.isFinite(topUvLayout?.uTorsoL) ? topUvLayout.uTorsoL : 0.24;
  const uR = Number.isFinite(topUvLayout?.uTorsoR) ? topUvLayout.uTorsoR : 0.76;
  const uCenter = Number.isFinite(topUvLayout?.uTorsoCenter) ? topUvLayout.uTorsoCenter : (uL + uR) * 0.5;
  const xL = Math.max(0, Math.round(uL * w));
  const xR = Math.min(w - 1, Math.round(uR * w));
  const trunkW = Math.max(16, xR - xL);
  const xCenter = Math.round(uCenter * w);

  // Measure global core trunk median color & upper-vs-lower uniformity
  const coreR = [];
  const coreG = [];
  const coreB = [];
  const upperR = [], upperG = [], upperB = [];
  const lowerR = [], lowerG = [], lowerB = [];
  const yScan0 = Math.floor(h * 0.18);
  const yScan1 = Math.ceil(h * 0.86);
  const sStepY = Math.max(1, Math.floor((yScan1 - yScan0) / 36));
  const sStepX = Math.max(1, Math.floor(trunkW / 32));
  const placketPad = Math.max(4, Math.round(trunkW * 0.11));
  const edgePad = Math.max(4, Math.round(trunkW * 0.08));

  for (let y = yScan0; y < yScan1; y += sStepY) {
    const row = y * w;
    for (let x = xL + edgePad; x <= xR - edgePad; x += sStepX) {
      if (Math.abs(x - xCenter) < placketPad && trunkW >= 48) continue;
      const o = (row + x) * 4;
      if (rgba[o + 3] < 200) continue;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      coreR.push(r); coreG.push(g); coreB.push(b);
      if (y < h * 0.48) {
        upperR.push(r); upperG.push(g); upperB.push(b);
      } else if (y > h * 0.54) {
        lowerR.push(r); lowerG.push(g); lowerB.push(b);
      }
    }
  }
  if (coreR.length < 16) return null;

  const pickQ = (arr, q) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)))];
  };
  const coreLums = coreR.map((r, i) => 0.299 * r + 0.587 * coreG[i] + 0.114 * coreB[i]);
  const p05Lum = pickQ(coreLums, 0.05);
  const p10Lum = pickQ(coreLums, 0.10);
  const p90Lum = pickQ(coreLums, 0.90);
  const p95Lum = pickQ(coreLums, 0.95);

  // Use trimmed global MEAN (10th..90th luminance) rather than raw median so two-tone
  // patterned weaves (e.g. dark navy base + light-blue diamonds) never reward a dark pocket
  // window for pulling the patch mean down toward the dark background median!
  let trimR = 0, trimG = 0, trimB = 0, trimLumSum = 0, trimN = 0;
  for (let i = 0; i < coreR.length; i++) {
    const lum = coreLums[i];
    if (lum >= p10Lum && lum <= p90Lum) {
      trimR += coreR[i];
      trimG += coreG[i];
      trimB += coreB[i];
      trimLumSum += lum;
      trimN++;
    }
  }
  const refR = trimN > 0 ? trimR / trimN : pickQ(coreR, 0.50);
  const refG = trimN > 0 ? trimG / trimN : pickQ(coreG, 0.50);
  const refB = trimN > 0 ? trimB / trimN : pickQ(coreB, 0.50);
  const refLum = trimN > 0 ? trimLumSum / trimN : (0.299 * refR + 0.587 * refG + 0.114 * refB);
  const darkOutlierLum = Math.max(p05Lum - 8, refLum >= 36 ? refLum * 0.45 : -1);
  const brightOutlierLum = p95Lum + 18;
  // Also measure color-distance spread so iso-luminant colored piping/logos (e.g. red V-chevron
  // piping on charcoal grey) are rejected from clean fabric swatch candidates!
  const coreColorDists = coreR.map((r, i) => Math.hypot(r - refR, coreG[i] - refG, coreB[i] - refB));
  const p92ColorDist = pickQ(coreColorDists, 0.92);
  const colorOutlierDist = Math.max(54, p92ColorDist * 1.25 + 16);

  // Measure fraction of trunk pixels close to the trimmed global cloth color:
  // on solid-base garments (including chest/front graphic tees like "ELLIOT ST"), >= 52% of trunk pixels
  // share the uniform base cloth color, so clean cloth swatches MUST reject localized graphic/print energy
  // rather than rewarding high-contrast lettering on the torso!
  let cleanClothCnt = 0;
  for (let i = 0; i < coreColorDists.length; i++) {
    if (coreColorDists[i] <= 28) cleanClothCnt++;
  }
  const isSolidBaseGarment = coreColorDists.length > 0 && (cleanClothCnt / coreColorDists.length) >= 0.52;
  const effColorOutlierDist = isSolidBaseGarment ? Math.min(colorOutlierDist, 32) : colorOutlierDist;

  let hasUniformFabric = true;
  if (upperR.length >= 8 && lowerR.length >= 8) {
    const dUL = Math.hypot(
      pickQ(upperR, 0.50) - pickQ(lowerR, 0.50),
      pickQ(upperG, 0.50) - pickQ(lowerG, 0.50),
      pickQ(upperB, 0.50) - pickQ(lowerB, 0.50)
    );
    hasUniformFabric = dUL < 68;
  }

  // Generate clean interior candidate windows on left & right of center (plus narrower outer flanks
  // and lower torso rows above the hem on wide-chest graphic tees so we always find a clean base cloth swatch).
  const rawW = isSolidBaseGarment
    ? Math.max(20, Math.min(96, Math.floor(trunkW * 0.24)))
    : Math.max(24, Math.min(128, Math.floor(trunkW * 0.34)));
  const rawH = isSolidBaseGarment
    ? Math.max(20, Math.min(96, Math.floor(h * 0.18)))
    : Math.max(24, Math.min(144, Math.floor(h * 0.26)));
  const leftZone0 = xL + edgePad;
  const leftZone1 = Math.max(leftZone0, xCenter - placketPad - rawW);
  const rightZone0 = Math.min(xR - edgePad - rawW, xCenter + placketPad);
  const rightZone1 = xR - edgePad - rawW;

  const candXs = [];
  const pushZoneXs = (z0, z1) => {
    if (z1 < z0) return;
    candXs.push(z0);
    if (z1 > z0 + 6) {
      candXs.push(Math.round((z0 + z1) * 0.5));
      candXs.push(z1);
    }
  };
  pushZoneXs(leftZone0, leftZone1);
  pushZoneXs(rightZone0, rightZone1);
  if (isSolidBaseGarment) {
    const flankLeft = Math.max(xL + 2, xCenter - Math.floor(trunkW * 0.42));
    const flankRight = Math.min(xR - rawW - 2, xCenter + Math.floor(trunkW * 0.42) - rawW);
    if (flankLeft + rawW <= xR - 2) candXs.push(flankLeft);
    if (flankRight >= xL + 2) candXs.push(flankRight);
  }
  // Fallback for very narrow cutouts where half-trunk < rawW
  if (!candXs.length) {
    const fX0 = Math.max(0, Math.min(w - rawW, xL + Math.floor((trunkW - rawW) * 0.5)));
    candXs.push(fX0);
  }

  const candYs = [];
  const yStartC = Math.max(0, Math.floor(h * 0.16));
  const yEndC = Math.max(yStartC, Math.min(h - rawH, Math.floor(h * (isSolidBaseGarment ? 0.92 : 0.86)) - rawH));
  const nYSteps = isSolidBaseGarment ? 9 : 6;
  for (let k = 0; k <= nYSteps; k++) {
    candYs.push(Math.round(yStartC + (k / nYSteps) * Math.max(0, yEndC - yStartC)));
  }

  let bestPatch = null;
  let bestScore = Infinity;

  for (const cy of candYs) {
    for (const cx of candXs) {
      if (cx < 0 || cy < 0 || cx + rawW > w || cy + rawH > h) continue;
      let opaqueCnt = 0;
      let totalCnt = 0;
      let outlierCnt = 0;
      let sumR = 0, sumG = 0, sumB = 0;
      let lLum = 0, rLum = 0, tLum = 0, bLum = 0;
      let lN = 0, rN = 0, tN = 0, bN = 0;
      let detailSum = 0, detailN = 0;
      const blkLum = new Float32Array(9);
      const blkCnt = new Int32Array(9);
      const halfW = rawW * 0.5;
      const halfH = rawH * 0.5;
      const step = rawW >= 64 ? 2 : 1;

      for (let py = 0; py < rawH; py += step) {
        const row = (cy + py) * w;
        const by = Math.min(2, Math.floor((py * 3) / rawH));
        for (let px = 0; px < rawW; px += step) {
          totalCnt++;
          const o = (row + cx + px) * 4;
          if (rgba[o + 3] < 210) continue;
          opaqueCnt++;
          const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
          sumR += r; sumG += g; sumB += b;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const colorDist = Math.hypot(r - refR, g - refG, b - refB);
          if (lum < darkOutlierLum || lum > brightOutlierLum || colorDist > effColorOutlierDist) outlierCnt++;
          const bx = Math.min(2, Math.floor((px * 3) / rawW));
          const bIdx = by * 3 + bx;
          blkLum[bIdx] += lum;
          blkCnt[bIdx]++;
          if (px < halfW) { lLum += lum; lN++; } else { rLum += lum; rN++; }
          if (py < halfH) { tLum += lum; tN++; } else { bLum += lum; bN++; }
          if (px >= step) {
            const po = (row + cx + px - step) * 4;
            if (rgba[po + 3] >= 210) {
              const pLum = 0.299 * rgba[po] + 0.587 * rgba[po + 1] + 0.114 * rgba[po + 2];
              detailSum += Math.abs(lum - pLum);
              detailN++;
            }
          }
        }
      }
      if (totalCnt === 0 || opaqueCnt / totalCnt < 0.98) continue;

      const outlierFrac = outlierCnt / opaqueCnt;
      const mR = sumR / opaqueCnt;
      const mG = sumG / opaqueCnt;
      const mB = sumB / opaqueCnt;
      const meanShift = Math.hypot(mR - refR, mG - refG, mB - refB);
      const gradDrift =
        (lN && rN ? Math.abs(lLum / lN - rLum / rN) : 0) +
        (tN && bN ? Math.abs(tLum / tN - bLum / bN) : 0);
      const detailEnergy = detailN > 0 ? detailSum / detailN : 0;

      // 3x3 sub-block spatial homogeneity check: catches localized dark chest pockets, logos,
      // hangtags, and button overlaps that drop/spike one sub-block vs repeating cloth weave!
      let minBlkLum = Infinity;
      let maxBlkLum = -Infinity;
      for (let bi = 0; bi < 9; bi++) {
        if (blkCnt[bi] > 0) {
          const bl = blkLum[bi] / blkCnt[bi];
          if (bl < minBlkLum) minBlkLum = bl;
          if (bl > maxBlkLum) maxBlkLum = bl;
        }
      }
      const subBlockRange = Number.isFinite(minBlkLum) && Number.isFinite(maxBlkLum)
        ? (maxBlkLum - minBlkLum)
        : 0;
      // Gently prefer mid/lower trunk windows over upper-chest pocket/graphic zone when equally clean
      const upperChestBias = cy < h * (isSolidBaseGarment ? 0.52 : 0.34) ? 8.0 : 0.0;

      // Strongly penalize any patch touching buttons, dark chest pockets, logos, chest prints, or harsh shadows
      const detailTerm = isSolidBaseGarment ? detailEnergy * 1.5 : -Math.min(22, detailEnergy) * 0.22;
      const score =
        outlierFrac * 600 +
        subBlockRange * 3.5 +
        meanShift * 1.4 +
        gradDrift * 0.9 +
        upperChestBias +
        detailTerm;
      if (score < bestScore) {
        bestScore = score;
        bestPatch = { cx, cy, rawW, rawH, detailEnergy };
      }
    }
  }

  if (!bestPatch) return null;

  // Copy raw patch RGB into Float32 buffers for illumination leveling
  const { cx: pX0, cy: pY0, rawW: pw, rawH: ph } = bestPatch;
  const nPx = pw * ph;
  const bufR = new Float32Array(nPx);
  const bufG = new Float32Array(nPx);
  const bufB = new Float32Array(nPx);
  let sumMR = 0, sumMG = 0, sumMB = 0;
  for (let y = 0; y < ph; y++) {
    const srcRow = (pY0 + y) * w;
    const dstRow = y * pw;
    for (let x = 0; x < pw; x++) {
      const o = (srcRow + pX0 + x) * 4;
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      bufR[dstRow + x] = r;
      bufG[dstRow + x] = g;
      bufB[dstRow + x] = b;
      sumMR += r; sumMG += g; sumMB += b;
    }
  }
  const meanR = sumMR / nPx;
  const meanG = sumMG / nPx;
  const meanB = sumMB / nPx;

  // Separable low-frequency box blur to remove broad studio flash/fold gradients while keeping crisp weave/brocade
  const blurRad = Math.max(5, Math.min(22, Math.floor(Math.min(pw, ph) * 0.20)));
  const boxBlur = (src) => {
    const tmp = new Float32Array(nPx);
    const out = new Float32Array(nPx);
    for (let y = 0; y < ph; y++) {
      const row = y * pw;
      let acc = 0;
      const win = blurRad * 2 + 1;
      for (let k = -blurRad; k <= blurRad; k++) {
        acc += src[row + Math.max(0, Math.min(pw - 1, k))];
      }
      for (let x = 0; x < pw; x++) {
        tmp[row + x] = acc / win;
        const xRem = Math.max(0, Math.min(pw - 1, x - blurRad));
        const xAdd = Math.max(0, Math.min(pw - 1, x + blurRad + 1));
        acc += src[row + xAdd] - src[row + xRem];
      }
    }
    for (let x = 0; x < pw; x++) {
      let acc = 0;
      const win = blurRad * 2 + 1;
      for (let k = -blurRad; k <= blurRad; k++) {
        acc += tmp[Math.max(0, Math.min(ph - 1, k)) * pw + x];
      }
      for (let y = 0; y < ph; y++) {
        out[y * pw + x] = acc / win;
        const yRem = Math.max(0, Math.min(ph - 1, y - blurRad));
        const yAdd = Math.max(0, Math.min(ph - 1, y + blurRad + 1));
        acc += tmp[yAdd * pw + x] - tmp[yRem * pw + x];
      }
    }
    return out;
  };

  const lfR = boxBlur(bufR);
  const lfG = boxBlur(bufG);
  const lfB = boxBlur(bufB);
  const levelStrength = 0.72;
  for (let i = 0; i < nPx; i++) {
    bufR[i] = Math.max(0, Math.min(255, bufR[i] - levelStrength * (lfR[i] - meanR)));
    bufG[i] = Math.max(0, Math.min(255, bufG[i] - levelStrength * (lfG[i] - meanG)));
    bufB[i] = Math.max(0, Math.min(255, bufB[i] - levelStrength * (lfB[i] - meanB)));
  }

  // Detect dominant repeating period via fast SAD autocorrelation so diamond/plaid/stripe tiles wrap in-phase
  const minLagX = Math.max(12, Math.floor(pw * 0.42));
  const maxLagX = Math.max(minLagX, Math.floor(pw * 0.80));
  let bestDx = maxLagX;
  let bestSadX = Infinity;
  const stepYAuto = Math.max(1, Math.floor(ph / 28));
  for (let dx = minLagX; dx <= maxLagX; dx++) {
    const ov = pw - dx;
    if (ov < 4) continue;
    let sad = 0;
    let cnt = 0;
    for (let y = 0; y < ph; y += stepYAuto) {
      const row = y * pw;
      for (let x = 0; x < ov; x++) {
        const a = row + x;
        const b = row + x + dx;
        sad += Math.abs(bufR[a] - bufR[b]) + Math.abs(bufG[a] - bufG[b]) + Math.abs(bufB[a] - bufB[b]);
        cnt++;
      }
    }
    const avgSad = cnt > 0 ? sad / cnt : Infinity;
    if (avgSad < bestSadX) {
      bestSadX = avgSad;
      bestDx = dx;
    }
  }

  const minLagY = Math.max(12, Math.floor(ph * 0.42));
  const maxLagY = Math.max(minLagY, Math.floor(ph * 0.80));
  let bestDy = maxLagY;
  let bestSadY = Infinity;
  const stepXAuto = Math.max(1, Math.floor(pw / 28));
  for (let dy = minLagY; dy <= maxLagY; dy++) {
    const ov = ph - dy;
    if (ov < 4) continue;
    let sad = 0;
    let cnt = 0;
    for (let y = 0; y < ov; y++) {
      const rowA = y * pw;
      const rowB = (y + dy) * pw;
      for (let x = 0; x < pw; x += stepXAuto) {
        sad += Math.abs(bufR[rowA + x] - bufR[rowB + x]) + Math.abs(bufG[rowA + x] - bufG[rowB + x]) + Math.abs(bufB[rowA + x] - bufB[rowB + x]);
        cnt++;
      }
    }
    const avgSad = cnt > 0 ? sad / cnt : Infinity;
    if (avgSad < bestSadY) {
      bestSadY = avgSad;
      bestDy = dy;
    }
  }

  const tileW = Math.max(12, bestDx);
  const tileH = Math.max(12, bestDy);
  const ovX = Math.max(1, Math.min(pw - tileW, Math.max(4, Math.round(tileW * 0.22))));
  const ovY = Math.max(1, Math.min(ph - tileH, Math.max(4, Math.round(tileH * 0.22))));

  // Horizontal toroidal cross-fade wrap
  const hR = new Float32Array(tileW * ph);
  const hG = new Float32Array(tileW * ph);
  const hB = new Float32Array(tileW * ph);
  for (let y = 0; y < ph; y++) {
    const srcRow = y * pw;
    const dstRow = y * tileW;
    for (let x = 0; x < tileW; x++) {
      if (x < ovX && tileW + x < pw) {
        const t = x / ovX;
        const s = t * t * (3 - 2 * t);
        const a = srcRow + x;
        const b = srcRow + tileW + x;
        hR[dstRow + x] = bufR[b] * (1 - s) + bufR[a] * s;
        hG[dstRow + x] = bufG[b] * (1 - s) + bufG[a] * s;
        hB[dstRow + x] = bufB[b] * (1 - s) + bufB[a] * s;
      } else {
        hR[dstRow + x] = bufR[srcRow + x];
        hG[dstRow + x] = bufG[srcRow + x];
        hB[dstRow + x] = bufB[srcRow + x];
      }
    }
  }

  // Vertical toroidal cross-fade wrap -> final seamless RGBA tile buffer
  const tileRgba = new Uint8ClampedArray(tileW * tileH * 4);
  let varSum = 0;
  for (let y = 0; y < tileH; y++) {
    const rowA = y * tileW;
    const rowB = (tileH + y) * tileW;
    const useBlendY = y < ovY && tileH + y < ph;
    const ty = useBlendY ? y / ovY : 1;
    const sy = ty * ty * (3 - 2 * ty);
    for (let x = 0; x < tileW; x++) {
      const r = useBlendY ? hR[rowB + x] * (1 - sy) + hR[rowA + x] * sy : hR[rowA + x];
      const g = useBlendY ? hG[rowB + x] * (1 - sy) + hG[rowA + x] * sy : hG[rowA + x];
      const b = useBlendY ? hB[rowB + x] * (1 - sy) + hB[rowA + x] * sy : hB[rowA + x];
      const o = (rowA + x) * 4;
      tileRgba[o] = Math.max(0, Math.min(255, Math.round(r)));
      tileRgba[o + 1] = Math.max(0, Math.min(255, Math.round(g)));
      tileRgba[o + 2] = Math.max(0, Math.min(255, Math.round(b)));
      tileRgba[o + 3] = 255;
      varSum += Math.hypot(r - meanR, g - meanG, b - meanB);
    }
  }

  const avgDeviation = varSum / (tileW * tileH);
  const isPatterned = avgDeviation >= 14 || bestPatch.detailEnergy >= 7.5;

  return {
    data: tileRgba,
    width: tileW,
    height: tileH,
    tileU: tileW / w,
    tileV: tileH / h,
    hasUniformFabric,
    isPatterned,
    meanRgb: [Math.round(meanR), Math.round(meanG), Math.round(meanB)],
    dominantColor,
  };
}

/**
 * Builds a Three.js RepeatWrapping CanvasTexture + metadata from a cropped garment canvas
 * for isotropic sleeve & side-flank fabric pattern continuity.
 */
export function buildFabricTileTexture(cropCanvas, topUvLayout = null, dominantColor = '#CBD5E1') {
  if (!cropCanvas || typeof document === 'undefined') return null;
  try {
    const W = cropCanvas.width;
    const H = cropCanvas.height;
    const ctx = cropCanvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, W, H);
    const tile = extractSeamlessFabricTile(imgData.data, W, H, { topUvLayout, dominantColor });
    if (!tile) return null;

    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = tile.width;
    tileCanvas.height = tile.height;
    const tCtx = tileCanvas.getContext('2d', { willReadFrequently: true });
    const outImg = tCtx.createImageData(tile.width, tile.height);
    outImg.data.set(tile.data);
    tCtx.putImageData(outImg, 0, 0);

    const tex = new THREE.CanvasTexture(tileCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;

    return {
      texture: tex,
      canvas: tileCanvas,
      tile,
      meta: {
        tileU: tile.tileU,
        tileV: tile.tileV,
        hasUniformFabric: tile.hasUniformFabric,
        isPatterned: tile.isPatterned,
        meanRgb: tile.meanRgb,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Builds a dedicated 256x128 UV-mapped CanvasTexture (`Group 3`) for tailored 2-piece shirt/polo
 * collars: lower half (`v ∈ [0, 0.5]`) covers the collar stand & inner lining shade; upper half
 * (`v ∈ [0.5, 1.0]`) covers the folded collar wings with seamless weave/stripe continuity,
 * crisp crease/edge topstitching, and symmetric contrast tipping stripes when detected.
 */
export function buildCollarTexture(cropCanvas, fabricTileResult = null, topUvLayout = null, dominantColor = '#CBD5E1') {
  if (typeof document === 'undefined' || (!cropCanvas && !fabricTileResult?.canvas)) return null;
  try {
    const W = 256;
    const H = 128;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const tileCanvas = fabricTileResult?.canvas || null;
    const baseRgb = topUvLayout?.torsoRgb || fabricTileResult?.meta?.meanRgb || null;
    const fallbackCss = baseRgb
      ? `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`
      : (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#E5E7EB');
    ctx.fillStyle = fallbackCss;
    ctx.fillRect(0, 0, W, H);

    if (tileCanvas && tileCanvas.width > 0 && tileCanvas.height > 0) {
      const tileW = 64;
      const tileH = Math.max(32, Math.round((tileW * tileCanvas.height) / tileCanvas.width));
      for (let ty = 0; ty < H; ty += tileH) {
        for (let tx = 0; tx < W; tx += tileW) {
          ctx.drawImage(tileCanvas, tx, ty, tileW, tileH);
        }
      }
    } else if (cropCanvas) {
      // Sample clean mid-chest cloth strip when seamless tile isn't available
      const sx = Math.round((topUvLayout?.uTorsoCenter ?? 0.5) * cropCanvas.width + cropCanvas.width * 0.08);
      const sw = Math.max(8, Math.round(cropCanvas.width * 0.14));
      const sy = Math.round(cropCanvas.height * 0.36);
      const sh = Math.max(8, Math.round(cropCanvas.height * 0.18));
      const cx0 = Math.max(0, Math.min(cropCanvas.width - sw, sx));
      for (let ty = 0; ty < H; ty += 64) {
        for (let tx = 0; tx < W; tx += 64) {
          ctx.drawImage(cropCanvas, cx0, sy, sw, sh, tx, ty, 64, 64);
        }
      }
    }

    // 1. Folded Collar Wing Half (`y = 0..63`, where y=0 is top fold crest, y=63 is outer wing edge)
    // Gentle fold crease shading along crest (`y = 0..3`)
    const crestGrad = ctx.createLinearGradient(0, 0, 0, 4);
    crestGrad.addColorStop(0, 'rgba(15, 23, 42, 0.06)');
    crestGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = crestGrad;
    ctx.fillRect(0, 0, W, 4);

    // Crisp tailored edge definition along outer wing border (`y = 61..63`) so same-fabric collar points remain clearly sculpted
    ctx.fillStyle = 'rgba(15, 23, 42, 0.09)';
    ctx.fillRect(0, 62, W, 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.fillRect(0, 60, W, 1);

    // Optional symmetric contrast tipping stripe(s) (e.g. White Polo Navy-Trim Collar)
    const collarInfo = topUvLayout?.collarInfo;
    if (collarInfo?.hasTipping && Array.isArray(collarInfo.stripeRgb)) {
      const [sr, sg, sb] = collarInfo.stripeRgb;
      ctx.fillStyle = `rgb(${sr},${sg},${sb})`;
      // Clean twin tipping stripes along outer collar wing hem (`y = 54..55` & `y = 58..60`)
      ctx.fillRect(0, 58, W, 3);
      ctx.fillRect(0, 54, W, 2);
    }

    // 2. Collar Stand Half (`y = 64..127`, where y=64 is fold crease top, y=127 is neck-base seam)
    // Subtle fold occlusion shadow tucked under wing leaf (light enough to keep inside neck clean)
    const standCreaseGrad = ctx.createLinearGradient(0, 64, 0, 71);
    standCreaseGrad.addColorStop(0, 'rgba(15, 23, 42, 0.09)');
    standCreaseGrad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = standCreaseGrad;
    ctx.fillRect(0, 64, W, 7);

    // Barely perceptible neck-base seam shade
    ctx.fillStyle = 'rgba(15, 23, 42, 0.03)';
    ctx.fillRect(0, 125, W, 3);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

/**
 * Extracts outer hood fabric RGB and inner hood lining bounds/contrast from a garment cutout RGBA buffer.
 * Powers `buildHoodTexture` and unit tests so two-tone hoodies (e.g. navy outer hood + striped inner lining)
 * render both surfaces faithfully without gray torso bleed.
 */
export function extractHoodBandColorsFromRgba(rgba, w, h, topUvLayout = null) {
  if (!rgba || w < 16 || h < 16) return null;

  const hMinX = new Int32Array(h).fill(-1);
  const hMaxX = new Int32Array(h).fill(-1);
  let yHoodTop = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let mn = -1;
    let mx = -1;
    let cnt = 0;
    for (let x = 0; x < w; x++) {
      if (rgba[(row + x) * 4 + 3] >= 150) {
        if (mn < 0) mn = x;
        mx = x;
        cnt++;
      }
    }
    if (cnt >= 4 && mn >= 0) {
      hMinX[y] = mn;
      hMaxX[y] = mx;
      if (yHoodTop < 0) yHoodTop = y;
    }
  }
  if (yHoodTop < 0) return null;

  const vHoodTop = Number.isFinite(topUvLayout?.vHoodCollarTop) ? topUvLayout.vHoodCollarTop : 0.70;
  const yHoodBot = Math.min(h - 1, Math.max(yHoodTop + 16, Math.round((1.0 - vHoodTop) * h)));
  const hoodH = Math.max(12, yHoodBot - yHoodTop);

  const pctNum = (arr, q = 0.5) => {
    if (!arr.length) return 128;
    const s = arr.slice().sort((a, b) => a - b);
    const idx = Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * q)));
    return s[idx];
  };
  const medNum = (arr) => pctNum(arr, 0.5);
  const stdLumOf = (rArr, gArr, bArr) => {
    const n = rArr.length;
    if (n < 4) return 0;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += 0.299 * rArr[i] + 0.587 * gArr[i] + 0.114 * bArr[i];
    const mean = sum / n;
    let vSum = 0;
    for (let i = 0; i < n; i++) {
      const d = 0.299 * rArr[i] + 0.587 * gArr[i] + 0.114 * bArr[i] - mean;
      vSum += d * d;
    }
    return Math.sqrt(vSum / n);
  };

  // Sample outer hood crown + outer lateral hood wall flanks separately so open-folded striped
  // crown linings on two-tone hoodies never wash out solid dark outer hood walls, while also
  // capturing the unshadowed 68th-percentile tone to defeat flat-lay fold shadows on same-fabric hoodies.
  const crR = [];
  const crG = [];
  const crB = [];
  const flR = [];
  const flG = [];
  const flB = [];
  const yCrown0 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.06));
  const yCrown1 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.36));
  const yFlank1 = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.85));

  for (let y = yCrown0; y <= yFlank1; y++) {
    const mn = hMinX[y];
    const mx = hMaxX[y];
    if (mn < 0 || mx <= mn + 4) continue;
    const span = mx - mn;
    const row = y * w;
    if (y <= yCrown1) {
      for (let x = mn + Math.floor(span * 0.14); x <= mx - Math.floor(span * 0.14); x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          crR.push(rgba[o]);
          crG.push(rgba[o + 1]);
          crB.push(rgba[o + 2]);
        }
      }
    } else {
      const leftEnd = mn + Math.floor(span * 0.20);
      const rightStart = mx - Math.floor(span * 0.20);
      for (let x = mn + 2; x <= leftEnd; x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          flR.push(rgba[o]);
          flG.push(rgba[o + 1]);
          flB.push(rgba[o + 2]);
        }
      }
      for (let x = rightStart; x <= mx - 2; x += 2) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 175) {
          flR.push(rgba[o]);
          flG.push(rgba[o + 1]);
          flB.push(rgba[o + 2]);
        }
      }
    }
  }
  const crownStd = stdLumOf(crR, crG, crB);
  const flankStd = stdLumOf(flR, flG, flB);
  const preferCleanFlanks = flR.length >= 12 && crownStd >= 24 && crownStd > flankStd + 10;
  const oR = preferCleanFlanks ? flR : [...crR, ...flR];
  const oG = preferCleanFlanks ? flG : [...crG, ...flG];
  const oB = preferCleanFlanks ? flB : [...crB, ...flB];
  const outerRgb = oR.length >= 6 ? [medNum(oR), medNum(oG), medNum(oB)] : null;
  const outerLitRgb = oR.length >= 6 ? [pctNum(oR, 0.70), pctNum(oG, 0.70), pctNum(oB, 0.70)] : null;

  // Locate clean central hood-lining interior box (excluding lower 16% brand tags/drawstrings)
  const yInStart = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.36));
  const yInEnd = Math.min(yHoodBot, yHoodTop + Math.floor(hoodH * 0.84));
  const candidateRows = [];
  for (let y = yInStart; y <= yInEnd; y++) {
    const mn = hMinX[y];
    const mx = hMaxX[y];
    if (mn < 0 || mx <= mn + 8) continue;
    const span = mx - mn;
    const midL = mn + Math.floor(span * 0.24);
    const midR = mx - Math.floor(span * 0.24);
    if (midR - midL < 8) continue;
    const row = y * w;
    let op = 0;
    let tot = 0;
    let lSum = 0;
    for (let x = midL; x <= midR; x++) {
      tot++;
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 175) {
        op++;
        lSum += 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
      }
    }
    if (tot >= 6 && op / tot >= 0.85) {
      candidateRows.push({ y, x0: midL, x1: midR, meanLum: lSum / op });
    }
  }

  let innerBox = null;
  let innerRgb = null;
  let innerLumaRange = 0;
  let hasDistinctLining = false;

  if (candidateRows.length >= 6) {
    const maxW = Math.max(...candidateRows.map((r) => r.x1 - r.x0));
    const wideRows = candidateRows.filter((r) => r.x1 - r.x0 >= maxW * 0.62);
    if (wideRows.length >= 6) {
      const x0 = Math.max(...wideRows.map((r) => r.x0));
      const x1 = Math.min(...wideRows.map((r) => r.x1));
      const y0 = wideRows[0].y;
      const y1 = wideRows[wideRows.length - 1].y;
      if (x1 - x0 >= 8 && y1 - y0 >= 6) {
        innerBox = { x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        const iR = [];
        const iG = [];
        const iB = [];
        let minLum = Infinity;
        let maxLum = -Infinity;
        for (let y = y0; y <= y1; y++) {
          const row = y * w;
          let rSum = 0;
          let rCnt = 0;
          for (let x = x0; x <= x1; x++) {
            const o = (row + x) * 4;
            if (rgba[o + 3] >= 175) {
              iR.push(rgba[o]);
              iG.push(rgba[o + 1]);
              iB.push(rgba[o + 2]);
              rSum += 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
              rCnt++;
            }
          }
          if (rCnt > 0) {
            const rl = rSum / rCnt;
            if (rl < minLum) minLum = rl;
            if (rl > maxLum) maxLum = rl;
          }
        }
        if (iR.length >= 6) {
          innerRgb = [medNum(iR), medNum(iG), medNum(iB)];
        }
        if (Number.isFinite(minLum) && Number.isFinite(maxLum)) {
          innerLumaRange = maxLum - minLum;
        }
        const outerInnerDiff =
          outerRgb && innerRgb
            ? Math.hypot(outerRgb[0] - innerRgb[0], outerRgb[1] - innerRgb[1], outerRgb[2] - innerRgb[2])
            : 0;
        hasDistinctLining = innerLumaRange >= 32 || outerInnerDiff >= 36;
      }
    }
  }

  return {
    yHoodTop,
    yHoodBot,
    outerRgb,
    outerLitRgb,
    innerRgb,
    innerBox,
    innerLumaRange,
    hasDistinctLining,
    hMinX,
    hMaxX,
  };
}

/**
 * Builds a dedicated 512 x 512 dual-band hood DataTexture atlas for hooded tops & outerwear:
 *   - Top half (WebGL v in [0.50 .. 1.00]): Outer hood crown & wall fabric with isotropic weave
 *     continuity, front drawstring-casing hem topstitching, and 2-panel center crown seam detail.
 *   - Bottom half (WebGL v in [0.00 .. 0.50]): Inner hood lining (e.g. striped grey/navy interior)
 *
 * Calibrates flat-lay fold-shadowed same-fabric hoods (e.g. dark olive hoodies whose bunched flat-lay
 * hood sits in shadow) to the garment's unshadowed torso cloth color + seamless fabric weave tile,
 * while strictly preserving genuinely black or two-tone contrast hoods untouched.
 */
export function buildHoodTexture(
  cropCanvas,
  fabricTileResult = null,
  topUvLayout = null,
  dominantColor = '#CBD5E1',
  cleanCropImgData = null
) {
  if (!cropCanvas && !cleanCropImgData) return null;
  try {
    let srcW = 0;
    let srcH = 0;
    let rgba = null;
    if (cleanCropImgData?.data && cleanCropImgData.width >= 16 && cleanCropImgData.height >= 16) {
      srcW = cleanCropImgData.width;
      srcH = cleanCropImgData.height;
      rgba = cleanCropImgData.data;
    } else if (cropCanvas && cropCanvas.width >= 16 && cropCanvas.height >= 16) {
      srcW = cropCanvas.width;
      srcH = cropCanvas.height;
      const sctx = cropCanvas.getContext?.('2d', { willReadFrequently: true });
      if (!sctx) return null;
      rgba = sctx.getImageData(0, 0, srcW, srcH).data;
    }
    if (!rgba || srcW < 16 || srcH < 16) return null;
    const info = extractHoodBandColorsFromRgba(rgba, srcW, srcH, topUvLayout);
    if (!info) return null;

    const hexToRgb = (hex) => {
      const clean = String(hex || '#CBD5E1').replace('#', '').trim();
      if (clean.length !== 6) return [180, 185, 195];
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return [
        Number.isFinite(r) ? r : 180,
        Number.isFinite(g) ? g : 185,
        Number.isFinite(b) ? b : 195,
      ];
    };

    // Sample unshadowed 68th-percentile torso flank cloth color (matching `synthesizeBackFabricCanvas`)
    // so same-fabric hoods match the 3D back/torso olive weave 1:1 instead of baking flat-lay fold shadows.
    const sampleUnshadowedTorsoClothRgb = () => {
      const tL = Number.isFinite(topUvLayout?.uTorsoL) ? Math.round(topUvLayout.uTorsoL * srcW) : Math.floor(srcW * 0.24);
      const tR = Number.isFinite(topUvLayout?.uTorsoR) ? Math.round(topUvLayout.uTorsoR * srcW) : Math.ceil(srcW * 0.76);
      const span = Math.max(16, tR - tL);
      const x0 = Math.max(0, tL + Math.floor(span * 0.08));
      const x1 = Math.min(srcW - 1, tR - Math.floor(span * 0.08));
      const y0 = Math.max(info.yHoodBot + 4, Math.floor(srcH * 0.34));
      const y1 = Math.min(srcH - 4, Math.floor(srcH * 0.84));
      if (y1 <= y0 + 8 || x1 <= x0 + 8) return null;
      const refT = topUvLayout?.torsoRgb || fabricTileResult?.meta?.meanRgb || null;
      const rs = [];
      const gs = [];
      const bs = [];
      const step = Math.max(2, Math.floor(Math.min(srcW, srcH) / 64));
      for (let y = y0; y <= y1; y += step) {
        const row = y * srcW;
        for (let x = x0; x <= x1; x += step) {
          const o = (row + x) * 4;
          if (rgba[o + 3] < 200) continue;
          const r = rgba[o];
          const g = rgba[o + 1];
          const b = rgba[o + 2];
          if (refT && Math.hypot(r - refT[0], g - refT[1], b - refT[2]) > 42) continue;
          rs.push(r);
          gs.push(g);
          bs.push(b);
        }
      }
      if (rs.length < 16) return null;
      const p82 = (arr) => {
        const s = arr.slice().sort((a, b) => a - b);
        return s[Math.max(0, Math.min(s.length - 1, Math.floor((s.length - 1) * 0.82)))];
      };
      return [p82(rs), p82(gs), p82(bs)];
    };

    const torsoClothRgb =
      sampleUnshadowedTorsoClothRgb() ||
      fabricTileResult?.meta?.meanRgb ||
      topUvLayout?.torsoRgb ||
      null;

    // Detect whether the hood is cut from the SAME fabric/colorway as the torso (merely bunched in
    // flat-lay shadow, e.g. dark olive hoodie `[47,41,25]` vs `[58,53,36]`) vs a genuinely contrasting
    // or black hood (e.g. black `[18,18,20]` hood on grey `[210,212,216]` or olive `[55,50,34]` body).
    let isSameFabricAsTorso = false;
    if (info.outerRgb && torsoClothRgb && !info.hasDistinctLining) {
      const oMed = info.outerRgb;
      const oLit = info.outerLitRgb || oMed;
      const tRef = torsoClothRgb;
      const dLit = Math.hypot(oLit[0] - tRef[0], oLit[1] - tRef[1], oLit[2] - tRef[2]);
      const dMed = Math.hypot(oMed[0] - tRef[0], oMed[1] - tRef[1], oMed[2] - tRef[2]);
      const sumO = Math.max(1, oLit[0] + oLit[1] + oLit[2]);
      const sumT = Math.max(1, tRef[0] + tRef[1] + tRef[2]);
      const hueDist = Math.hypot(
        oLit[0] / sumO - tRef[0] / sumT,
        oLit[1] / sumO - tRef[1] / sumT,
        oLit[2] / sumO - tRef[2] / sumT
      );
      const chromaO = Math.max(oMed[0], oMed[1], oMed[2]) - Math.min(oMed[0], oMed[1], oMed[2]);
      const chromaLitO = Math.max(oLit[0], oLit[1], oLit[2]) - Math.min(oLit[0], oLit[1], oLit[2]);
      const chromaT = Math.max(tRef[0], tRef[1], tRef[2]) - Math.min(tRef[0], tRef[1], tRef[2]);
      const lumO = 0.299 * oMed[0] + 0.587 * oMed[1] + 0.114 * oMed[2];
      const isAchromaticBlackOnColoredBody =
        chromaT >= 13 && Math.max(chromaO, chromaLitO) <= 7 && lumO < 30;
      if (!isAchromaticBlackOnColoredBody && dLit <= 22 && dMed <= 30 && hueDist <= 0.055) {
        isSameFabricAsTorso = true;
      }
    }

    const rawBaseRgb =
      info.outerRgb ||
      torsoClothRgb ||
      topUvLayout?.torsoRgb ||
      fabricTileResult?.meta?.meanRgb ||
      hexToRgb(dominantColor);

    const baseRgb = isSameFabricAsTorso && torsoClothRgb
      ? [
          Math.max(info.outerLitRgb?.[0] ?? 0, torsoClothRgb[0]),
          Math.max(info.outerLitRgb?.[1] ?? 0, torsoClothRgb[1]),
          Math.max(info.outerLitRgb?.[2] ?? 0, torsoClothRgb[2]),
        ]
      : rawBaseRgb;

    const S = 512;
    const HALF = 256;
    const pixels = new Uint8Array(S * S * 4);

    // Bilinear sample from `rgba` inside a clamped source rect, falling back cleanly to `fallbackRgb`
    // for transparent pixels so cutout margins never inject black into the hood shell.
    const sampleBilinear = (fx, fy, fallbackRgb) => {
      const cx = Math.max(0, Math.min(srcW - 1, fx));
      const cy = Math.max(0, Math.min(srcH - 1, fy));
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const tx = cx - x0;
      const ty = cy - y0;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const idx = [
        [(y0 * srcW + x0) * 4, w00],
        [(y0 * srcW + x1) * 4, w10],
        [(y1 * srcW + x0) * 4, w01],
        [(y1 * srcW + x1) * 4, w11],
      ];
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let k = 0; k < 4; k++) {
        const o = idx[k][0];
        const a = rgba[o + 3];
        if (a >= 175) {
          const wt = idx[k][1] * (a / 255);
          sr += rgba[o] * wt;
          sg += rgba[o + 1] * wt;
          sb += rgba[o + 2] * wt;
          sw += wt;
        }
      }
      if (sw < 0.05) return [fallbackRgb[0], fallbackRgb[1], fallbackRgb[2], 0];
      return [sr / sw, sg / sw, sb / sw, Math.min(1, sw)];
    };

    // Seamless fabric-tile weave sampler (re-centered to `baseRgb` so same-fabric hoods inherit true
    // isotropic cotton/fleece knit grain, and contrast hoods inherit zero-mean micro-weave texture).
    const tile = fabricTileResult?.tile;
    const hasTile = Boolean(tile?.data && tile.width >= 8 && tile.height >= 8);
    const tileMean = fabricTileResult?.meta?.meanRgb || tile?.meanRgb || torsoClothRgb || baseRgb;
    const sampleTileGrain = (cx, cy, fullChromaWeave) => {
      if (!hasTile) return [0, 0, 0];
      const tw = tile.width;
      const th = tile.height;
      // Tile ~5x across circumference and ~2.5x front-to-back at physical hoodie cloth scale
      const fx = ((cx / S) * tw * 5.0) % tw;
      const fy = ((cy / HALF) * th * 2.5) % th;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = (x0 + 1) % tw;
      const y1 = (y0 + 1) % th;
      const tx = fx - x0;
      const ty = fy - y0;
      const o00 = (y0 * tw + x0) * 4;
      const o10 = (y0 * tw + x1) * 4;
      const o01 = (y1 * tw + x0) * 4;
      const o11 = (y1 * tw + x1) * 4;
      const tr =
        tile.data[o00] * (1 - tx) * (1 - ty) +
        tile.data[o10] * tx * (1 - ty) +
        tile.data[o01] * (1 - tx) * ty +
        tile.data[o11] * tx * ty;
      const tg =
        tile.data[o00 + 1] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 1] * tx * (1 - ty) +
        tile.data[o01 + 1] * (1 - tx) * ty +
        tile.data[o11 + 1] * tx * ty;
      const tb =
        tile.data[o00 + 2] * (1 - tx) * (1 - ty) +
        tile.data[o10 + 2] * tx * (1 - ty) +
        tile.data[o01 + 2] * (1 - tx) * ty +
        tile.data[o11 + 2] * tx * ty;
      if (fullChromaWeave) {
        return [
          Math.max(-18, Math.min(18, tr - tileMean[0])),
          Math.max(-18, Math.min(18, tg - tileMean[1])),
          Math.max(-18, Math.min(18, tb - tileMean[2])),
        ];
      }
      const dLum =
        0.299 * (tr - tileMean[0]) + 0.587 * (tg - tileMean[1]) + 0.114 * (tb - tileMean[2]);
      const clamped = Math.max(-7, Math.min(7, dLum * 0.55));
      return [clamped, clamped, clamped];
    };

    // 1. Top Half (canvas y = 0..255 -> GL row = 511..256 -> v in [0.50..1.00]): Outer Hood Shell
    const hoodH = Math.max(12, info.yHoodBot - info.yHoodTop);
    const crY0 = Math.min(info.yHoodBot, info.yHoodTop + Math.floor(hoodH * 0.08));
    const crY1 = Math.min(info.yHoodBot, info.yHoodTop + Math.floor(hoodH * 0.34));
    let crL = 0;
    let crR = srcW - 1;
    let validCrRows = 0;
    if (!isSameFabricAsTorso) {
      for (let y = crY0; y <= crY1; y++) {
        const mn = info.hMinX[y];
        const mx = info.hMaxX[y];
        if (mn < 0 || mx <= mn + 8) continue;
        const span = mx - mn;
        const rowL = mn + Math.floor(span * 0.24);
        const rowR = mx - Math.floor(span * 0.24);
        let nearOuter = 0;
        let total = 0;
        for (let x = rowL; x <= rowR; x++) {
          const o = (y * srcW + x) * 4;
          if (rgba[o + 3] >= 175) {
            total++;
            const d = Math.hypot(rgba[o] - baseRgb[0], rgba[o + 1] - baseRgb[1], rgba[o + 2] - baseRgb[2]);
            if (d < 42) nearOuter++;
          }
        }
        if (total >= 6 && nearOuter / total >= 0.84) {
          if (validCrRows === 0) {
            crL = rowL;
            crR = rowR;
          } else {
            crL = Math.max(crL, rowL);
            crR = Math.min(crR, rowR);
          }
          validCrRows++;
        }
      }
    }
    const useCrownPatch = !isSameFabricAsTorso && !hasTile && validCrRows >= 6 && crR - crL >= 10;
    const crSpanX = Math.max(1, crR - crL);
    const crSpanY = Math.max(1, crY1 - crY0);

    for (let cy = 0; cy < HALF; cy++) {
      const glRow = S - 1 - cy;
      const vGl = (glRow + 0.5) / S; // [0.50 .. 1.00]; outerGrid maps t=0 (front rim) -> 0.96, t=1 (back) -> 0.54
      const fy = useCrownPatch ? crY0 + (cy / (HALF - 1)) * crSpanY : 0;

      // Front drawstring-casing hem channel (`vGl` around 0.916..0.960)
      let hemFactor = 1.0;
      if (vGl >= 0.922 && vGl <= 0.958) {
        hemFactor += 0.032 * Math.sin(((vGl - 0.922) / 0.036) * Math.PI);
      }
      const dHemSeam = Math.abs(vGl - 0.918);
      if (dHemSeam < 0.0045) {
        hemFactor -= 0.11 * (1 - dHemSeam / 0.0045);
      }

      for (let cx = 0; cx < S; cx++) {
        const uGl = (cx + 0.5) / S; // u=0.50 is center crown seam (s=0)
        let r = baseRgb[0];
        let g = baseRgb[1];
        let b = baseRgb[2];

        if (hasTile) {
          const gr = sampleTileGrain(cx, cy, isSameFabricAsTorso);
          r += gr[0];
          g += gr[1];
          b += gr[2];
        } else if (useCrownPatch) {
          const fx = crL + (cx / (S - 1)) * crSpanX;
          const s = sampleBilinear(fx, fy, baseRgb);
          const blend = 0.65 * s[3];
          r = r * (1 - blend) + s[0] * blend;
          g = g * (1 - blend) + s[1] * blend;
          b = b * (1 - blend) + s[2] * blend;
        } else {
          // Subtle deterministic fleece micro-knit grain when no tile/patch is present
          const h1 = Math.sin(cx * 12.9898 + cy * 78.233) * 43758.5453;
          const knit = ((h1 - Math.floor(h1)) - 0.5) * 3.2;
          r += knit;
          g += knit;
          b += knit;
        }

        // Authentic hoodie tailoring relief (proportional multiplier preserves hue on all colors)
        let detailMul = hemFactor;

        // Double-needle stitch dashes along front drawstring casing (`vGl` ~ 0.914 & 0.923)
        if (Math.abs(vGl - 0.914) < 0.0022 || Math.abs(vGl - 0.923) < 0.0020) {
          const stitchOn = (cx % 7) < 4;
          detailMul *= stitchOn ? 1.045 : 0.935;
        }

        // 2-panel center crown seam & twin coverstitch (`uGl` ~ 0.50, behind front hem channel)
        if (vGl < 0.916) {
          const duPx = Math.abs(cx - S * 0.5);
          if (duPx < 1.35) {
            detailMul *= 0.87 + 0.05 * (duPx / 1.35);
          } else if (duPx >= 1.35 && duPx < 2.8) {
            detailMul *= 1.045;
          } else if (Math.abs(duPx - 4.5) < 0.75) {
            const stitchOn = (cy % 6) < 4;
            detailMul *= stitchOn ? 1.035 : 0.94;
          }
        }

        // Subtle 360-deg sewn collar-seam ridge & coverstitch near outer neckline edges (`|s| -> 1` maps to `uGl = 0.06 / 0.94`)
        if (vGl >= 0.56 && vGl <= 0.93) {
          const dEdge = Math.abs(uGl - 0.5);
          if (Math.abs(dEdge - 0.434) < 0.004) {
            detailMul *= 0.91;
          } else if (dEdge >= 0.422 && dEdge < 0.430) {
            const stitchOn = (cy % 6) < 4;
            detailMul *= stitchOn ? 1.03 : 0.95;
          }
        }

        const dst = (glRow * S + cx) * 4;
        pixels[dst] = Math.max(0, Math.min(255, Math.round(r * detailMul)));
        pixels[dst + 1] = Math.max(0, Math.min(255, Math.round(g * detailMul)));
        pixels[dst + 2] = Math.max(0, Math.min(255, Math.round(b * detailMul)));
        pixels[dst + 3] = 255;
      }
    }

    // 2. Bottom Half (canvas y = 256..511 -> GL row = 255..0 -> v in [0.00..0.50]): Inner Hood Lining.
    // Keep a 36-row solid `baseRgb` mipmap guard band at the seam (`cy = 256..291`, GL rows `255..220`,
    // `v` in `[0.43..0.50]`) so trilinear mipmaps at grazing angles never bleed bright striped linings
    // across `v = 0.50` onto dark contrast outer hoods.
    const GUARD_ROWS = 36;
    const shadeRgb = [
      Math.max(0, Math.round(baseRgb[0] * 0.86)),
      Math.max(0, Math.round(baseRgb[1] * 0.86)),
      Math.max(0, Math.round(baseRgb[2] * 0.86)),
    ];
    const hasInnerPatch = Boolean(info.hasDistinctLining && info.innerBox && info.innerBox.w >= 8 && info.innerBox.h >= 6);
    const inBox = info.innerBox;
    const inSpanX = hasInnerPatch ? Math.max(1, inBox.w - 1) : 1;
    const inSpanY = hasInnerPatch ? Math.max(1, inBox.h - 1) : 1;
    const liningRows = Math.max(1, HALF - GUARD_ROWS);

    for (let cy = HALF; cy < S; cy++) {
      const glRow = S - 1 - cy;
      const ly = cy - HALF;
      const inGuard = ly < GUARD_ROWS;
      const fy = hasInnerPatch && !inGuard ? inBox.y0 + ((ly - GUARD_ROWS) / Math.max(1, liningRows - 1)) * inSpanY : 0;
      for (let cx = 0; cx < S; cx++) {
        let r = inGuard ? baseRgb[0] : shadeRgb[0];
        let g = inGuard ? baseRgb[1] : shadeRgb[1];
        let b = inGuard ? baseRgb[2] : shadeRgb[2];
        if (!inGuard && hasInnerPatch) {
          const fx = inBox.x0 + (cx / (S - 1)) * inSpanX;
          const s = sampleBilinear(fx, fy, shadeRgb);
          const blend = s[3];
          r = r * (1 - blend) + s[0] * blend;
          g = g * (1 - blend) + s[1] * blend;
          b = b * (1 - blend) + s[2] * blend;
        } else if (hasTile) {
          const gr = sampleTileGrain(cx, ly, isSameFabricAsTorso);
          r += gr[0] * 0.85;
          g += gr[1] * 0.85;
          b += gr[2] * 0.85;
        }
        const dst = (glRow * S + cx) * 4;
        pixels[dst] = Math.max(0, Math.min(255, Math.round(r)));
        pixels[dst + 1] = Math.max(0, Math.min(255, Math.round(g)));
        pixels[dst + 2] = Math.max(0, Math.min(255, Math.round(b)));
        pixels[dst + 3] = 255;
      }
    }

    const tex = new THREE.DataTexture(pixels, S, S, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  } catch {
    return null;
  }
}

/**
 * Resolves the `fabricTileInfo` contract passed into `createRealisticDressGeometry` and
 * `createRealisticTopGeometry` so side flanks and sleeves render isotropic repeating cloth
 * at the exact physical scale of the front torso photo.
 */
export function resolveFabricTileInfo({
  fabricTileMeta = null,
  topUvLayout = null,
  shellFit = null,
  isMale = false,
  rawSlot = 'dress',
} = {}) {
  if (!fabricTileMeta) return null;
  if (!['top', 'outerwear', 'dress'].includes(rawSlot)) return null;
  const hasSleeveBand = Boolean(topUvLayout?.left?.hasBand || topUvLayout?.right?.hasBand);
  const hasSleeveDetail = Boolean(
    topUvLayout?.hasSleeveDetail ||
    topUvLayout?.left?.hasDetail ||
    topUvLayout?.right?.hasDetail
  );
  const isColorBlockedSleeves = Boolean(topUvLayout?.isColorBlockedSleeves);
  const hasHangingSleeves = Boolean(topUvLayout?.hasHangingSleeves);
  const ySpan = Math.max(
    0.25,
    (shellFit?.yTop ?? (isMale ? 1.515 : 1.455)) - (shellFit?.yBottom ?? (isMale ? 0.50 : 0.46))
  );
  const refRx = isMale ? 0.19 : 0.17;
  const trunkSpanU = topUvLayout && Number.isFinite(topUvLayout.uTorsoHalf)
    ? topUvLayout.uTorsoHalf * 2
    : (topUvLayout && Number.isFinite(topUvLayout.uTorsoL) && Number.isFinite(topUvLayout.uTorsoR)
        ? Math.max(0.22, topUvLayout.uTorsoR - topUvLayout.uTorsoL)
        : 0.44);
  const vSpan = rawSlot === 'dress' ? 0.94 : 0.82;
  const tileWidthM = Math.max(
    0.05,
    Math.min(0.45, (fabricTileMeta.tileU * 1.137 * refRx) / Math.max(0.12, trunkSpanU * 0.5))
  );
  const tileHeightM = Math.max(
    0.05,
    Math.min(0.45, (fabricTileMeta.tileV * ySpan) / vSpan)
  );
  const allowTile = Boolean(fabricTileMeta.hasUniformFabric);
  const isPatterned = Boolean(fabricTileMeta.isPatterned);
  // Keep Group 2 isotropic side flanks on patterned or hanging-sleeve garments (Sherwani, plaid hoodies),
  // but disable on solid color-blocked raglan garments so side seams wrap continuously across raglan
  // shoulders & ribbed bottom hems without inserting a vertical grey divider strip!
  const applyToSides = allowTile && (isPatterned || hasHangingSleeves || (!isColorBlockedSleeves && !hasSleeveBand));
  // For uniform all-over patterned garments without color-blocked sleeves (Sherwani, plaid hoodies,
  // floral dresses), ALWAYS use isotropic fabricTile on sleeves so repeating patterns never warp and
  // unilateral wrist-cuff cutout artifacts never bleed onto 3D sleeves!
  const isUniformPatternedSleeves = isPatterned && !isColorBlockedSleeves;
  const applyToSleeves =
    allowTile &&
    (isUniformPatternedSleeves || (!hasSleeveBand && !hasSleeveDetail && !isColorBlockedSleeves));
  return {
    enabled: allowTile && (applyToSides || applyToSleeves),
    tileU: fabricTileMeta.tileU,
    tileV: fabricTileMeta.tileV,
    tileWidthM,
    tileHeightM,
    hasUniformFabric: allowTile,
    isPatterned,
    hasSleeveBand,
    hasSleeveDetail,
    isColorBlockedSleeves,
    applyToSides,
    applyToSleeves,
  };
}

/**
 * Extracts normalized 2D left/right sleeve wing UV envelopes (u, vTop, vBot) AND
 * centered torso/placket alignment (`uTorsoL`, `uTorsoR`, `uTorsoCenter`, `uTorsoHalf`)
 * from a flat-lay or ghost-mannequin top/dress cutout photo.
 */
export function extractTopPhotoUvLayout(rgba, w, h) {
  if (!rgba || w < 24 || h < 24) return null;
  const lumAt = (x, y) => {
    const o = (y * w + x) * 4;
    return 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
  };
  const waistY0 = Math.floor(h * 0.24);
  const waistY1 = Math.ceil(h * 0.90);
  const threeRunTrunkRows = [];
  const twoRunTrunkRows = [];
  const separatedTrunkRows = [];
  const lowerHemTrunkRows = [];
  const allWaistRows = [];
  const leftGaps = [];
  const rightGaps = [];
  const holeBridgeMax = Math.max(2, Math.floor(w * 0.015));
  const minRunSpan = Math.max(4, Math.floor(w * 0.08));
  const rowMinX = new Int32Array(h).fill(-1);
  const rowMaxX = new Int32Array(h).fill(-1);
  const leftSepRunsByY = new Array(h).fill(null);
  const rightSepRunsByY = new Array(h).fill(null);
  const midX = w * 0.5;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    const rawRuns = [];
    let inR = false;
    let rStart = 0;
    for (let x = 0; x < w; x++) {
      if (rgba[(row + x) * 4 + 3] >= 150) {
        if (!inR) { inR = true; rStart = x; }
      } else if (inR) {
        inR = false;
        rawRuns.push([rStart, x - 1]);
      }
    }
    if (inR) rawRuns.push([rStart, w - 1]);
    if (!rawRuns.length) continue;
    rowMinX[y] = rawRuns[0][0];
    rowMaxX[y] = rawRuns[rawRuns.length - 1][1];

    // Merge tiny interior pinholes without bridging across underarm sleeve gaps
    const runs = [];
    for (const r of rawRuns) {
      const prev = runs[runs.length - 1];
      if (prev && r[0] - prev[1] <= holeBridgeMax) prev[1] = r[1];
      else runs.push([r[0], r[1]]);
    }
    const sigRuns = runs.filter(([a, b]) => (b - a + 1) >= minRunSpan);
    if (!sigRuns.length) continue;

    // Pick the central trunk run (covering/closest to image center x = 0.5 * w)
    let best = sigRuns[0];
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let ri = 0; ri < sigRuns.length; ri++) {
      const [a, b] = sigRuns[ri];
      const containsMid = a <= midX && b >= midX;
      const dist = containsMid ? 0 : Math.min(Math.abs(a - midX), Math.abs(b - midX));
      const score = containsMid ? Math.abs((a + b) * 0.5 - midX) * 0.25 : 1000 + dist;
      if (score < bestScore) {
        bestScore = score;
        best = [a, b];
        bestIdx = ri;
      }
    }
    const crossesCenter = best[0] <= midX + w * 0.08 && best[1] >= midX - w * 0.08;
    const strictlyContainsMid = best[0] <= midX && best[1] >= midX;
    // Only record separated sleeve runs below the neckline scoop where a real central trunk spans midX
    // (never mistake the right half of a split crew/V-neck collar at y < 24% for a separated right sleeve!)
    if (strictlyContainsMid && y >= waistY0 && sigRuns.length >= 2) {
      if (bestIdx > 0) leftSepRunsByY[y] = sigRuns[0];
      if (bestIdx < sigRuns.length - 1) rightSepRunsByY[y] = sigRuns[sigRuns.length - 1];
    }
    if (y >= waistY0 && y < waistY1) {
      if (sigRuns.length >= 3 && crossesCenter) {
        threeRunTrunkRows.push(best);
        separatedTrunkRows.push(best);
        if (bestIdx > 0) leftGaps.push((best[0] - sigRuns[bestIdx - 1][1]) / w);
        if (bestIdx < sigRuns.length - 1) rightGaps.push((sigRuns[bestIdx + 1][0] - best[1]) / w);
      } else if (sigRuns.length === 2 && crossesCenter && y >= Math.floor(h * 0.30)) {
        const other = bestIdx === 0 ? sigRuns[1] : sigRuns[0];
        if (other[1] < w * 0.34 || other[0] > w * 0.66) {
          twoRunTrunkRows.push({ trunk: best, wingOnRight: other[0] > best[1] });
          separatedTrunkRows.push(best);
        }
      } else if (sigRuns.length === 1 && y >= Math.floor(h * 0.66) && crossesCenter) {
        lowerHemTrunkRows.push(best);
      }
      if (y >= Math.floor(h * 0.55)) allWaistRows.push(best);
    }
  }

  const pickPct = (arr, q) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor((arr.length - 1) * q)))];
  let uTorsoL;
  let uTorsoR;

  const minTwoRunCount = lowerHemTrunkRows.length >= 8
    ? Math.max(4, Math.floor(lowerHemTrunkRows.length * 0.25))
    : 4;
  if (threeRunTrunkRows.length >= 4) {
    // Both left & right sleeves are cleanly detached -> purest trunk bounds
    const ls = threeRunTrunkRows.map((r) => r[0]).sort((a, b) => a - b);
    const rs = threeRunTrunkRows.map((r) => r[1]).sort((a, b) => a - b);
    const wideLeft = leftGaps.length >= 4 && pickPct(leftGaps.slice().sort((a, b) => a - b), 0.75) >= 0.032;
    const wideRight = rightGaps.length >= 4 && pickPct(rightGaps.slice().sort((a, b) => a - b), 0.75) >= 0.032;
    const useSpreadQuantile = wideLeft && wideRight && (w / Math.max(1, h)) >= 0.72;
    uTorsoL = pickPct(ls, useSpreadQuantile ? 0.50 : 0.60) / w;
    uTorsoR = pickPct(rs, useSpreadQuantile ? 0.50 : 0.40) / w;
  } else if (twoRunTrunkRows.length >= minTwoRunCount) {
    // Only one sleeve separated: check against lower-hem single-run rows so a merged opposite sleeve
    // or upper collar/armhole notch never pulls uTorsoL/uTorsoR and shifts center collars/buttons sideways!
    const ls = twoRunTrunkRows.map((r) => r.trunk[0]).sort((a, b) => a - b);
    const rs = twoRunTrunkRows.map((r) => r.trunk[1]).sort((a, b) => a - b);
    let xTL = pickPct(ls, 0.60);
    let xTR = pickPct(rs, 0.40);
    const rightWingCount = twoRunTrunkRows.filter((r) => r.wingOnRight).length;
    const leftWingCount = twoRunTrunkRows.length - rightWingCount;
    if (lowerHemTrunkRows.length >= 4) {
      const hemL = pickPct(lowerHemTrunkRows.map((r) => r[0]).sort((a, b) => a - b), 0.50);
      const hemR = pickPct(lowerHemTrunkRows.map((r) => r[1]).sort((a, b) => a - b), 0.50);
      if (rightWingCount > leftWingCount && hemL - xTL > w * 0.05) {
        xTL = hemL;
      } else if (leftWingCount > rightWingCount && xTR - hemR > w * 0.05) {
        xTR = hemR;
      }
      if (Math.abs((xTL + xTR) * 0.5 - (hemL + hemR) * 0.5) > w * 0.035) {
        if (xTL - hemL > w * 0.05) xTL = hemL;
        if (hemR - xTR > w * 0.05) xTR = hemR;
      }
    }
    uTorsoL = xTL / w;
    uTorsoR = xTR / w;
  } else {
    const useSepRows = separatedTrunkRows.length >= minTwoRunCount;
    const sourceRows = useSepRows
      ? separatedTrunkRows
      : (lowerHemTrunkRows.length >= 4 ? lowerHemTrunkRows : allWaistRows);
    if (sourceRows.length < 2) return null;
    const trunkLs = sourceRows.map((r) => r[0]).sort((a, b) => a - b);
    const trunkRs = sourceRows.map((r) => r[1]).sort((a, b) => a - b);
    uTorsoL = (useSepRows ? pickPct(trunkLs, 0.60) : pickPct(trunkLs, 0.50)) / w;
    uTorsoR = (useSepRows ? pickPct(trunkRs, 0.40) : pickPct(trunkRs, 0.50)) / w;
  }

  if (uTorsoR - uTorsoL < 0.22) {
    uTorsoL = Math.max(0.15, Math.min(uTorsoL, 0.36));
    uTorsoR = Math.min(0.85, Math.max(uTorsoR, 0.64));
  }
  const xSeamL = Math.round(uTorsoL * w);
  const xSeamR = Math.round(uTorsoR * w);
  const trunkWPx = Math.max(12, xSeamR - xSeamL);

  let xMin = w;
  let xMax = -1;
  for (let y = 0; y < h; y++) {
    if (rowMinX[y] >= 0 && rowMinX[y] < xMin) xMin = rowMinX[y];
    if (rowMaxX[y] > xMax) xMax = rowMaxX[y];
  }
  if (xMax <= xMin) return null;

  const hasLeftWingExt = (xSeamL - xMin) > w * 0.06;
  const hasRightWingExt = (xMax - xSeamR) > w * 0.06;
  const aspectRatio = w / Math.max(1, h);
  const hasSpreadOutWings =
    aspectRatio >= 0.92 &&
    threeRunTrunkRows.length >= 4 &&
    (xSeamL - xMin) >= w * 0.14 &&
    (xMax - xSeamR) >= w * 0.10;
  const hasMergedSleeveSide =
    !hasSpreadOutWings &&
    twoRunTrunkRows.length >= 4 &&
    threeRunTrunkRows.length < twoRunTrunkRows.length;
  const p75GapL = leftGaps.length ? pickPct(leftGaps.slice().sort((a, b) => a - b), 0.75) : 0;
  const p75GapR = rightGaps.length ? pickPct(rightGaps.slice().sort((a, b) => a - b), 0.75) : 0;
  const hasWideBothBays =
    hasSpreadOutWings ||
    (leftGaps.length >= 4 && rightGaps.length >= 4 && p75GapL >= 0.032 && p75GapR >= 0.032);
  const isShortSleeveOrSleeveless = !hasMergedSleeveSide && threeRunTrunkRows.length < 4 && lowerHemTrunkRows.length >= 8;
  const hasHangingSleeves =
    (hasLeftWingExt || hasRightWingExt) &&
    (hasMergedSleeveSide || aspectRatio < 0.72 || (!isShortSleeveOrSleeveless && !hasWideBothBays));

  // Detect true front placket / button centerline so front buttons align dead-center at x = 0.
  // Keep tight 78% cuff-avoidance inset ONLY when hanging sleeves hug/merge with the lower trunk
  // (e.g. Sherwani). On clean spread-sleeve tops/sweatshirts/tees, preserve 94% of clean trunk width
  // so bottom-corner logos, side pockets, and raglan shoulder panels stay 100% visible!
  const placket = detectFrontPlacketCenter(rgba, w, h, uTorsoL, uTorsoR);
  const uSilMid = (uTorsoL + uTorsoR) * 0.5;
  const uTorsoCenter = placket ? placket.uCenter : uSilMid;
  const rawHalfSpan = Math.min(uTorsoCenter - uTorsoL, uTorsoR - uTorsoCenter);
  const uTorsoHalf = hasHangingSleeves
    ? Math.max(0.10, Math.min(0.40, rawHalfSpan * 0.78))
    : Math.max(0.10, Math.min(0.46, rawHalfSpan * 0.94));
  const placketDetected = Boolean(placket);

  // Measure clean opaque torso vertical span (vTorsoTop .. vTorsoBot) so collars & bottom hems/logos stay unclipped
  const xCenterPx = Math.max(0, Math.min(w - 1, Math.round(uTorsoCenter * w)));
  let yTorsoTopPx = h - 1;
  let yTorsoBotPx = 0;
  const vScanL = Math.max(xSeamL, xCenterPx - Math.floor(trunkWPx * 0.22));
  const vScanR = Math.min(xSeamR, xCenterPx + Math.floor(trunkWPx * 0.22));
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let op = 0;
    for (let x = vScanL; x <= vScanR; x += 2) {
      if (rgba[(row + x) * 4 + 3] >= 160) op++;
    }
    if (op >= Math.max(2, Math.floor((vScanR - vScanL) * 0.18))) {
      if (y < yTorsoTopPx) yTorsoTopPx = y;
      if (y > yTorsoBotPx) yTorsoBotPx = y;
    }
  }
  if (yTorsoBotPx <= yTorsoTopPx) {
    yTorsoTopPx = Math.floor(h * 0.04);
    yTorsoBotPx = Math.floor(h * 0.96);
  }
  const vTorsoTop = Math.max(0.75, Math.min(0.98, 1.0 - (yTorsoTopPx + Math.max(1, h * 0.015)) / h));
  const vTorsoBot = Math.max(0.02, Math.min(0.25, 1.0 - (yTorsoBotPx - Math.max(1, h * 0.015)) / h));

  // Measure clean interior torso RGB + palette vs left & right sleeve wing RGB to detect
  // color-blocked / raglan sleeves (e.g. black raglan sleeves on a charcoal-grey sweatshirt).
  const torsoR = [], torsoG = [], torsoB = [];
  const torsoPalette = [];
  const tPadX = Math.max(3, Math.floor(trunkWPx * 0.14));
  const tPlackPad = Math.max(3, Math.floor(trunkWPx * 0.10));
  const cStepY = Math.max(1, Math.floor(h / 42));
  const cStepX = Math.max(1, Math.floor(w / 48));
  for (let y = Math.floor(h * 0.26); y < Math.floor(h * 0.84); y += cStepY) {
    const row = y * w;
    for (let x = xSeamL + tPadX; x <= xSeamR - tPadX; x += cStepX) {
      if (Math.abs(x - xCenterPx) < tPlackPad && trunkWPx >= 36) continue;
      const o = (row + x) * 4;
      if (rgba[o + 3] >= 185) {
        torsoR.push(rgba[o]); torsoG.push(rgba[o + 1]); torsoB.push(rgba[o + 2]);
      }
    }
  }
  const medArr = (arr) => {
    const s = arr.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const torsoRgb = torsoR.length >= 10
    ? [medArr(torsoR), medArr(torsoG), medArr(torsoB)]
    : null;
  let torsoBrightCnt = 0;
  for (let i = 0; i < torsoR.length; i++) {
    if (0.299 * torsoR[i] + 0.587 * torsoG[i] + 0.114 * torsoB[i] >= 175) torsoBrightCnt++;
  }
  const torsoBrightFrac = torsoR.length > 0 ? torsoBrightCnt / torsoR.length : 0;
  if (torsoR.length >= 8) {
    const pStep = Math.max(1, Math.floor(torsoR.length / 48));
    for (let i = 0; i < torsoR.length; i += pStep) {
      torsoPalette.push([torsoR[i], torsoG[i], torsoB[i]]);
    }
  }
  const distToTorsoPalette = (r, g, b) => {
    if (!torsoPalette.length) return 0;
    let best = Infinity;
    for (let i = 0; i < torsoPalette.length; i++) {
      const p = torsoPalette[i];
      const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
      if (d < best) best = d;
    }
    return best;
  };

  const sampleWingRgb = (side) => {
    const sR = [], sG = [], sB = [];
    const pad = Math.max(2, Math.floor(w * 0.015));
    const x0 = side < 0 ? xMin : Math.min(w - 1, xSeamR + pad);
    const x1 = side < 0 ? Math.max(0, xSeamL - pad) : xMax;
    if (x1 <= x0 + 2) return null;
    for (let y = Math.floor(h * 0.14); y < Math.floor(h * 0.90); y += cStepY) {
      const row = y * w;
      for (let x = x0; x <= x1; x += cStepX) {
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 185) {
          sR.push(rgba[o]); sG.push(rgba[o + 1]); sB.push(rgba[o + 2]);
        }
      }
    }
    if (sR.length < 8) return null;
    return [medArr(sR), medArr(sG), medArr(sB)];
  };
  const leftWingRgb = hasLeftWingExt ? sampleWingRgb(-1) : null;
  const rightWingRgb = hasRightWingExt ? sampleWingRgb(1) : null;
  const sleeveRgb = leftWingRgb && rightWingRgb
    ? [
        Math.round((leftWingRgb[0] + rightWingRgb[0]) * 0.5),
        Math.round((leftWingRgb[1] + rightWingRgb[1]) * 0.5),
        Math.round((leftWingRgb[2] + rightWingRgb[2]) * 0.5),
      ]
    : (leftWingRgb || rightWingRgb);
  const diffLeft = torsoRgb && leftWingRgb
    ? Math.hypot(leftWingRgb[0] - torsoRgb[0], leftWingRgb[1] - torsoRgb[1], leftWingRgb[2] - torsoRgb[2])
    : 0;
  const diffRight = torsoRgb && rightWingRgb
    ? Math.hypot(rightWingRgb[0] - torsoRgb[0], rightWingRgb[1] - torsoRgb[1], rightWingRgb[2] - torsoRgb[2])
    : 0;
  const sleeveTorsoColorDiff = Math.max(diffLeft, diffRight);
  const isColorBlockedSleeves = Boolean(torsoRgb && sleeveRgb && sleeveTorsoColorDiff >= 36);

  const interpArr = (arr, t) => {
    const idx = Math.max(0, Math.min(arr.length - 1, t * (arr.length - 1)));
    const i0 = Math.floor(idx);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const f = idx - i0;
    return arr[i0] * (1 - f) + arr[i1] * f;
  };

  const clamp01 = (val, lo, hi) => Math.max(lo, Math.min(hi, val));

  const buildWingAxisAndDetail = (side, colTrimmed, wingMedRgb) => {
    const sepArr = side < 0 ? leftSepRunsByY : rightSepRunsByY;
    const otherSepArr = side < 0 ? rightSepRunsByY : leftSepRunsByY;
    const sepRows = [];
    let otherFirstY = h, otherLastY = -1;
    for (let y = 0; y < h; y++) {
      if (sepArr[y]) sepRows.push({ y, x0: sepArr[y][0], x1: sepArr[y][1] });
      if (otherSepArr[y]) {
        if (y < otherFirstY) otherFirstY = y;
        if (y > otherLastY) otherLastY = y;
      }
    }
    const isTorsoMatchPx = (r, g, b) => {
      if (!isColorBlockedSleeves || !torsoRgb || !wingMedRgb) return false;
      const dT = Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]);
      const dW = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
      return dT < 50 && dT + 14 < dW;
    };
    const isWingClothPx = (r, g, b) => {
      if (!wingMedRgb) return false;
      const dW = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
      const dT = torsoRgb ? Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]) : 999;
      return dW < 52 && dW + 12 < dT;
    };

    const sepVertSpan = sepRows.length >= 2 ? (sepRows[sepRows.length - 1].y - sepRows[0].y) : 0;
    const otherSepVertSpan = otherLastY > otherFirstY ? (otherLastY - otherFirstY) : 0;
    const colHorizSpan = colTrimmed && colTrimmed.length >= 2
      ? Math.abs(colTrimmed[colTrimmed.length - 1].x - colTrimmed[0].x)
      : 0;
    const hasPairedLongSleeve = sepRows.length >= 4 && (otherSepVertSpan >= h * 0.14 || (isColorBlockedSleeves && sepRows[sepRows.length - 1].y >= h * 0.68));
    const useLongVerticalTrace =
      (sepRows.length >= 8 && sepVertSpan >= Math.max(h * 0.14, colHorizSpan * 0.72)) ||
      hasPairedLongSleeve ||
      (isColorBlockedSleeves && sepRows.length >= 8 && sepVertSpan >= h * 0.10);

    let rawPts = [];
    if (useLongVerticalTrace) {
      const topSliceCount = Math.max(3, Math.floor(sepRows.length * 0.25));
      const widths = sepRows.slice(0, topSliceCount).map((r) => r.x1 - r.x0 + 1).sort((a, b) => a - b);
      const refSleeveW = Math.max(6, Math.min(Math.round(w * 0.28), widths[Math.floor(widths.length / 2)]));
      const ySplit = sepRows[0].y;
      const upperRows = [];
      let yGarmentTopPx = yTorsoTopPx;
      for (let y = 0; y < h; y++) {
        if (rowMinX[y] >= 0) { yGarmentTopPx = y; break; }
      }
      const minTopY = Math.max(0, yGarmentTopPx + Math.floor(h * 0.07));
      const yWalkStop = minTopY;
      // Require a solid run of torso pixels (>= 7px) AND verify sleeve cloth does NOT reappear further
      // inward (so white stripes on navy sleeves of a white-torso raglan tee never falsely stop the walk!).
      const minTorsoRun = Math.max(7, Math.round(refSleeveW * 0.18));
      const stripeLookahead = Math.max(14, Math.round(refSleeveW * 0.48));
      const torsoInnerPad = Math.max(10, Math.round(trunkWPx * 0.20));
      for (let y = ySplit - 1; y >= yWalkStop; y--) {
        const rxMin = rowMinX[y];
        const rxMax = rowMaxX[y];
        if (rxMin < 0 || rxMax < 0) break;
        let x0, x1;
        if (side < 0) {
          x0 = rxMin;
          const xStop = isColorBlockedSleeves
            ? (xCenterPx - Math.max(8, Math.round(trunkWPx * 0.14)))
            : (xSeamL + Math.round(trunkWPx * 0.14));
          if (x0 >= xStop) break;
          if (isColorBlockedSleeves && wingMedRgb && torsoRgb) {
            const xLimit = Math.min(xCenterPx - torsoInnerPad, x0 + Math.round(refSleeveW * 1.24));
            let hitTorso = 0;
            let gapAlpha = 0;
            x1 = xLimit;
            for (let x = x0 + 3; x <= xLimit; x++) {
              const o = (y * w + x) * 4;
              if (rgba[o + 3] < 150) {
                gapAlpha++;
                if (gapAlpha >= 8) { x1 = x - gapAlpha; break; }
                continue;
              }
              gapAlpha = 0;
              if (isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
                hitTorso++;
                if (hitTorso >= minTorsoRun) {
                  let wingAhead = 0;
                  for (let lx = x + 1; lx <= Math.min(xLimit, x + stripeLookahead); lx++) {
                    const lo = (y * w + lx) * 4;
                    if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
                  }
                  if (wingAhead >= 3) {
                    hitTorso = 0;
                  } else {
                    x1 = x - minTorsoRun;
                    break;
                  }
                }
              } else {
                hitTorso = 0;
              }
            }
          } else {
            x1 = Math.min(xSeamL + Math.round(trunkWPx * 0.04), x0 + refSleeveW);
          }
        } else {
          x1 = rxMax;
          const xStop = isColorBlockedSleeves
            ? (xCenterPx + Math.max(8, Math.round(trunkWPx * 0.14)))
            : (xSeamR - Math.round(trunkWPx * 0.14));
          if (x1 <= xStop) break;
          if (isColorBlockedSleeves && wingMedRgb && torsoRgb) {
            const xLimit = Math.max(xCenterPx + torsoInnerPad, x1 - Math.round(refSleeveW * 1.24));
            let hitTorso = 0;
            let gapAlpha = 0;
            x0 = xLimit;
            for (let x = x1 - 3; x >= xLimit; x--) {
              const o = (y * w + x) * 4;
              if (rgba[o + 3] < 150) {
                gapAlpha++;
                if (gapAlpha >= 8) { x0 = x + gapAlpha; break; }
                continue;
              }
              gapAlpha = 0;
              if (isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
                hitTorso++;
                if (hitTorso >= minTorsoRun) {
                  let wingAhead = 0;
                  for (let lx = x - 1; lx >= Math.max(xLimit, x - stripeLookahead); lx--) {
                    const lo = (y * w + lx) * 4;
                    if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
                  }
                  if (wingAhead >= 3) {
                    hitTorso = 0;
                  } else {
                    x0 = x + minTorsoRun;
                    break;
                  }
                }
              } else {
                hitTorso = 0;
              }
            }
          } else {
            x0 = Math.max(xSeamR - Math.round(trunkWPx * 0.04), x1 - refSleeveW);
          }
        }
        if (x1 - x0 < Math.max(5, Math.round(refSleeveW * 0.22))) break;
        upperRows.push({ y, x0, x1 });
      }
      upperRows.reverse();
      const combined = [...upperRows, ...sepRows];
      const trimTop = Math.min(3, Math.floor(combined.length * 0.015));
      const trimBot = Math.min(Math.floor(combined.length * 0.10), Math.max(1, Math.floor(combined.length * 0.02)));
      const sliced = combined.length > trimTop + trimBot + 4 ? combined.slice(trimTop, combined.length - trimBot) : combined;
      rawPts = sliced.map((r) => ({ x: (r.x0 + r.x1) * 0.5, y: r.y }));
    } else if (colTrimmed && colTrimmed.length >= 4) {
      rawPts = colTrimmed.map((c) => ({ x: c.x, y: (c.yt + c.yb) * 0.5 }));
    }
    if (rawPts.length < 3) return { trace: null, hasDetail: false };

    // Lightly smooth raw centerline before arc-length resampling
    for (let pass = 0; pass < 2; pass++) {
      const nx = rawPts.map((p) => p.x);
      const ny = rawPts.map((p) => p.y);
      for (let i = 1; i < rawPts.length - 1; i++) {
        nx[i] = 0.25 * rawPts[i - 1].x + 0.5 * rawPts[i].x + 0.25 * rawPts[i + 1].x;
        ny[i] = 0.25 * rawPts[i - 1].y + 0.5 * rawPts[i].y + 0.25 * rawPts[i + 1].y;
      }
      for (let i = 0; i < rawPts.length; i++) {
        rawPts[i].x = nx[i];
        rawPts[i].y = ny[i];
      }
    }

    const cumLen = new Float32Array(rawPts.length);
    for (let i = 1; i < rawPts.length; i++) {
      cumLen[i] = cumLen[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].y - rawPts[i - 1].y);
    }
    const totalLen = Math.max(1, cumLen[rawPts.length - 1]);
    const samplePolyline = (sFrac) => {
      const target = clamp01(sFrac, 0, 1) * totalLen;
      let lo = 0;
      let hi = rawPts.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumLen[mid] <= target) lo = mid;
        else hi = mid;
      }
      const seg = Math.max(1e-5, cumLen[hi] - cumLen[lo]);
      const f = clamp01((target - cumLen[lo]) / seg, 0, 1);
      return {
        x: rawPts[lo].x * (1 - f) + rawPts[hi].x * f,
        y: rawPts[lo].y * (1 - f) + rawPts[hi].y * f,
      };
    };

    const SAMPLES = 33;
    const cxArr = new Float32Array(SAMPLES);
    const cyArr = new Float32Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      const pt = samplePolyline(k / (SAMPLES - 1));
      cxArr[k] = pt.x;
      cyArr[k] = pt.y;
    }

    const maxRay = Math.max(12, Math.round(Math.min(w, h) * 0.22));
    const castPerp = (sx, sy, dirX, dirY) => {
      let hitTorso = 0;
      let lastOk = 0;
      const inRaglanZone = (px) => (side < 0 ? px >= xSeamL - 6 : px <= xSeamR + 6);
      for (let step = 1; step <= maxRay; step++) {
        const px = Math.round(sx + dirX * step);
        const py = Math.round(sy + dirY * step);
        if (px < 0 || px >= w || py < 0 || py >= h) break;
        const o = (py * w + px) * 4;
        if (rgba[o + 3] < 150) break;
        if (inRaglanZone(px) && isTorsoMatchPx(rgba[o], rgba[o + 1], rgba[o + 2])) {
          hitTorso++;
          if (hitTorso >= 5) {
            let wingAhead = 0;
            for (let ls = step + 1; ls <= Math.min(maxRay, step + 10); ls++) {
              const lpx = Math.round(sx + dirX * ls);
              const lpy = Math.round(sy + dirY * ls);
              if (lpx < 0 || lpx >= w || lpy < 0 || lpy >= h) break;
              const lo = (lpy * w + lpx) * 4;
              if (rgba[lo + 3] >= 150 && isWingClothPx(rgba[lo], rgba[lo + 1], rgba[lo + 2])) wingAhead++;
            }
            if (wingAhead >= 2) {
              hitTorso = 0;
              lastOk = step;
            } else {
              break;
            }
          }
        } else {
          hitTorso = 0;
          lastOk = step;
        }
      }
      return lastOk;
    };

    const traceU = new Array(SAMPLES);
    const traceV = new Array(SAMPLES);
    const perpU = new Array(SAMPLES);
    const perpV = new Array(SAMPLES);
    const perpDirX = new Float32Array(SAMPLES);
    const perpDirY = new Float32Array(SAMPLES);
    const halfRArr = new Float32Array(SAMPLES);

    for (let k = 0; k < SAMPLES; k++) {
      const kPrev = Math.max(0, k - 1);
      const kNext = Math.min(SAMPLES - 1, k + 1);
      const dx = cxArr[kNext] - cxArr[kPrev];
      const dy = cyArr[kNext] - cyArr[kPrev];
      const dLen = Math.hypot(dx, dy) || 1;
      // Pixel perpendicular (+dy, -dx)/len maps directly to UV (-dv, +du) matching nLatRaw = (-ty, +tx, 0)
      const pX = dy / dLen;
      const pY = -dx / dLen;
      perpDirX[k] = pX;
      perpDirY[k] = pY;

      const rPos = castPerp(cxArr[k], cyArr[k], pX, pY);
      const rNeg = castPerp(cxArr[k], cyArr[k], -pX, -pY);
      const spanSum = rPos + rNeg;
      const shift = Math.max(-spanSum * 0.35, Math.min(spanSum * 0.35, (rPos - rNeg) * 0.5));
      const rcx = clamp01(cxArr[k] + pX * shift, 1, w - 2);
      const rcy = clamp01(cyArr[k] + pY * shift, 1, h - 2);
      const halfR = Math.max(1.5, spanSum * 0.5 * 0.88);
      cxArr[k] = rcx;
      cyArr[k] = rcy;
      halfRArr[k] = halfR;

      traceU[k] = clamp01(rcx / w, 0.01, 0.99);
      traceV[k] = clamp01(1.0 - rcy / h, 0.01, 0.99);
      perpU[k] = (pX * halfR) / w;
      perpV[k] = (-pY * halfR) / h;
    }

    // Light 1-pass smoothing on traceU/traceV/perpU/perpV so rings transition silkily
    const smooth1 = (arr) => {
      const copy = arr.slice();
      for (let k = 1; k < arr.length - 1; k++) {
        arr[k] = 0.25 * copy[k - 1] + 0.5 * copy[k] + 0.25 * copy[k + 1];
      }
    };
    smooth1(traceU);
    smooth1(traceV);
    smooth1(perpU);
    smooth1(perpV);

    // Generalized high-contrast sleeve detail/stripe detector across 65 dense stations along the wing:
    // catches upper-arm/bicep/forearm white stripes, varsity bands, contrasting cuffs, and sleeve badges,
    // while returning false for uniform all-over jacquard/plaid/brocade shared with the torso!
    let hasDetail = false;
    let detailOnlyAtCuff = false;
    if (wingMedRgb) {
      const wingMedLum = 0.299 * wingMedRgb[0] + 0.587 * wingMedRgb[1] + 0.114 * wingMedRgb[2];
      const wingMedChroma = Math.max(wingMedRgb[0], wingMedRgb[1], wingMedRgb[2]) - Math.min(wingMedRgb[0], wingMedRgb[1], wingMedRgb[2]);
      const DETAIL_STATIONS = 65;
      let hitStations = 0;
      let upperMidHitStations = 0;
      let coreHitStations = 0;
      let totalChecked = 0;
      let totalDetailPx = 0;
      for (let st = 2; st <= DETAIL_STATIONS - 3; st++) {
        const sFrac = st / (DETAIL_STATIONS - 1);
        const uC = interpArr(traceU, sFrac);
        const vC = interpArr(traceV, sFrac);
        const pu = interpArr(perpU, sFrac);
        const pv = interpArr(perpV, sFrac);
        let stHits = 0;
        let stCoreHits = 0;
        let stValid = 0;
        for (let m = -4; m <= 4; m++) {
          const sf = m * 0.20; // -0.80 .. +0.80 inside opaque inset sleeve cross-section
          const sx = Math.round(clamp01(uC + sf * pu, 0, 1) * (w - 1));
          const sy = Math.round(clamp01(1.0 - (vC + sf * pv), 0, 1) * (h - 1));
          const o = (sy * w + sx) * 4;
          if (rgba[o + 3] < 175) continue;
          const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
          stValid++;
          totalChecked++;
          const dWing = Math.hypot(r - wingMedRgb[0], g - wingMedRgb[1], b - wingMedRgb[2]);
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lumDiff = Math.abs(lum - wingMedLum);
          const chromaDiff = Math.abs(chroma - wingMedChroma);
          if (dWing >= 68 && (lumDiff >= 48 || chromaDiff >= 55)) {
            if (isColorBlockedSleeves || distToTorsoPalette(r, g, b) >= 52) {
              stHits++;
              if (Math.abs(m) <= 2) stCoreHits++;
              totalDetailPx++;
            }
          }
        }
        if (stValid >= 3 && stHits / stValid >= 0.22) {
          hitStations++;
          if (stCoreHits >= 1) coreHitStations++;
          if (sFrac <= 0.80) upperMidHitStations++;
        }
      }
      const stationFrac = hitStations / Math.max(1, DETAIL_STATIONS - 4);
      const detailAreaFrac = totalChecked > 0 ? totalDetailPx / totalChecked : 0;
      hasDetail =
        hitStations >= 2 &&
        coreHitStations >= 1 &&
        stationFrac <= 0.60 &&
        detailAreaFrac >= 0.012 &&
        detailAreaFrac <= 0.48;
      detailOnlyAtCuff = hasDetail && upperMidHitStations === 0;
    }

    return {
      trace: { u: traceU, v: traceV, perpU, perpV },
      hasDetail,
      detailOnlyAtCuff,
    };
  };

  const traceWing = (xStart, xEnd, step, side, wingMedRgb) => {
    const cols = [];
    for (let x = xStart; step > 0 ? x <= xEnd : x >= xEnd; x += step) {
      let yt = -1;
      for (let y = 0; y < h; y++) {
        if (rgba[(y * w + x) * 4 + 3] >= 150) {
          yt = y;
          break;
        }
      }
      if (yt < 0) continue;
      let yb = yt;
      const maxSearchY = Math.min(h - 1, Math.floor(h * 0.94));
      for (let yy = yt + 1; yy <= maxSearchY; yy++) {
        if (rgba[(yy * w + x) * 4 + 3] >= 150) {
          yb = yy;
        } else if (yy + 1 <= maxSearchY && rgba[((yy + 1) * w + x) * 4 + 3] >= 150) {
          continue;
        } else if (yy - yb > 3) {
          break;
        }
      }
      if (yb - yt >= 4) cols.push({ x, yt, yb, sp: yb - yt });
    }
    if (cols.length < 6) {
      const axisOnly = buildWingAxisAndDetail(side, null, wingMedRgb);
      if (!axisOnly.trace) return null;
      return {
        u: axisOnly.trace.u,
        vTop: axisOnly.trace.v,
        vBot: axisOnly.trace.v,
        vBandTop: axisOnly.trace.v,
        vBandBot: axisOnly.trace.v,
        hasBand: false,
        hasDetail: axisOnly.hasDetail,
        wingRgb: wingMedRgb,
        trace: axisOnly.trace,
      };
    }

    let bodySpan = 0;
    for (let i = Math.max(2, Math.floor(cols.length / 3)); i < cols.length; i++) {
      if (cols[i].sp > bodySpan) bodySpan = cols[i].sp;
    }
    if (bodySpan < 6) return null;
    let endIdx = cols.length - 1;
    while (endIdx > Math.floor(cols.length / 2) && cols[endIdx].sp < 0.45 * bodySpan) {
      endIdx--;
    }
    if (cols.length > 12) {
      endIdx = Math.max(Math.floor(cols.length / 2), endIdx - Math.max(3, Math.floor(cols.length * 0.05)));
    }
    const trimmed = cols.slice(0, endIdx + 1);
    if (trimmed.length < 4) return null;

    const uArr = trimmed.map((c) => c.x / w);
    const rawTop = trimmed.map((c) => c.yt);
    const smoothTop = rawTop.slice();
    for (let pass = 0; pass < 2; pass++) {
      const next = smoothTop.slice();
      for (let i = 1; i < smoothTop.length - 1; i++) {
        next[i] = 0.25 * smoothTop[i - 1] + 0.5 * smoothTop[i] + 0.25 * smoothTop[i + 1];
      }
      for (let i = 0; i < smoothTop.length; i++) smoothTop[i] = next[i];
    }
    const vTopArr = smoothTop.map((yt) => 1.0 - yt / h);
    const vBotArr = trimmed.map((c) => Math.min(1.0 - c.yt / h - 0.01, 1.0 - (c.yb - 2.5) / h));
    const spans = vTopArr.map((t, i) => t - vBotArr[i]);
    const mid = Math.floor(spans.length / 2);
    if (spans.length > 6) {
      const slope = Math.max(0.001, Math.min(0.015, (spans[mid] - spans[spans.length - 2]) / Math.max(1, spans.length - 2 - mid)));
      for (let i = mid - 1; i >= 0; i--) {
        const expMax = spans[i + 1] + slope * 1.4;
        if (spans[i] > expMax) {
          spans[i] = expMax;
          vBotArr[i] = vTopArr[i] - expMax;
        }
      }
    }

    // Measure pixel-constant light top-shoulder stripe band offsets so narrow multi-stripes stay razor-sharp
    // from shoulder all the way to cuff without tapering or mirror-doubling across the top ridge.
    const topOffs = [];
    const botOffs = [];
    let firstBandIdx = -1;
    for (let i = Math.floor(trimmed.length * 0.06); i < trimmed.length; i++) {
      const { x, yt, yb, sp } = trimmed[i];
      const hi = Math.min(yb, yt + Math.max(14, Math.floor(0.42 * sp)));
      let firstHit = -1;
      let lastHit = -1;
      for (let k = 1; k <= hi - yt; k++) {
        if (lumAt(x, yt + k) >= 175) {
          if (firstHit < 0) firstHit = k;
          lastHit = k;
        }
      }
      if (firstHit >= 0) {
        if (firstBandIdx < 0) firstBandIdx = i;
        topOffs.push(Math.max(1, firstHit - 2));
        botOffs.push(lastHit + 3);
      }
    }
    let vBandTopArr = vTopArr.slice();
    let vBandBotArr = vTopArr.slice();
    let hasBand = false;
    let bandStartFrac = 0;
    // Bright top-ridge shoulder stripes belong to solid dark garments (e.g. Adidas 3-stripe tees);
    // do not falsely trigger on bright all-over patterned plaid/floral motifs shared across the torso!
    if (torsoBrightFrac < 0.08 && topOffs.length >= Math.max(3, Math.floor(trimmed.length / 4))) {
      hasBand = true;
      if (firstBandIdx > 0 && trimmed.length > 1) {
        bandStartFrac = Math.min(0.32, (firstBandIdx + 1) / (trimmed.length - 1));
      }
      topOffs.sort((a, b) => a - b);
      botOffs.sort((a, b) => a - b);
      const medTopV = topOffs[Math.floor(topOffs.length / 2)] / h;
      const medBotV = botOffs[Math.floor(botOffs.length / 2)] / h;
      vBandTopArr = vTopArr.map((vt, i) => Math.max(vBotArr[i] + 0.01, vt - medTopV));
      vBandBotArr = vTopArr.map((vt, i) => Math.max(vBotArr[i] + 0.005, Math.min(vBandTopArr[i] - 0.005, vt - medBotV)));
    }

    const SAMPLES = 33;
    const u = new Array(SAMPLES);
    const vTop = new Array(SAMPLES);
    const vBot = new Array(SAMPLES);
    const vBandTop = new Array(SAMPLES);
    const vBandBot = new Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      const t = k / (SAMPLES - 1);
      u[k] = interpArr(uArr, t);
      vTop[k] = interpArr(vTopArr, t);
      vBot[k] = interpArr(vBotArr, t);
      vBandTop[k] = interpArr(vBandTopArr, t);
      vBandBot[k] = interpArr(vBandBotArr, t);
    }

    const axisRes = buildWingAxisAndDetail(side, trimmed, wingMedRgb);
    return {
      u,
      vTop,
      vBot,
      vBandTop,
      vBandBot,
      hasBand,
      bandStartFrac,
      hasDetail: axisRes.hasDetail,
      detailOnlyAtCuff: axisRes.detailOnlyAtCuff,
      wingRgb: wingMedRgb,
      trace: axisRes.trace,
    };
  };

  const left = hasLeftWingExt ? traceWing(xSeamL, xMin, -1, -1, leftWingRgb) : null;
  const right = hasRightWingExt ? traceWing(xSeamR, xMax, 1, 1, rightWingRgb) : null;
  // Ignore unilateral wrist-tip cuff cutout artifacts (e.g. Sherwani right-cuff tag) when the opposite wing is clean
  const unilateralCuffArtifact =
    Boolean(left?.hasDetail !== right?.hasDetail) &&
    ((left?.hasDetail && left?.detailOnlyAtCuff) || (right?.hasDetail && right?.detailOnlyAtCuff));
  const hasSleeveDetail = !unilateralCuffArtifact && Boolean(left?.hasDetail || right?.hasDetail);

  // Detect 2D flat-lay neck-hole / brand-tag end (`vCleanYokeTop`) so collared shirt torso chest UVs
  // exclude dark cutout interior shadows, and extract symmetric contrast collar tipping/buttons info.
  let vCleanYokeTop = Math.min(vTorsoTop, 0.845);
  let collarInfo = null;
  if (torsoRgb) {
    const tLum = 0.299 * torsoRgb[0] + 0.587 * torsoRgb[1] + 0.114 * torsoRgb[2];
    const yokeScanL = Math.max(0, xCenterPx - Math.floor(trunkWPx * 0.22));
    const yokeScanR = Math.min(w - 1, xCenterPx + Math.floor(trunkWPx * 0.22));
    const yScanMax = Math.min(h - 1, Math.floor(h * 0.24));
    let yHoleEnd = yTorsoTopPx;
    const tipR = [], tipG = [], tipB = [];
    let tipL = 0, tipRCount = 0, wingChecked = 0;

    for (let y = yTorsoTopPx; y <= yScanMax; y++) {
      const row = y * w;
      let holeOrShadowHits = 0;
      for (let x = yokeScanL; x <= yokeScanR; x += 2) {
        const o = (row + x) * 4;
        const a = rgba[o + 3];
        const inCenterHole = Math.abs(x - xCenterPx) <= Math.max(4, Math.floor(trunkWPx * 0.14));
        if (a < 150) {
          if (inCenterHole) holeOrShadowHits += 2;
          continue;
        }
        const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        const dPal = distToTorsoPalette(r, g, b);
        if (dPal >= 40) {
          holeOrShadowHits++;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const distFromCtr = Math.abs(x - xCenterPx);
          if (
            y >= yTorsoTopPx + Math.floor(h * 0.08) &&
            y <= Math.floor(h * 0.20) &&
            distFromCtr >= Math.floor(trunkWPx * 0.15) &&
            distFromCtr <= Math.floor(trunkWPx * 0.34) &&
            Math.abs(lum - tLum) >= 72 &&
            dPal >= 78
          ) {
            tipR.push(r); tipG.push(g); tipB.push(b);
            if (x < xCenterPx) tipL++;
            else tipRCount++;
          }
        }
        if (Math.abs(x - xCenterPx) >= Math.floor(trunkWPx * 0.08)) wingChecked++;
      }
      if (holeOrShadowHits >= 2) yHoleEnd = y;
    }

    if (yHoleEnd > yTorsoTopPx + 2) {
      vCleanYokeTop = Math.max(0.75, Math.min(0.845, 1.0 - (yHoleEnd + Math.max(4, Math.round(h * 0.015))) / h));
    }

    const tipFrac = wingChecked > 0 ? tipR.length / wingChecked : 0;
    const hasTipping =
      tipL >= 4 &&
      tipRCount >= 4 &&
      tipFrac >= 0.015 &&
      tipFrac <= 0.34;
    collarInfo = {
      hasTipping,
      stripeRgb: hasTipping ? [medArr(tipR), medArr(tipG), medArr(tipB)] : null,
    };
  }

  if (!left && !right && !placketDetected && (uTorsoR - uTorsoL) > 0.88) return null;

  // Detect protruding hood dome & contrasting hood-interior / neck-tag cavity (`vHoodCollarTop`)
  // so 3D front chest UVs start cleanly at the neckline/collar seam without projecting the rear hood onto the chest.
  const hoodScanMaxY = Math.min(h - 1, Math.floor(h * 0.56));
  const rawSpanU = new Float64Array(hoodScanMaxY + 1);
  for (let y = 0; y <= hoodScanMaxY; y++) {
    if (rowMinX[y] >= 0 && rowMaxX[y] > rowMinX[y]) {
      rawSpanU[y] = (rowMaxX[y] - rowMinX[y]) / Math.max(1, w - 1);
    }
  }
  const spanU = new Float64Array(hoodScanMaxY + 1);
  for (let y = 0; y <= hoodScanMaxY; y++) {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, y - 2); k <= Math.min(hoodScanMaxY, y + 2); k++) {
      if (rawSpanU[k] > 0) {
        sum += rawSpanU[k];
        cnt++;
      }
    }
    spanU[y] = cnt > 0 ? sum / cnt : 0;
  }
  const bodySpans = [];
  for (let y = Math.floor(h * 0.30); y <= Math.min(hoodScanMaxY, Math.floor(h * 0.54)); y++) {
    if (spanU[y] > 0.15) bodySpans.push(spanU[y]);
  }
  bodySpans.sort((a, b) => a - b);
  const bodySpanU = bodySpans.length > 0 ? bodySpans[Math.floor(bodySpans.length * 0.75)] : 0.85;
  const hoodTopSpans = [];
  for (let y = Math.floor(h * 0.03); y <= Math.min(hoodScanMaxY, Math.floor(h * 0.12)); y++) {
    if (spanU[y] > 0.02) hoodTopSpans.push(spanU[y]);
  }
  hoodTopSpans.sort((a, b) => a - b);
  const hoodTopSpanU = hoodTopSpans.length > 0 ? hoodTopSpans[Math.floor(hoodTopSpans.length * 0.5)] : 0;

  let hasProtrudingHood = false;
  let yCollarCut = yTorsoTopPx;
  if (hoodTopSpanU > 0.05 && hoodTopSpanU < bodySpanU * 0.68) {
    const flareTarget = hoodTopSpanU + 0.35 * (bodySpanU - hoodTopSpanU);
    let yFlare = -1;
    for (let y = Math.floor(h * 0.08); y <= Math.min(hoodScanMaxY, Math.floor(h * 0.44)); y++) {
      if (spanU[y] >= flareTarget) {
        yFlare = y;
        break;
      }
    }
    if (yFlare >= 0) {
      let minHoodSpanU = hoodTopSpanU;
      for (let y = Math.floor(h * 0.04); y <= yFlare; y++) {
        if (spanU[y] > 0.05 && spanU[y] < minHoodSpanU) {
          minHoodSpanU = spanU[y];
        }
      }
      const cutThreshold = minHoodSpanU + 0.16 * (bodySpanU - minHoodSpanU);
      let yCutRaw = Math.round(h * 0.20);
      for (let y = yFlare; y >= Math.floor(h * 0.08); y--) {
        if (spanU[y] > 0 && spanU[y] <= cutThreshold) {
          yCutRaw = y;
          break;
        }
      }
      yCollarCut = Math.max(Math.round(h * 0.14), Math.min(Math.round(h * 0.36), yCutRaw));
      hasProtrudingHood = true;
    }
  }

  if (torsoRgb) {
    // Build clean mid/lower-chest palette strictly below any hood opening (y >= 44% H)
    // so upper hood interior pixels never pollute the torso reference colors.
    const chestPalette = [];
    const chY0 = Math.floor(h * 0.44);
    const chY1 = Math.floor(h * 0.84);
    for (let y = chY0; y < chY1; y += Math.max(1, Math.floor((chY1 - chY0) / 14))) {
      const row = y * w;
      for (let x = xSeamL + tPadX; x <= xSeamR - tPadX; x += Math.max(1, Math.floor(trunkWPx / 12))) {
        if (Math.abs(x - xCenterPx) < tPlackPad && trunkWPx >= 36) continue;
        const o = (row + x) * 4;
        if (rgba[o + 3] >= 185) {
          chestPalette.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
        }
      }
    }
    const distToChest = (r, g, b) => {
      if (!chestPalette.length) {
        return Math.hypot(r - torsoRgb[0], g - torsoRgb[1], b - torsoRgb[2]);
      }
      let best = Infinity;
      for (let i = 0; i < chestPalette.length; i++) {
        const p = chestPalette[i];
        const d = Math.hypot(r - p[0], g - p[1], b - p[2]);
        if (d < best) best = d;
      }
      return best;
    };

    const cavL = Math.max(0, xCenterPx - Math.floor(trunkWPx * 0.16));
    const cavR = Math.min(w - 1, xCenterPx + Math.floor(trunkWPx * 0.16));
    const cavMaxY = Math.min(h - 1, Math.floor(h * 0.42));
    const cavStartY = Math.max(0, Math.min(cavMaxY, hasProtrudingHood ? yCollarCut : yTorsoTopPx));
    let yInteriorEnd = -1;
    let cleanStreak = 0;
    for (let y = cavStartY; y <= cavMaxY; y++) {
      const row = y * w;
      let samples = 0;
      let contrastOrTrans = 0;
      for (let x = cavL; x <= cavR; x += Math.max(1, Math.floor((cavR - cavL) / 18))) {
        const o = (row + x) * 4;
        samples++;
        if (rgba[o + 3] < 150 || distToChest(rgba[o], rgba[o + 1], rgba[o + 2]) >= 45) {
          contrastOrTrans++;
        }
      }
      if (samples >= 3 && contrastOrTrans / samples >= 0.40) {
        yInteriorEnd = y;
        cleanStreak = 0;
      } else if (samples >= 3) {
        cleanStreak++;
        if (cleanStreak >= 5 && yInteriorEnd >= 0) break;
      }
    }
    if (
      yInteriorEnd >= 0 &&
      (hasProtrudingHood ? yInteriorEnd > yCollarCut : yInteriorEnd >= Math.floor(h * 0.14))
    ) {
      yCollarCut = Math.min(Math.round(h * 0.42), yInteriorEnd);
      hasProtrudingHood = true;
    }
  }

  const vHoodCollarTop = hasProtrudingHood
    ? Math.max(0.56, Math.min(0.86, 1.0 - (yCollarCut + Math.max(2, Math.round(h * 0.015))) / h))
    : null;

  return {
    uTorsoL,
    uTorsoR,
    uTorsoCenter,
    uTorsoHalf,
    vTorsoTop,
    vTorsoBot,
    vCleanYokeTop,
    vHoodCollarTop,
    hasProtrudingHood,
    collarInfo,
    placketDetected,
    hasHangingSleeves,
    isColorBlockedSleeves,
    hasSleeveDetail,
    torsoRgb,
    sleeveRgb,
    sleeveTorsoColorDiff,
    left,
    right,
  };
}

/**
 * Remaps short-sleeve arm UVs on canonical planar top_tshirt GLBs onto detected 2D sleeve wings
 * using an anatomical sleeve-axis polar coordinate (theta around the arm ridge), preserving chest/torso UVs.
 */
export function remapTopTshirtSleeveUvs(posAttr, uvAttr, layout, geo = null) {
  if (!posAttr || !uvAttr || !layout) return false;
  const count = posAttr.count;
  if (count < 20) return false;

  let yMin = Infinity;
  let yMax = -Infinity;
  let maxAbsX = 0;
  for (let i = 0; i < count; i++) {
    const x = Math.abs(posAttr.getX(i));
    const y = posAttr.getY(i);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
    if (x > maxAbsX) maxAbsX = x;
  }
  const heightY = Math.max(1e-4, yMax - yMin);
  const yMid = yMin + 0.48 * heightY;
  const ribLo = yMin + 0.30 * heightY;
  const ribHi = yMin + 0.50 * heightY;
  const ribXs = [];
  for (let i = 0; i < count; i++) {
    const y = posAttr.getY(i);
    if (y >= ribLo && y <= ribHi) ribXs.push(Math.abs(posAttr.getX(i)));
  }
  ribXs.sort((a, b) => a - b);
  const xTorsoHalf = ribXs.length ? ribXs[Math.floor(ribXs.length * 0.98)] : 0.18;
  const xArmStart = Math.min(0.188, Math.max(0.145, Math.min(xTorsoHalf * 0.94, maxAbsX * 0.49)));

  const interpTable = (arr, s) => {
    const idx = Math.max(0, Math.min(arr.length - 1, s * (arr.length - 1)));
    const i0 = Math.floor(idx);
    const i1 = Math.min(arr.length - 1, i0 + 1);
    const f = idx - i0;
    return arr[i0] * (1 - f) + arr[i1] * f;
  };

  const linearFit = (xs, ys) => {
    const n = xs.length;
    if (n < 2) return [0, ys[0] || 0];
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += xs[i]; sy += ys[i]; sxx += xs[i] * xs[i]; sxy += xs[i] * ys[i];
    }
    const denom = n * sxx - sx * sx;
    if (Math.abs(denom) < 1e-8) return [0, sy / n];
    const m = (n * sxy - sx * sy) / denom;
    return [m, (sy - m * sx) / n];
  };

  const vSide = new Int8Array(count);
  const vSc = new Float32Array(count);
  const vWb = new Float32Array(count);
  const vTheta = new Float32Array(count);
  const wingsBySign = { [-1]: layout.left, [1]: layout.right };

  const armMeta = geo?.userData?.armscyeMeta;
  const scanStart = 0;
  const scanEnd = Number.isFinite(armMeta?.sleeveEndVertCount)
    ? Math.max(0, Math.min(count, armMeta.sleeveEndVertCount))
    : count;

  let modified = false;
  for (const [sign, wing] of [[-1, layout.left], [1, layout.right]]) {
    if (!wing) continue;
    let innerMinY = Infinity, innerMaxY = -Infinity, innerCnt = 0;
    let tipMaxX = -Infinity;
    const armIndices = [];
    for (let i = scanStart; i < scanEnd; i++) {
      const sx = posAttr.getX(i) * sign;
      const y = posAttr.getY(i);
      if (sx > xArmStart && y > yMid) {
        armIndices.push(i);
        if (sx > tipMaxX) tipMaxX = sx;
        if (sx < xArmStart + 0.035) {
          if (y < innerMinY) innerMinY = y;
          if (y > innerMaxY) innerMaxY = y;
          innerCnt++;
        }
      }
    }
    if (armIndices.length < 10 || innerCnt === 0) continue;
    let outerMinY = Infinity, outerMaxY = -Infinity, outerCnt = 0;
    for (const i of armIndices) {
      const sx = posAttr.getX(i) * sign;
      if (sx > tipMaxX - 0.025) {
        const y = posAttr.getY(i);
        if (y < outerMinY) outerMinY = y;
        if (y > outerMaxY) outerMaxY = y;
        outerCnt++;
      }
    }
    if (outerCnt === 0) continue;

    const p0x = sign * (xArmStart + 0.008);
    const p0y = 0.5 * (innerMinY + innerMaxY);
    const p1x = sign * (tipMaxX - 0.008);
    const p1y = 0.5 * (outerMinY + outerMaxY);
    const ax = p1x - p0x;
    const ay = p1y - p0y;
    const axisLen = Math.max(1e-4, Math.hypot(ax, ay));
    const ux = ax / axisLen;
    const uy = ay / axisLen;
    const nx = sign > 0 ? -uy : uy;
    const ny = sign > 0 ? ux : -ux;

    const fitS = [];
    const fitP = [];
    const fitZ = [];
    const armFloorY = innerMinY - 0.035;
    for (let i = scanStart; i < scanEnd; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      if (x * sign <= xArmStart * 0.92 || y < armFloorY) continue;
      const dx = x - p0x;
      const dy = y - p0y;
      const sc = Math.max(0, Math.min(1, (dx * ux + dy * uy) / axisLen));
      fitS.push(sc);
      fitP.push(dx * nx + dy * ny);
      fitZ.push(posAttr.getZ(i));
    }
    const [pcSlope, pcIntercept] = linearFit(fitS, fitP);
    const [zcSlope, zcIntercept] = linearFit(fitS, fitZ);

    const effArmRoot = armMeta ? Math.min(xArmStart * 0.92, 0.145) : xArmStart * 0.92;
    for (let i = scanStart; i < scanEnd; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const sx = x * sign;
      if (sx <= effArmRoot || y < armFloorY) continue;
      const dx = x - p0x;
      const dy = y - p0y;
      const s = (dx * ux + dy * uy) / axisLen;
      if (s < -0.04 || s > 1.25) continue;
      const wb = Math.max(0, Math.min(1, (sx - effArmRoot) / (xArmStart * 0.16)));
      if (wb <= 0.001) continue;
      const sc = Math.max(0, Math.min(1, s));
      const pc = pcSlope * sc + pcIntercept;
      const zc = zcSlope * sc + zcIntercept;
      const dp = (dx * nx + dy * ny) - pc;
      const dz = z - zc;
      vSide[i] = sign;
      vSc[i] = sc;
      vWb[i] = wb;
      vTheta[i] = Math.atan2(dz, dp);
      modified = true;
    }
  }

  if (!modified) return false;

  const THETA_BAND = 0.52;
  const computeUv = (i, forceSeamBack = false) => {
    const sign = vSide[i];
    const wing = wingsBySign[sign];
    const sc = vSc[i];
    const uNew = interpTable(wing.u, sc);
    const vt = interpTable(wing.vTop, sc);
    const vb = interpTable(wing.vBot, sc);
    let vNew;
    if (wing.hasBand && wing.vBandTop && wing.vBandBot) {
      const bt = interpTable(wing.vBandTop, sc);
      const bb = interpTable(wing.vBandBot, sc);
      const th = vTheta[i];
      if (forceSeamBack) {
        vNew = Math.min(vt, bt + 0.004);
      } else if (Math.abs(th) <= THETA_BAND) {
        const f = (th + THETA_BAND) / (2.0 * THETA_BAND);
        vNew = bt * (1.0 - f) + bb * f;
      } else if (th > THETA_BAND) {
        const f = (th - THETA_BAND) / (Math.PI - THETA_BAND);
        vNew = bb * (1.0 - f) + vb * f;
      } else {
        const backTop = Math.max(vb + 0.01, bb - 0.025);
        const f = (-THETA_BAND - th) / (Math.PI - THETA_BAND);
        vNew = backTop * (1.0 - f) + vb * f;
      }
    } else {
      const rho = Math.min(0.985, Math.abs(vTheta[i]) / Math.PI);
      vNew = vt * (1.0 - rho) + vb * rho;
    }
    const wb = vWb[i];
    return [
      uvAttr.getX(i) * (1.0 - wb) + uNew * wb,
      uvAttr.getY(i) * (1.0 - wb) + vNew * wb,
    ];
  };

  const origUvs = [];
  for (let i = 0; i < count; i++) {
    if (vSide[i] !== 0) {
      const [nu, nv] = computeUv(i, false);
      origUvs.push({ i, nu, nv });
    }
  }

  // Split any indexed arm triangle straddling the rear -THETA_BAND seam so rear triangles stay clean solid
  if (geo && geo.index) {
    const idxArr = geo.index.array;
    const seamClones = new Map();
    const extraIndices = [];
    for (let t = 0; t < idxArr.length; t += 3) {
      const i0 = idxArr[t], i1 = idxArr[t + 1], i2 = idxArr[t + 2];
      const tri = [i0, i1, i2];
      const hasBandArm = tri.some((k) => vSide[k] !== 0 && wingsBySign[vSide[k]]?.hasBand);
      if (!hasBandArm) continue;
      const hasBack = tri.some((k) => vSide[k] !== 0 && vTheta[k] < -THETA_BAND);
      const hasFront = tri.some((k) => vSide[k] !== 0 && vTheta[k] >= -THETA_BAND);
      if (hasBack && hasFront) {
        for (let m = 0; m < 3; m++) {
          const vi = tri[m];
          if (vSide[vi] !== 0 && vTheta[vi] < -THETA_BAND) {
            if (!seamClones.has(vi)) {
              const newIdx = count + seamClones.size;
              const [su, sv] = computeUv(vi, true);
              seamClones.set(vi, { vi, newIdx, su, sv });
            }
            extraIndices.push({ posInIdx: t + m, newIdx: seamClones.get(vi).newIdx });
          }
        }
      }
    }
    if (seamClones.size > 0) {
      const normAttr = geo.attributes.normal;
      const dwAttr = geo.attributes.deformWeight;
      const lapelAttr = geo.attributes.aLapelProfile;
      const clothArcAttr = geo.attributes.aClothArc;
      const totalCount = count + seamClones.size;
      const newPos = new Float32Array(totalCount * 3);
      newPos.set(posAttr.array.subarray(0, count * 3));
      const newUv = new Float32Array(totalCount * 2);
      newUv.set(uvAttr.array.subarray(0, count * 2));
      const newNorm = normAttr ? new Float32Array(totalCount * 3) : null;
      if (newNorm) newNorm.set(normAttr.array.subarray(0, count * 3));
      const newDw = dwAttr ? new Float32Array(totalCount) : null;
      if (newDw) newDw.set(dwAttr.array.subarray(0, count));
      const newLapel = lapelAttr ? new Float32Array(totalCount * 4) : null;
      if (newLapel) newLapel.set(lapelAttr.array.subarray(0, count * 4));
      const newClothArc = clothArcAttr ? new Float32Array(totalCount * 2) : null;
      if (newClothArc) newClothArc.set(clothArcAttr.array.subarray(0, count * 2));
      for (const item of seamClones.values()) {
        newPos[item.newIdx * 3] = posAttr.getX(item.vi);
        newPos[item.newIdx * 3 + 1] = posAttr.getY(item.vi);
        newPos[item.newIdx * 3 + 2] = posAttr.getZ(item.vi);
        newUv[item.newIdx * 2] = item.su;
        newUv[item.newIdx * 2 + 1] = item.sv;
        if (newNorm) {
          newNorm[item.newIdx * 3] = normAttr.getX(item.vi);
          newNorm[item.newIdx * 3 + 1] = normAttr.getY(item.vi);
          newNorm[item.newIdx * 3 + 2] = normAttr.getZ(item.vi);
        }
        if (newDw) {
          newDw[item.newIdx] = dwAttr.getX(item.vi);
        }
        if (newLapel) {
          newLapel[item.newIdx * 4] = lapelAttr.getX(item.vi);
          newLapel[item.newIdx * 4 + 1] = lapelAttr.getY(item.vi);
          newLapel[item.newIdx * 4 + 2] = lapelAttr.getZ(item.vi);
          newLapel[item.newIdx * 4 + 3] = lapelAttr.getW(item.vi);
        }
        if (newClothArc) {
          newClothArc[item.newIdx * 2] = clothArcAttr.getX(item.vi);
          newClothArc[item.newIdx * 2 + 1] = clothArcAttr.getY(item.vi);
        }
      }
      for (const { i, nu, nv } of origUvs) {
        newUv[i * 2] = nu;
        newUv[i * 2 + 1] = nv;
      }
      const nextIdxArr = new (idxArr.constructor)(idxArr.length);
      nextIdxArr.set(idxArr);
      for (const upd of extraIndices) nextIdxArr[upd.posInIdx] = upd.newIdx;
      geo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
      if (newNorm) geo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
      if (newDw) geo.setAttribute('deformWeight', new THREE.BufferAttribute(newDw, 1));
      if (newLapel) geo.setAttribute('aLapelProfile', new THREE.BufferAttribute(newLapel, 4));
      if (newClothArc) geo.setAttribute('aClothArc', new THREE.BufferAttribute(newClothArc, 2));
      geo.setIndex(new THREE.BufferAttribute(nextIdxArr, 1));
      geo.userData = {
        ...(geo.userData || {}),
        extraArmVertRange: { start: count, end: totalCount },
      };
      return true;
    }
  }

  for (const { i, nu, nv } of origUvs) {
    uvAttr.setXY(i, nu, nv);
  }
  uvAttr.needsUpdate = true;
  return true;
}

/**
 * Fills transparent canvas margins with clean edge fabric (sampling 2px inside seam)
 * and smoothly bridges interior underarm gaps. NEVER mirrors interior graphics!
 */
export function fillTransparentCanvasMargins(canvas, dominantColor = '#FFFFFF', patterned = false, fabricTile = null, options = {}) {
  if (!canvas || typeof document === 'undefined') return;
  try {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, W, H);
    const px = imgData.data;

    const hexColor = (dominantColor || '#CBD5E1').replace('#', '');
    const domR = parseInt(hexColor.substring(0, 2), 16) || 200;
    const domG = parseInt(hexColor.substring(2, 4), 16) || 200;
    const domB = parseInt(hexColor.substring(4, 6), 16) || 200;
    const domLum = 0.299 * domR + 0.587 * domG + 0.114 * domB;
    const isColorBlockedSleeves = Boolean(options?.isColorBlockedSleeves);
    const preserveNeckKeyhole = options?.preserveNeckKeyhole !== false;
    // Never bleed torso fabricTile into outer margins next to contrasting color-blocked sleeves
    const useTileFill = Boolean(
      !isColorBlockedSleeves &&
      fabricTile &&
      fabricTile.data &&
      fabricTile.width >= 8 &&
      fabricTile.height >= 8 &&
      (patterned || fabricTile.isPatterned)
    );
    const tileData = useTileFill ? fabricTile.data : null;
    const tileW = useTileFill ? fabricTile.width : 0;
    const tileH = useTileFill ? fabricTile.height : 0;

    const ALPHA_ON = 120;
    const sampleCleanClothWindow = (row, xStart, xEnd) => {
      const a = Math.max(0, Math.min(xStart, xEnd));
      const b = Math.min(W - 1, Math.max(xStart, xEnd));
      if (isColorBlockedSleeves) {
        // On color-blocked garments (e.g. white torso + navy sleeves, or grey torso + black sleeves),
        // filter bright neutral studio fringe relative to LOCAL window cloth tone rather than blended domLum!
        let minLum = 255;
        const winPx = [];
        for (let sx = a; sx <= b; sx++) {
          const o = row + sx * 4;
          if (px[o + 3] < ALPHA_ON) continue;
          const r = px[o], g = px[o + 1], bl = px[o + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
          if (lum < minLum) minLum = lum;
          winPx.push([r, g, bl, lum, Math.max(r, g, bl) - Math.min(r, g, bl)]);
        }
        if (winPx.length > 0) {
          let sR = 0, sG = 0, sB = 0, sN = 0;
          for (const [r, g, bl, lum, ch] of winPx) {
            if (minLum < 95 && lum > minLum + 105 && ch <= 32) continue;
            sR += r; sG += g; sB += bl; sN++;
          }
          if (sN > 0) return [sR / sN, sG / sN, sB / sN];
          return [winPx[0][0], winPx[0][1], winPx[0][2]];
        }
        return [domR, domG, domB];
      }
      let sR = 0, sG = 0, sB = 0, sN = 0;
      for (let sx = a; sx <= b; sx++) {
        const o = row + sx * 4;
        if (px[o + 3] < ALPHA_ON) continue;
        const r = px[o], g = px[o + 1], bl = px[o + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
        const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
        if (!patterned && domLum < 165) {
          const lumCutoff = domLum < 95 ? Math.max(105, domLum + 42) : Math.max(160, domLum + 35);
          if (lum > lumCutoff && (ch <= 48 || Math.hypot(r - domR, g - domG, b - domB) > 75)) {
            continue;
          }
        } else if (domLum < 120 && lum > domLum + 95 && ch <= 34) {
          // Reject isolated bright neutral white cuff/tag/stripe artifacts on dark patterned outer borders
          continue;
        }
        sR += r; sG += g; sB += bl; sN++;
      }
      if (sN > 0) return [sR / sN, sG / sN, sB / sN];
      return [domR, domG, domB];
    };
    // Only strip 1-2px semi-transparent (< 175) white/light-gray studio anti-aliasing fringe adjacent
    // to transparent background. Never touch opaque (>= 175) logos, sleeve stripes, trims, or piping!
    if (domLum < 165) {
      for (let pass = 0; pass < 2; pass++) {
        const toClear = [];
        for (let cy = 0; cy < H; cy++) {
          const row = cy * W;
          for (let cx = 0; cx < W; cx++) {
            const p = row + cx;
            const o = p * 4;
            const alpha = px[o + 3];
            if (alpha < ALPHA_ON || alpha >= 175) continue;
            const nearTrans =
              cx <= 1 || cx >= W - 2 || cy <= 1 || cy >= H - 2 ||
              px[(p - 1) * 4 + 3] < ALPHA_ON ||
              px[(p + 1) * 4 + 3] < ALPHA_ON ||
              px[(p - W) * 4 + 3] < ALPHA_ON ||
              px[(p + W) * 4 + 3] < ALPHA_ON;
            if (!nearTrans) continue;
            const r = px[o], g = px[o + 1], b = px[o + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const ch = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum > domLum + 45 && ch <= 32) {
              toClear.push(o + 3);
            }
          }
        }
        if (toClear.length === 0) break;
        for (let k = 0; k < toClear.length; k++) px[toClear[k]] = 0;
      }
    }
    for (let cy = 0; cy < H; cy++) {
      const row = cy * W * 4;
      let left = -1;
      let right = -1;
      for (let cx = 0; cx < W; cx++) {
        if (px[row + cx * 4 + 3] >= ALPHA_ON) {
          if (left < 0) left = cx;
          right = cx;
        }
      }
      if (left >= 0 && right >= left) {
        const edgeDepth = domLum < 120 ? 7 : 5;
        const leftSample = Math.min(right, left + edgeDepth);
        const rightSample = Math.max(left, right - edgeDepth);
        const [lR, lG, lB] = sampleCleanClothWindow(row, Math.min(right, left + 3), Math.min(right, leftSample + 5));
        const [rR, rG, rB] = sampleCleanClothWindow(row, Math.max(left, rightSample - 5), Math.max(left, right - 3));

        for (let cx = 0; cx < W; cx++) {
          const o = row + cx * 4;
          if (px[o + 3] < ALPHA_ON) {
            if (cx < left || cx > right) {
              if (useTileFill) {
                const to = ((cy % tileH) * tileW + (cx % tileW)) * 4;
                px[o] = tileData[to];
                px[o + 1] = tileData[to + 1];
                px[o + 2] = tileData[to + 2];
                px[o + 3] = 255;
              } else {
                const baseCol = cx < left ? [lR, lG, lB] : [rR, rG, rB];
                const noise = (((cx * 13 + cy * 7) % 3) - 1) * (domLum < 95 ? 0.5 : 1);
                px[o] = Math.max(0, Math.min(255, Math.round(baseCol[0] + noise)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseCol[1] + noise)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseCol[2] + noise)));
                px[o + 3] = 255;
              }
            } else {
              let gL = cx - 1;
              while (gL > left && px[row + gL * 4 + 3] < ALPHA_ON) gL--;
              let gR = cx + 1;
              while (gR < right && px[row + gR * 4 + 3] < ALPHA_ON) gR++;
              const gapWidth = gR - gL - 1;
              const isNeckKeyhole =
                preserveNeckKeyhole &&
                cy < H * 0.28 &&
                gapWidth >= Math.max(6, Math.floor(W * 0.06)) &&
                gL >= W * 0.25 &&
                gR <= W * 0.75;
              if (isNeckKeyhole) {
                px[o + 3] = 0;
              } else if (useTileFill) {
                const to = ((cy % tileH) * tileW + (cx % tileW)) * 4;
                px[o] = tileData[to];
                px[o + 1] = tileData[to + 1];
                px[o + 2] = tileData[to + 2];
                px[o + 3] = 255;
              } else {
                const winL1 = Math.max(left, gL - 2);
                const winL0 = Math.max(left, winL1 - Math.min(10, Math.max(5, Math.floor(gapWidth * 0.16))));
                const winR0 = Math.min(right, gR + 2);
                const winR1 = Math.min(right, winR0 + Math.min(10, Math.max(5, Math.floor(gapWidth * 0.16))));
                const tGap = (cx - gL) / Math.max(1, gR - gL);

                const [colLR, colLG, colLB] = sampleCleanClothWindow(row, winL0, winL1);
                const [colRR, colRG, colRB] = sampleCleanClothWindow(row, winR0, winR1);

                const baseR = colLR * (1 - tGap) + colRR * tGap;
                const baseG = colLG * (1 - tGap) + colRG * tGap;
                const baseB = colLB * (1 - tGap) + colRB * tGap;

                // Subtle deterministic cloth grain (never alternate cx%2 sL/sR columns which creates dot/stripe moire)
                const grainNoise = (((cx * 17 + cy * 31) % 5) - 2) * (domLum < 95 ? 0.45 : 0.75);

                px[o] = Math.max(0, Math.min(255, Math.round(baseR + grainNoise)));
                px[o + 1] = Math.max(0, Math.min(255, Math.round(baseG + grainNoise)));
                px[o + 2] = Math.max(0, Math.min(255, Math.round(baseB + grainNoise)));
                px[o + 3] = 255;
              }
            }
          }
        }
      } else {
        for (let cx = 0; cx < W; cx++) {
          const o = row + cx * 4;
          px[o] = domR;
          px[o + 1] = domG;
          px[o + 2] = domB;
          px[o + 3] = 255;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch (err) {
    console.warn('fillTransparentCanvasMargins failed:', err);
  }
}

export function buildBackTexture({ frontCanvas, backCanvas, dominantColor = '#FFFFFF', backSynthOptions = {}, fabricTile = null, topUvLayout = null }) {
  if (!frontCanvas || typeof document === 'undefined') return null;
  const W = frontCanvas.width;
  const H = frontCanvas.height;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d', { willReadFrequently: true });

  if (backCanvas) {
    // When a verified back photograph is available from the item group, render the back
    // photograph directly onto the back sheet so its authentic neckline/keyhole and pattern
    // are preserved without front-photo bleed-through.
    ctx.drawImage(backCanvas, 0, 0, W, H);
  } else {
    // Synthesize back fabric excluding front-only graphics, prints, pockets, zippers, and buttons
    const cleanBackCanvas = synthesizeBackFabricCanvas(frontCanvas, dominantColor, {
      ...backSynthOptions,
      fabricTile,
      topUvLayout,
    });
    ctx.drawImage(cleanBackCanvas, 0, 0);
  }
  // Fill transparent margins AND interior front neckline V-voids on the back canvas
  // so V-neck blazers/cardigans/tops render a continuous solid back with zero neck hole!
  fillTransparentCanvasMargins(
    out,
    dominantColor,
    Boolean(backSynthOptions?.preserveSurface || fabricTile?.isPatterned),
    fabricTile,
    {
      isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
      preserveNeckKeyhole: false,
    }
  );

  const tex = new THREE.CanvasTexture(out);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pure RGBA synthesizer for closed footwear (sneakers & loafers) photographed from overhead
 * (top-down pair or single shoe) plus optional multi-POV side-view photo:
 *  1) Produces a 1024x512 continuous cosine-unwrapped upper atlas (left shoe in u=[0.015..0.485],
 *     right shoe in u=[0.515..0.985], v=[0.02..0.98] from heel=0 to toe=1) that un-foreshortens
 *     outer lateral & inner medial flanks so side logos (e.g. Lotto double-lozenge, Nike Swoosh),
 *     mudguards, and heel counters stay crisp and upright with zero V-chevron warp and zero
 *     dark/grey insole cavity bleed onto quarters or heel counter.
 *  2) Produces a dedicated 256x256 cavity-free tongue texture sampled strictly ahead of the
 *     detected ankle opening lip so dark/grey footbed insoles can never render onto the tongue.
 */
export function synthesizeShoeSurfaceBuffers({
  rgbaData,
  width,
  height,
  shoeLayout,
  dominantColor = '#e2e4e8',
  sideViewRgba = null,
  sideViewWidth = 0,
  sideViewHeight = 0,
  sideViewLayout = null,
  backViewRgba = null,
  backViewWidth = 0,
  backViewHeight = 0,
  backViewLayout = null,
} = {}) {
  if (!rgbaData || !width || !height || !shoeLayout) return null;
  const mode = shoeLayout.mode || 'top';
  if (mode === 'side') return null;

  const clampVal = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerpVal = (a, b, t) => a + (b - a) * t;
  const smooth01 = (e0, e1, x) => {
    const t = clampVal((x - e0) / (e1 - e0 || 1), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
  const chromaOf = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
  const rgbDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const parseHex = (hex, fb = [226, 228, 232]) => {
    if (typeof hex !== 'string') return fb;
    const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : fb;
  };

  const domRGB = parseHex(dominantColor, [226, 228, 232]);

  // Detect alpha cutout vs opaque white studio backdrop.
  let sampleCnt = 0;
  let transpCnt = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      sampleCnt++;
      if (rgbaData[(y * width + x) * 4 + 3] < 128) transpCnt++;
    }
  }
  const hasAlphaCutout = sampleCnt > 0 && transpCnt / sampleCnt >= 0.02;
  const isFg = (buf, w, x, y, alphaCut, minAlpha = 45) => {
    if (x < 0 || x >= w) return false;
    const o = (y * w + x) * 4;
    const a = buf[o + 3];
    if (a <= minAlpha) return false;
    if (alphaCut) return true;
    return !(buf[o] > 242 && buf[o + 1] > 242 && buf[o + 2] > 242);
  };

  const sampleBilinear = (buf, w, h, fx, fy, fb, alphaCut = true) => {
    const cx = clampVal(fx, 0, w - 1);
    const cy = clampVal(fy, 0, h - 1);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(w - 1, x0 + 1);
    const y1 = Math.min(h - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;

    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sw = 0;
    const pts = [
      [x0, y0, (1 - tx) * (1 - ty)],
      [x1, y0, tx * (1 - ty)],
      [x0, y1, (1 - tx) * ty],
      [x1, y1, tx * ty],
    ];
    for (let i = 0; i < 4; i++) {
      const px = pts[i][0];
      const py = pts[i][1];
      const wt = pts[i][2];
      if (wt <= 0) continue;
      if (isFg(buf, w, px, py, alphaCut, 45)) {
        const o = (py * w + px) * 4;
        const aw = wt * (buf[o + 3] / 255);
        sr += buf[o] * aw;
        sg += buf[o + 1] * aw;
        sb += buf[o + 2] * aw;
        sw += aw;
      }
    }
    if (sw > 1e-4) {
      return [sr / sw, sg / sw, sb / sw];
    }
    return fb;
  };

  // Resolve pixel bounding box for a layout box entry.
  const resolvePixelBox = (bx) => {
    if (bx?.pixelBox && Number.isFinite(bx.pixelBox.px0) && bx.pixelBox.px1 > bx.pixelBox.px0) {
      const pb = bx.pixelBox;
      const px0 = clampVal(Math.floor(pb.px0), 0, width - 2);
      const px1 = clampVal(Math.ceil(pb.px1), px0 + 1, width - 1);
      const py0 = clampVal(Math.floor(pb.py0), 0, height - 2);
      const py1 = clampVal(Math.ceil(pb.py1), py0 + 1, height - 1);
      return { px0, px1, py0, py1, bw: px1 - px0 + 1, bh: py1 - py0 + 1 };
    }
    const u0 = bx?.u0 ?? 0.02;
    const u1 = bx?.u1 ?? 0.98;
    const v0 = bx?.v0 ?? 0.02;
    const v1 = bx?.v1 ?? 0.98;
    const px0 = clampVal(Math.floor(u0 * width), 0, width - 2);
    const px1 = clampVal(Math.ceil(u1 * width) - 1, px0 + 1, width - 1);
    const py0 = clampVal(Math.floor((1 - v1) * height), 0, height - 2);
    const py1 = clampVal(Math.ceil((1 - v0) * height) - 1, py0 + 1, height - 1);
    return { px0, px1, py0, py1, bw: px1 - px0 + 1, bh: py1 - py0 + 1 };
  };

  // Resolve left-foot (side=+1) and right-foot (side=-1) boxes matching footwearBuilder3D contract.
  const isPair = mode === 'pair' && Array.isArray(shoeLayout.boxes) && shoeLayout.boxes.length >= 2;
  const primaryBox = isPair
    ? shoeLayout.boxes[Number.isInteger(shoeLayout.heroBoxIndex) ? shoeLayout.heroBoxIndex : 0]
    : (shoeLayout.box || { u0: 0.04, u1: 0.96, v0: 0.04, v1: 0.96, toeUp: Boolean(shoeLayout.toeUp) });

  const getBoxForSide = (side) => {
    if (isPair) {
      const b0 = shoeLayout.boxes[0];
      const b1 = shoeLayout.boxes[1];
      const tUp = Boolean(b1?.toeUp ?? b0?.toeUp ?? shoeLayout.toeUp);
      if (Number.isInteger(shoeLayout.heroBoxIndex) && shoeLayout.boxes[shoeLayout.heroBoxIndex]) {
        const hero = shoeLayout.boxes[shoeLayout.heroBoxIndex];
        const heroSide = shoeLayout.heroBoxIndex === 0 ? (tUp ? 1 : -1) : (tUp ? -1 : 1);
        return { box: { ...hero, toeUp: hero.toeUp ?? tUp }, mirrorX: side !== heroSide };
      }
      // toeUp===false (toes down): boxes[0] -> side=-1 (right shoe), boxes[1] -> side=+1 (left shoe)
      // toeUp===true  (toes up):   boxes[1] -> side=-1 (right shoe), boxes[0] -> side=+1 (left shoe)
      const picked = tUp ? (side > 0 ? b0 : b1) : (side > 0 ? b1 : b0);
      return { box: { ...picked, toeUp: picked?.toeUp ?? tUp }, mirrorX: false };
    }
    const tUp = Boolean(primaryBox?.toeUp ?? shoeLayout.toeUp);
    const latEdge = primaryBox?.lateralEdge || shoeLayout.lateralEdge || 'left';
    // Ensure single-shoe lateral edge sits on outer flank of each foot (side=-1 outer=uLocal 0; side=+1 outer=uLocal 1).
    const baseOuterIsLeft = tUp ? (latEdge === 'right') : (latEdge !== 'right');
    const wantOuterLeft = side < 0;
    return {
      box: { ...primaryBox, toeUp: tUp },
      mirrorX: baseOuterIsLeft !== wantOuterLeft,
    };
  };

  // Optional multi-POV real side-view & back-view helpers (declare before analyzeBoxForUnwrap so heel fallback can read side heel color).
  const hasRealSidePhoto = Boolean(
    sideViewRgba && sideViewWidth >= 16 && sideViewHeight >= 16 && sideViewLayout?.mode === 'side'
  );
  let sideViewBox = null;
  let sideViewAlphaCut = true;
  let sideBotY = null;
  let sideTopY = null;
  let sideFrontRefH = 0;
  let sideHeelOuterRGB = null;
  if (hasRealSidePhoto) {
    let sc = 0;
    let tc = 0;
    for (let y = 0; y < sideViewHeight; y += 2) {
      for (let x = 0; x < sideViewWidth; x += 2) {
        sc++;
        if (sideViewRgba[(y * sideViewWidth + x) * 4 + 3] < 128) tc++;
      }
    }
    sideViewAlphaCut = sc > 0 && tc / sc >= 0.02;
    const sb = sideViewLayout.box || { u0: 0.02, u1: 0.98, v0: 0.02, v1: 0.98 };
    const sbPx0 = clampVal(Math.floor(sb.u0 * sideViewWidth), 0, sideViewWidth - 2);
    const sbPx1 = clampVal(Math.ceil(sb.u1 * sideViewWidth) - 1, sbPx0 + 1, sideViewWidth - 1);
    const sbPy0 = clampVal(Math.floor((1 - sb.v1) * sideViewHeight), 0, sideViewHeight - 2);
    const sbPy1 = clampVal(Math.ceil((1 - sb.v0) * sideViewHeight) - 1, sbPy0 + 1, sideViewHeight - 1);
    const sbW = sbPx1 - sbPx0 + 1;
    const sbH = sbPy1 - sbPy0 + 1;
    sideBotY = new Float32Array(sbW);
    sideTopY = new Float32Array(sbW);
    const sbValid = new Uint8Array(sbW);
    for (let dx = 0; dx < sbW; dx++) {
      const sx = sbPx0 + dx;
      let tY = -1;
      let bY = -1;
      for (let y = sbPy0; y <= sbPy1; y++) {
        if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 120)) { tY = y; break; }
      }
      if (tY < 0) {
        for (let y = sbPy0; y <= sbPy1; y++) {
          if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 45)) { tY = y; break; }
        }
      }
      if (tY >= 0) {
        for (let y = sbPy1; y >= tY; y--) {
          if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 120)) { bY = y; break; }
        }
        if (bY < tY) {
          for (let y = sbPy1; y >= tY; y--) {
            if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 45)) { bY = y; break; }
          }
        }
      }
      if (tY >= 0 && bY > tY) {
        sbValid[dx] = 1;
        sideTopY[dx] = tY;
        sideBotY[dx] = bY;
      }
    }
    let firstValidCol = -1;
    let lastValidCol = -1;
    for (let dx = 0; dx < sbW; dx++) {
      if (sbValid[dx]) {
        if (firstValidCol < 0) firstValidCol = dx;
        lastValidCol = dx;
      }
    }
    if (firstValidCol < 0) {
      for (let dx = 0; dx < sbW; dx++) { sideTopY[dx] = sbPy0; sideBotY[dx] = sbPy1; }
    } else {
      for (let dx = 0; dx < firstValidCol; dx++) { sideTopY[dx] = sideTopY[firstValidCol]; sideBotY[dx] = sideBotY[firstValidCol]; }
      for (let dx = lastValidCol + 1; dx < sbW; dx++) { sideTopY[dx] = sideTopY[lastValidCol]; sideBotY[dx] = sideBotY[lastValidCol]; }
      for (let dx = firstValidCol + 1; dx < lastValidCol; dx++) {
        if (!sbValid[dx]) { sideTopY[dx] = sideTopY[dx - 1]; sideBotY[dx] = sideBotY[dx - 1]; }
      }
    }
    for (let pass = 0; pass < 5; pass++) {
      const cT = sideTopY.slice();
      const cB = sideBotY.slice();
      for (let dx = 1; dx < sbW - 1; dx++) {
        sideTopY[dx] = cT[dx - 1] * 0.25 + cT[dx] * 0.5 + cT[dx + 1] * 0.25;
        sideBotY[dx] = cB[dx - 1] * 0.25 + cB[dx] * 0.5 + cB[dx + 1] * 0.25;
      }
    }
    sideFrontRefH = Math.min(sbH, sbW / 2.15);
    const sideUpperBotY = new Float32Array(sbW);
    for (let dx = 0; dx < sbW; dx++) {
      const bY = sideBotY[dx];
      const tY = sideTopY[dx];
      const distFromToe = (sideViewLayout.toeLeft !== false)
        ? (dx / Math.max(1, sbW - 1))
        : (1 - dx / Math.max(1, sbW - 1));
      const baseSoleCut = sideFrontRefH * (0.17 + 0.07 * smooth01(0.60, 0.95, distFromToe));
      let upperLumSum = 0;
      let upperLumCnt = 0;
      const uYStart = clampVal(Math.round(bY - 0.55 * sideFrontRefH), sbPy0, sbPy1);
      const uYEnd = clampVal(Math.round(bY - 0.30 * sideFrontRefH), sbPy0, sbPy1);
      const sx = sbPx0 + dx;
      for (let y = Math.min(uYStart, uYEnd); y <= Math.max(uYStart, uYEnd); y++) {
        if (isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 100)) {
          const o = (y * sideViewWidth + sx) * 4;
          upperLumSum += lumOf(sideViewRgba[o], sideViewRgba[o + 1], sideViewRgba[o + 2]);
          upperLumCnt++;
        }
      }
      let colUpperBot = bY - baseSoleCut;
      if (upperLumCnt > 0) {
        const upperLum = upperLumSum / upperLumCnt;
        if (upperLum < 125) {
          const minSoleY = clampVal(Math.round(bY - 0.34 * sideFrontRefH), Math.round(tY) + 4, Math.round(bY));
          let soleTopY = Math.round(colUpperBot);
          let startedSole = false;
          for (let y = Math.round(bY); y >= minSoleY; y--) {
            if (!isFg(sideViewRgba, sideViewWidth, sx, y, sideViewAlphaCut, 60)) continue;
            const o = (y * sideViewWidth + sx) * 4;
            const r = sideViewRgba[o];
            const g = sideViewRgba[o + 1];
            const b = sideViewRgba[o + 2];
            const lum = lumOf(r, g, b);
            const ch = chromaOf(r, g, b);
            if (lum > upperLum + 45 && lum > 142 && ch < 34) {
              startedSole = true;
              soleTopY = y;
            } else if (startedSole) {
              break;
            }
          }
          if (startedSole) {
            colUpperBot = Math.min(colUpperBot, soleTopY - 2);
          }
        }
      }
      sideUpperBotY[dx] = clampVal(colUpperBot, tY + 4, Math.max(tY + 4, bY - 4));
    }
    for (let pass = 0; pass < 3; pass++) {
      const cUB = sideUpperBotY.slice();
      for (let dx = 1; dx < sbW - 1; dx++) {
        sideUpperBotY[dx] = clampVal(
          cUB[dx - 1] * 0.25 + cUB[dx] * 0.5 + cUB[dx + 1] * 0.25,
          sideTopY[dx] + 4,
          Math.max(sideTopY[dx] + 4, sideBotY[dx] - 4)
        );
      }
    }
    sideViewBox = {
      px0: sbPx0,
      px1: sbPx1,
      py0: sbPy0,
      py1: sbPy1,
      w: sbW,
      h: sbH,
      toeLeft: sideViewLayout.toeLeft !== false,
      upperBotY: sideUpperBotY,
    };

    // Sample clean outer heel counter color from the rear end of the side view (skips bottom sole and background shoe)
    const sideHeelPool = [];
    for (const vHeel of [0.05, 0.08, 0.12]) {
      const alongH = sideViewBox.toeLeft ? (1 - vHeel) : vHeel;
      const sfx = lerpVal(sideViewBox.px0, sideViewBox.px1, clampVal(alongH * 0.94 + 0.03, 0.02, 0.98));
      const dxH = clampVal(Math.round(sfx) - sideViewBox.px0, 0, sbW - 1);
      const bY = sideBotY[dxH];
      const tY = sideTopY[dxH];
      const uBot = bY - sideFrontRefH * 0.20;
      const uTop = Math.max(tY + 1, bY - Math.min(bY - tY, sideFrontRefH * 0.92));
      for (const tH of [0.30, 0.45, 0.60, 0.72]) {
        const sfy = lerpVal(uBot, uTop, tH);
        if (isFg(sideViewRgba, sideViewWidth, Math.round(sfx), Math.round(sfy), sideViewAlphaCut, 80)) {
          const c = sampleBilinear(sideViewRgba, sideViewWidth, sideViewHeight, sfx, sfy, domRGB, sideViewAlphaCut);
          sideHeelPool.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
        }
      }
    }
    if (sideHeelPool.length >= 4) {
      sideHeelPool.sort((a, b) => a.lum - b.lum);
      sideHeelOuterRGB = sideHeelPool[Math.floor(sideHeelPool.length * 0.5)].rgb;
    }
  }

  // Optional real back-view photo preparation (separates paired left/right standing heels and skips rubber soles).
  const hasRealBackPhoto = Boolean(backViewRgba && backViewWidth >= 16 && backViewHeight >= 16);
  let backViewAlphaCut = true;
  const backHeelCache = new Map();
  const analyzeBackHeelBox = (side) => {
    if (!hasRealBackPhoto) return null;
    if (backHeelCache.has(side)) return backHeelCache.get(side);
    let bs = 0;
    let bt = 0;
    for (let y = 0; y < backViewHeight; y += 2) {
      for (let x = 0; x < backViewWidth; x += 2) {
        bs++;
        if (backViewRgba[(y * backViewWidth + x) * 4 + 3] < 128) bt++;
      }
    }
    backViewAlphaCut = bs > 0 && bt / bs >= 0.02;
    let bx = null;
    if (backViewLayout?.mode === 'pair' && Array.isArray(backViewLayout.boxes) && backViewLayout.boxes.length >= 2) {
      bx = side > 0 ? backViewLayout.boxes[0] : backViewLayout.boxes[1];
    } else if (backViewLayout?.box) {
      bx = backViewLayout.box;
    }
    const px0 = bx?.pixelBox ? clampVal(Math.floor(bx.pixelBox.px0), 0, backViewWidth - 2) : clampVal(Math.floor((bx?.u0 ?? 0.04) * backViewWidth), 0, backViewWidth - 2);
    const px1 = bx?.pixelBox ? clampVal(Math.ceil(bx.pixelBox.px1), px0 + 1, backViewWidth - 1) : clampVal(Math.ceil((bx?.u1 ?? 0.96) * backViewWidth) - 1, px0 + 1, backViewWidth - 1);
    const py0 = bx?.pixelBox ? clampVal(Math.floor(bx.pixelBox.py0), 0, backViewHeight - 2) : clampVal(Math.floor((1 - (bx?.v1 ?? 0.96)) * backViewHeight), 0, backViewHeight - 2);
    const py1 = bx?.pixelBox ? clampVal(Math.ceil(bx.pixelBox.py1), py0 + 1, backViewHeight - 1) : clampVal(Math.ceil((1 - (bx?.v0 ?? 0.04)) * backViewHeight) - 1, py0 + 1, backViewHeight - 1);
    const bh = py1 - py0 + 1;
    const rowL = new Float32Array(bh);
    const rowR = new Float32Array(bh);
    const rValid = new Uint8Array(bh);
    for (let dy = 0; dy < bh; dy++) {
      const y = py0 + dy;
      let lx = -1;
      let rx = -1;
      for (let x = px0; x <= px1; x++) {
        if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 120)) { lx = x; break; }
      }
      if (lx < 0) {
        for (let x = px0; x <= px1; x++) {
          if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 45)) { lx = x; break; }
        }
      }
      if (lx >= 0) {
        for (let x = px1; x >= lx; x--) {
          if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 120)) { rx = x; break; }
        }
        if (rx < lx) {
          for (let x = px1; x >= lx; x--) {
            if (isFg(backViewRgba, backViewWidth, x, y, backViewAlphaCut, 45)) { rx = x; break; }
          }
        }
      }
      if (lx >= 0 && rx > lx + 2) {
        rValid[dy] = 1;
        rowL[dy] = lx;
        rowR[dy] = rx;
      }
    }
    let firstV = -1;
    let lastV = -1;
    for (let dy = 0; dy < bh; dy++) {
      if (rValid[dy]) { if (firstV < 0) firstV = dy; lastV = dy; }
    }
    if (firstV < 0) {
      for (let dy = 0; dy < bh; dy++) { rowL[dy] = px0; rowR[dy] = px1; }
    } else {
      for (let dy = 0; dy < firstV; dy++) { rowL[dy] = rowL[firstV]; rowR[dy] = rowR[firstV]; }
      for (let dy = lastV + 1; dy < bh; dy++) { rowL[dy] = rowL[lastV]; rowR[dy] = rowR[lastV]; }
      for (let dy = firstV + 1; dy < lastV; dy++) {
        if (!rValid[dy]) { rowL[dy] = rowL[dy - 1]; rowR[dy] = rowR[dy - 1]; }
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      const cL = rowL.slice();
      const cR = rowR.slice();
      for (let dy = 1; dy < bh - 1; dy++) {
        rowL[dy] = cL[dy - 1] * 0.25 + cL[dy] * 0.5 + cL[dy + 1] * 0.25;
        rowR[dy] = cR[dy - 1] * 0.25 + cR[dy] * 0.5 + cR[dy + 1] * 0.25;
      }
    }
    // Detect white/bright rubber sole band at bottom of standing heel so back projection starts cleanly above midsole
    const sampleBackRowLum = (dy) => {
      const i = clampVal(Math.round(dy), 0, bh - 1);
      const y = py0 + i;
      const xL = rowL[i];
      const xR = rowR[i];
      let sum = 0;
      let cnt = 0;
      for (let j = 0; j <= 4; j++) {
        const fx = lerpVal(xL, xR, lerpVal(0.28, 0.72, j / 4));
        const c = sampleBilinear(backViewRgba, backViewWidth, backViewHeight, fx, y, domRGB, backViewAlphaCut);
        sum += lumOf(c[0], c[1], c[2]);
        cnt++;
      }
      return cnt ? sum / cnt : 140;
    };
    let upperLumSum = 0;
    let upperCnt = 0;
    for (let dy = Math.floor(bh * 0.25); dy <= Math.floor(bh * 0.55); dy += 2) {
      upperLumSum += sampleBackRowLum(dy);
      upperCnt++;
    }
    const upperBackLum = upperCnt ? upperLumSum / upperCnt : 120;
    let soleCutFrac = 0.24;
    if (upperBackLum < 130) {
      let detectedSoleFrac = soleCutFrac;
      for (let dy = bh - 2; dy >= Math.floor(bh * 0.64); dy--) {
        const rl = sampleBackRowLum(dy);
        if (rl <= upperBackLum + 42) {
          detectedSoleFrac = clampVal((bh - 1 - dy) / Math.max(1, bh), 0.16, 0.36);
          break;
        }
      }
      soleCutFrac = detectedSoleFrac;
    }
    const upperBotY = Math.max(py0 + 4, (py1 - bh * soleCutFrac) - 2);
    const upperTopY = py0 + Math.max(2, bh * 0.06);
    const out = { px0, px1, py0, py1, bh, rowL, rowR, upperBotY, upperTopY };
    backHeelCache.set(side, out);
    return out;
  };

  // Analyze per-box row spans, diagonal overlap split guard, optional 3/4 principal-axis deskew, adaptive midsole-rim trim, cavity mask, and clean heel/tongue colors.
  const analyzeBoxForUnwrap = (bx) => {
    const pb = resolvePixelBox(bx);
    const toeUp = Boolean(bx?.toeUp ?? shoeLayout.toeUp);
    const diagSplit = bx?.diagSplit || null;
    const inDiagHalf = (px, py) => {
      if (!diagSplit) return true;
      const seamX = diagSplit.uSeam + diagSplit.slope * (py - diagSplit.midY);
      return ((px - seamX) * diagSplit.keepSide) >= -1;
    };
    const bh = pb.bh;
    const bw = pb.bw;

    // Estimate 2nd-moment principal axis angle of oblique 3/4 front shoes (e.g. diagonal catalog pair)
    let mCnt = 0;
    let sumX = 0;
    let sumY = 0;
    for (let y = pb.py0; y <= pb.py1; y += 2) {
      for (let x = pb.px0; x <= pb.px1; x += 2) {
        if (inDiagHalf(x, y) && isFg(rgbaData, width, x, y, hasAlphaCutout, 120)) {
          sumX += x;
          sumY += y;
          mCnt++;
        }
      }
    }
    const centX = mCnt > 0 ? sumX / mCnt : (pb.px0 + pb.px1) * 0.5;
    const centY = mCnt > 0 ? sumY / mCnt : (pb.py0 + pb.py1) * 0.5;
    let mxx = 0;
    let myy = 0;
    let mxy = 0;
    if (mCnt >= 20) {
      for (let y = pb.py0; y <= pb.py1; y += 2) {
        for (let x = pb.px0; x <= pb.px1; x += 2) {
          if (inDiagHalf(x, y) && isFg(rgbaData, width, x, y, hasAlphaCutout, 120)) {
            const dx = x - centX;
            const dy = y - centY;
            mxx += dx * dx;
            myy += dy * dy;
            mxy += dx * dy;
          }
        }
      }
      mxx /= mCnt;
      myy /= mCnt;
      mxy /= mCnt;
    }
    const tiltRad = mCnt >= 20 ? 0.5 * Math.atan2(-2 * mxy, myy - mxx) : 0;
    const enableDeskew = mCnt >= 20 && myy > mxx && Math.abs(tiltRad) >= 0.14 && Math.abs(tiltRad) <= 0.72;
    const deskewAngle = enableDeskew ? clampVal(tiltRad, -0.58, 0.58) : 0;
    const cosA = Math.cos(deskewAngle);
    const sinA = Math.sin(deskewAngle);
    const mapLocalToPhoto = (lx, ly) => {
      if (deskewAngle === 0) return [lx, ly];
      const dx = lx - centX;
      const dy = ly - centY;
      return [centX + dx * cosA - dy * sinA, centY + dx * sinA + dy * cosA];
    };
    const isBoxLocalFg = (lx, ly, minAlpha) => {
      const [px, py] = mapLocalToPhoto(lx, ly);
      const rx = Math.round(px);
      const ry = Math.round(py);
      if (rx < pb.px0 || rx > pb.px1 || ry < pb.py0 || ry > pb.py1) return false;
      if (!inDiagHalf(rx, ry)) return false;
      return isFg(rgbaData, width, rx, ry, hasAlphaCutout, minAlpha);
    };
    const sampleBoxXY = (lx, ly, fb = domRGB) => {
      const [px, py] = mapLocalToPhoto(lx, ly);
      const cPy = clampVal(py, pb.py0, pb.py1);
      let cPx = clampVal(px, pb.px0, pb.px1);
      if (diagSplit) {
        const seamX = diagSplit.uSeam + diagSplit.slope * (cPy - diagSplit.midY);
        if (diagSplit.keepSide > 0) cPx = Math.max(cPx, seamX + 1);
        else cPx = Math.min(cPx, seamX - 1);
        cPx = clampVal(cPx, pb.px0, pb.px1);
      }
      return sampleBilinear(
        rgbaData,
        width,
        height,
        cPx,
        cPy,
        fb,
        hasAlphaCutout
      );
    };

    const rawL = new Float32Array(bh);
    const rawR = new Float32Array(bh);
    const innerL = new Float32Array(bh);
    const innerR = new Float32Array(bh);
    const validRow = new Uint8Array(bh);
    const scanPadX = deskewAngle === 0 ? 0 : Math.round(bh * 0.25);
    const scanMinX = pb.px0 - scanPadX;
    const scanMaxX = pb.px1 + scanPadX;

    for (let dy = 0; dy < bh; dy++) {
      const y = pb.py0 + dy;
      let lx = -1;
      let rx = -1;
      let hasLx = false;
      for (let x = scanMinX; x <= scanMaxX; x++) {
        if (isBoxLocalFg(x, y, 150)) {
          lx = x;
          hasLx = true;
          break;
        }
      }
      if (!hasLx) {
        for (let x = scanMinX; x <= scanMaxX; x++) {
          if (isBoxLocalFg(x, y, 45)) {
            lx = x;
            hasLx = true;
            break;
          }
        }
      }
      if (hasLx) {
        for (let x = scanMaxX; x >= lx; x--) {
          if (isBoxLocalFg(x, y, 150)) {
            rx = x;
            break;
          }
        }
        if (rx < lx) {
          for (let x = scanMaxX; x >= lx; x--) {
            if (isBoxLocalFg(x, y, 45)) {
              rx = x;
              break;
            }
          }
        }
      }

      if (hasLx && rx > lx + 4) {
        validRow[dy] = 1;
        rawL[dy] = lx;
        rawR[dy] = rx;
        const rowW = rx - lx + 1;
        const aaTrim = Math.min(3, Math.max(1, Math.round(rowW * 0.014)));

        // Adaptive symmetric outsole/midsole-rim trim:
        //  - Peels thin contrasting bright rubber midsole rim outside dark leather (e.g. Nike Dunk mudguard/heel)
        //  - Peels thin dark rubber outsole toe/heel bumper outside bright/light-grey upper (e.g. Lotto & 4cdc toes)
        //  - Never eats into mid-quarter side logos on white uppers.
        const sRow = toeUp ? 1 - dy / Math.max(1, bh - 1) : dy / Math.max(1, bh - 1);
        const readLocalLumCh = (sx) => {
          const [px, py] = mapLocalToPhoto(sx, y);
          const ix = clampVal(Math.round(px), pb.px0, pb.px1);
          const iy = clampVal(Math.round(py), pb.py0, pb.py1);
          const o = (iy * width + ix) * 4;
          return {
            ok: isFg(rgbaData, width, ix, iy, hasAlphaCutout, 120),
            lum: lumOf(rgbaData[o], rgbaData[o + 1], rgbaData[o + 2]),
            ch: chromaOf(rgbaData[o], rgbaData[o + 1], rgbaData[o + 2]),
          };
        };
        const trimEdge = (startX, dir) => {
          const baseX = clampVal(startX + dir * aaTrim, lx, rx);
          const outerEnd = Math.max(aaTrim + 1, Math.round(rowW * 0.045));
          const inStart = Math.round(rowW * 0.065);
          const inEnd = Math.round(rowW * 0.145);
          if (inEnd <= inStart + 1 || rowW < 24) return baseX;

          let oLum = 0;
          let oCh = 0;
          let oCnt = 0;
          for (let d = aaTrim; d <= outerEnd; d++) {
            const sx = clampVal(startX + dir * d, lx, rx);
            const pxInfo = readLocalLumCh(sx);
            if (!pxInfo.ok) continue;
            oLum += pxInfo.lum;
            oCh += pxInfo.ch;
            oCnt++;
          }
          let iLum = 0;
          let iCnt = 0;
          for (let d = inStart; d <= inEnd; d++) {
            const sx = clampVal(startX + dir * d, lx, rx);
            const pxInfo = readLocalLumCh(sx);
            if (!pxInfo.ok) continue;
            iLum += pxInfo.lum;
            iCnt++;
          }
          if (oCnt >= 2 && iCnt >= 2) {
            const avgOL = oLum / oCnt;
            const avgOC = oCh / oCnt;
            const avgIL = iLum / iCnt;
            // Case 1: bright white midsole rim outside dark leather mudguard / heel
            if (avgIL < 118 && avgOL > avgIL + 48 && avgOL > 160 && avgOC < 32) {
              const maxWalk = Math.min(14, Math.round(rowW * 0.095));
              for (let d = aaTrim; d <= maxWalk; d++) {
                const sx = clampVal(startX + dir * d, lx, rx);
                if (readLocalLumCh(sx).lum <= avgIL + 38) {
                  return sx;
                }
              }
            }
            // Case 2: dark rubber outsole toe/heel bumper rim outside white/light-grey upper (skip midfoot logos!)
            if ((sRow > 0.68 || sRow < 0.22) && avgIL > 142 && avgOL < avgIL - 40 && avgOL < 118) {
              const maxWalk = Math.min(10, Math.round(rowW * 0.075));
              for (let d = aaTrim; d <= maxWalk; d++) {
                const sx = clampVal(startX + dir * d, lx, rx);
                if (readLocalLumCh(sx).lum >= avgIL - 32) {
                  return sx;
                }
              }
            }
          }
          return baseX;
        };

        innerL[dy] = trimEdge(lx, 1);
        innerR[dy] = trimEdge(rx, -1);
        if (innerR[dy] - innerL[dy] < Math.max(6, rowW * 0.55)) {
          innerL[dy] = lx + aaTrim;
          innerR[dy] = rx - aaTrim;
        }
      }
    }

    // Fill any empty top/bottom rows from nearest valid row.
    let firstValid = -1;
    let lastValid = -1;
    for (let dy = 0; dy < bh; dy++) {
      if (validRow[dy]) {
        if (firstValid < 0) firstValid = dy;
        lastValid = dy;
      }
    }
    if (firstValid < 0) {
      for (let dy = 0; dy < bh; dy++) {
        innerL[dy] = pb.px0;
        innerR[dy] = pb.px1;
      }
    } else {
      for (let dy = 0; dy < firstValid; dy++) {
        innerL[dy] = innerL[firstValid];
        innerR[dy] = innerR[firstValid];
      }
      for (let dy = lastValid + 1; dy < bh; dy++) {
        innerL[dy] = innerL[lastValid];
        innerR[dy] = innerR[lastValid];
      }
      for (let dy = firstValid + 1; dy < lastValid; dy++) {
        if (!validRow[dy]) {
          innerL[dy] = innerL[dy - 1];
          innerR[dy] = innerR[dy - 1];
        }
      }
    }

    // Smooth span arrays across 5 passes to eliminate jagged sawtooth stairs along curved mudguards.
    for (let pass = 0; pass < 5; pass++) {
      const cL = innerL.slice();
      const cR = innerR.slice();
      for (let dy = 1; dy < bh - 1; dy++) {
        innerL[dy] = cL[dy - 1] * 0.25 + cL[dy] * 0.5 + cL[dy + 1] * 0.25;
        innerR[dy] = cR[dy - 1] * 0.25 + cR[dy] * 0.5 + cR[dy + 1] * 0.25;
      }
    }

    const sToY = (s) => (toeUp ? lerpVal(pb.py1, pb.py0, clampVal(s, 0, 1)) : lerpVal(pb.py0, pb.py1, clampVal(s, 0, 1)));
    const getSpanAtY = (fy) => {
      const dyF = clampVal(fy - pb.py0, 0, bh - 1);
      const i0 = Math.floor(dyF);
      const i1 = Math.min(bh - 1, i0 + 1);
      const t = dyF - i0;
      const xL = lerpVal(innerL[i0], innerL[i1], t);
      const xR = lerpVal(innerR[i0], innerR[i1], t);
      return [xL, Math.max(xL + 2, xR)];
    };

    // Detect vertical outsole/midsole rim trim at front toe tip & rear heel tip
    // (handles both bright white midsole tips outside dark mudguards AND dark rubber/shadow toe rims outside light/grey uppers).
    let toeTrimFrac = 0.015;
    let heelTrimFrac = 0.015;
    {
      const sampleBandLum = (s0, s1) => {
        let sum = 0;
        let cnt = 0;
        for (let k = 0; k <= 4; k++) {
          const fy = sToY(lerpVal(s0, s1, k / 4));
          const [xL, xR] = getSpanAtY(fy);
          for (let j = 0; j <= 4; j++) {
            const fx = lerpVal(xL, xR, lerpVal(0.35, 0.65, j / 4));
            const c = sampleBoxXY(fx, fy, domRGB);
            sum += lumOf(c[0], c[1], c[2]);
            cnt++;
          }
        }
        return cnt ? sum / cnt : 180;
      };
      const tipLum = sampleBandLum(0.962, 0.995);
      const mudLum = sampleBandLum(0.875, 0.935);
      // Bright midsole tip outside dark mudguard (e.g. Nike Dunk)
      if (mudLum < 118 && tipLum > mudLum + 45 && tipLum > 155) {
        for (let step = 1; step <= 14; step++) {
          const sf = 1 - step * 0.0045;
          if (sampleBandLum(sf - 0.004, sf) <= mudLum + 35) {
            toeTrimFrac = clampVal(1 - sf + 0.006, 0.018, 0.068);
            break;
          }
        }
      } else if (mudLum > 65 && tipLum < mudLum - 26) {
        // Dark rubber outsole bumper/shadow outside light/medium/gray/tan toe
        for (let step = 1; step <= 16; step++) {
          const sf = 1 - step * 0.0045;
          if (sampleBandLum(sf - 0.004, sf) >= mudLum - 18) {
            toeTrimFrac = clampVal(1 - sf + 0.018, 0.032, 0.088);
            break;
          }
        }
      }
      const heelTipLum = sampleBandLum(0.005, 0.032);
      const heelCounterLum = sampleBandLum(0.045, 0.088);
      if (heelCounterLum < 118 && heelTipLum > heelCounterLum + 48 && heelTipLum > 160) {
        heelTrimFrac = 0.032;
      } else if (heelCounterLum > 65 && heelTipLum < heelCounterLum - 26) {
        heelTrimFrac = 0.030;
      }
    }

    const cavBack = clampVal(bx?.cavityBackFrac ?? shoeLayout.cavityBackFrac ?? 0.07, 0.03, 0.20);
    const cavFront = clampVal(bx?.cavityFrontFrac ?? shoeLayout.cavityFrontFrac ?? 0.34, cavBack + 0.10, 0.46);
    const tongueBack = clampVal(bx?.tongueBackFrac ?? shoeLayout.tongueBackFrac ?? Math.min(0.42, cavFront + 0.015), cavFront, 0.50);
    const tongueFront = clampVal(bx?.tongueFrontFrac ?? shoeLayout.tongueFrontFrac ?? Math.min(0.54, tongueBack + 0.11), tongueBack + 0.04, 0.62);

    // Measure actual insole RGB strictly inside the cavity center.
    const insoleSamples = [];
    for (let k = 0; k <= 8; k++) {
      const s = lerpVal(cavBack + 0.03, cavFront - 0.03, k / 8);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (let j = 0; j <= 6; j++) {
        const fx = lerpVal(xL, xR, lerpVal(0.36, 0.64, j / 6));
        const c = sampleBoxXY(fx, fy, [40, 42, 48]);
        insoleSamples.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
      }
    }
    insoleSamples.sort((a, b) => a.lum - b.lum);
    const insoleRGB = insoleSamples.length >= 4
      ? insoleSamples[Math.floor(insoleSamples.length * 0.32)].rgb
      : parseHex(bx?.insoleColor || shoeLayout.insoleColor || shoeLayout.liningColor, [35, 38, 46]);
    const insoleLum = lumOf(insoleRGB[0], insoleRGB[1], insoleRGB[2]);

    // Measure TRUE outer heel-counter leather strictly from the outermost shell rim:
    //  1) Forefoot outer leather (foreEdgeMedRGB) distinguishes white-leather sneakers (Lotto) from
    //     two-tone / dark-overlay sneakers (Nike Dunk, 4cdc).
    //  2) Rear heel outer curve & outer flanks track totalRearChecked vs darkRearCount BEFORE lining filtering
    //     so true black/dark heel counters on light-toe two-tone sneakers are NEVER overwritten by bright white!
    const foreEdgeSamples = [];
    for (let k = 0; k <= 5; k++) {
      const s = lerpVal(0.74, 0.89, k / 5);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.025, 0.055, 0.945, 0.975]) {
        const c = sampleBoxXY(lerpVal(xL, xR, pFrac), fy, domRGB);
        foreEdgeSamples.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
      }
    }
    foreEdgeSamples.sort((a, b) => a.lum - b.lum);
    const foreEdgeMedRGB = foreEdgeSamples.length ? foreEdgeSamples[Math.floor(foreEdgeSamples.length * 0.5)].rgb : domRGB;
    const foreEdgeLum = lumOf(foreEdgeMedRGB[0], foreEdgeMedRGB[1], foreEdgeMedRGB[2]);

    const isDarkCollarLining = (c) => {
      const lv = lumOf(c[0], c[1], c[2]);
      if (rgbDist(c, insoleRGB) < 42) return true;
      // On bright-leather shoes with dark insoles (e.g. Lotto white shoe + black/navy collar lining),
      // dark navy collar lining (~rgb(32,34,52)) sits within dist ~45..80 of pitch-black insole: reject it!
      if (foreEdgeLum > 165 && insoleLum < 60 && (rgbDist(c, insoleRGB) < 82 || lv < 78)) return true;
      return false;
    };

    let totalRearChecked = 0;
    let darkRearCount = 0;
    const allRearDarkSamples = [];
    const rearCurveSamples = [];
    for (let k = 0; k <= 5; k++) {
      const s = lerpVal(0.004, 0.032, k / 5);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.26, 0.38, 0.50, 0.62, 0.74]) {
        const fx = lerpVal(xL, xR, pFrac);
        const c = sampleBoxXY(fx, fy, domRGB);
        const lv = lumOf(c[0], c[1], c[2]);
        totalRearChecked++;
        if (lv < 85) {
          darkRearCount++;
          allRearDarkSamples.push({ rgb: c, lum: lv });
        }
        if (!isDarkCollarLining(c)) {
          rearCurveSamples.push({ rgb: c, lum: lv });
        }
      }
    }
    const rearFlankSamples = [];
    for (let k = 0; k <= 8; k++) {
      const s = lerpVal(Math.max(0.08, heelTrimFrac + 0.04), Math.min(0.26, cavFront * 0.82), k / 8);
      const fy = sToY(s);
      const [xL, xR] = getSpanAtY(fy);
      for (const pFrac of [0.016, 0.035, 0.058, 0.942, 0.965, 0.984]) {
        const fx = lerpVal(xL, xR, pFrac);
        const c = sampleBoxXY(fx, fy, domRGB);
        const lv = lumOf(c[0], c[1], c[2]);
        totalRearChecked++;
        if (lv < 85) {
          darkRearCount++;
          allRearDarkSamples.push({ rgb: c, lum: lv });
        }
        if (!isDarkCollarLining(c)) {
          rearFlankSamples.push({ rgb: c, lum: lv });
        }
      }
    }

    const heelOuterRGB = (() => {
      // On dark-overlay sneakers (e.g. Nike Dunk navy mudguard + navy heel tab), trust dark rear curve
      // directly even when padded collar foam inside is bright white/grey!
      if (foreEdgeLum < 125 && rearCurveSamples.length >= 6) {
        rearCurveSamples.sort((a, b) => a.lum - b.lum);
        const curveDark = rearCurveSamples.filter((s) => s.lum < 120);
        if (curveDark.length >= rearCurveSamples.length * 0.35) {
          return curveDark[Math.floor(curveDark.length * 0.5)].rgb;
        }
      }
      // Two-tone heel authority from verified side view when no back photo is present (and distinct from forefoot color)
      if (hasRealSidePhoto && sideHeelOuterRGB && !hasRealBackPhoto && rgbDist(sideHeelOuterRGB, foreEdgeMedRGB) > 45) {
        return sideHeelOuterRGB;
      }
      // True dark outer heel counter on two-tone light-toe sneaker (both outer rear flanks & rear curve dark)
      if (totalRearChecked >= 10 && darkRearCount / totalRearChecked >= 0.62 && allRearDarkSamples.length >= 4) {
        allRearDarkSamples.sort((a, b) => a.lum - b.lum);
        return allRearDarkSamples[Math.floor(allRearDarkSamples.length * 0.5)].rgb;
      }
      // On bright-leather sneakers (e.g. Lotto), use verified clean outer rear flank leather (white!).
      if (rearFlankSamples.length >= 6) {
        rearFlankSamples.sort((a, b) => a.lum - b.lum);
        if (foreEdgeLum > 165) {
          return rearFlankSamples[Math.floor(rearFlankSamples.length * 0.72)].rgb;
        }
        return rearFlankSamples[Math.floor(rearFlankSamples.length * 0.5)].rgb;
      }
      return foreEdgeMedRGB;
    })();

    // Measure clean midfoot quarter base leather color per flank using 75th-percentile luminance
    // across s in [0.34..0.60], p in [0.06..0.20]: selects crisp white quarter leather on BOTH
    // Lotto & Nike Dunk (so side logos/Swoosh pop cleanly above midsole) while staying brown on
    // brown loafers and black on solid-black shoes!
    const measureMidQuarterBase = (isLeftInPhoto) => {
      const pool = [];
      for (let k = 0; k <= 10; k++) {
        const s = lerpVal(Math.max(0.34, cavFront + 0.03), 0.60, k / 10);
        const fy = sToY(s);
        const [xL, xR] = getSpanAtY(fy);
        for (const d of [0.06, 0.095, 0.13, 0.165, 0.195]) {
          const pFrac = isLeftInPhoto ? d : 1 - d;
          const c = sampleBoxXY(lerpVal(xL, xR, pFrac), fy, heelOuterRGB);
          pool.push({ rgb: c, lum: lumOf(c[0], c[1], c[2]) });
        }
      }
      if (pool.length < 4) return heelOuterRGB;
      pool.sort((a, b) => a.lum - b.lum);
      return pool[Math.floor(pool.length * 0.75)].rgb;
    };
    const midQuarterLeftRGB = measureMidQuarterBase(true);
    const midQuarterRightRGB = measureMidQuarterBase(false);

    // Precompute tangentially-smoothed outer mudguard color per row (clamped strictly inside trimmed
    // heel/toe bounds so dark toe-bumper tips never bleed into forefoot corner mudguards).
    const minValidS = heelTrimFrac + 0.008;
    const maxValidS = 1 - toeTrimFrac - 0.012;
    const mudLeftRGB = new Array(bh);
    const mudRightRGB = new Array(bh);
    for (let dy = 0; dy < bh; dy++) {
      const sRaw = toeUp ? 1 - dy / Math.max(1, bh - 1) : dy / Math.max(1, bh - 1);
      const sClamped = clampVal(sRaw, minValidS, maxValidS);
      const fyMud = sToY(sClamped);
      const [xL, xR] = getSpanAtY(fyMud);
      const span = Math.max(2, xR - xL);
      const avgBand = (p0, p1) => {
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let j = 0; j <= 4; j++) {
          const fx = xL + lerpVal(p0, p1, j / 4) * span;
          const c = sampleBoxXY(fx, fyMud, heelOuterRGB);
          r += c[0];
          g += c[1];
          b += c[2];
          n++;
        }
        return n ? [r / n, g / n, b / n] : heelOuterRGB;
      };
      mudLeftRGB[dy] = avgBand(0.025, 0.095);
      mudRightRGB[dy] = avgBand(0.905, 0.975);
    }
    // 5-row tangential smooth on forefoot mudguard samples
    const smoothRGBList = (list) => {
      const out = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let wSum = 0;
        for (let k = -2; k <= 2; k++) {
          const idx = clampVal(i + k, 0, list.length - 1);
          const wt = k === 0 ? 3 : Math.abs(k) === 1 ? 2 : 1;
          r += list[idx][0] * wt;
          g += list[idx][1] * wt;
          b += list[idx][2] * wt;
          wSum += wt;
        }
        out[i] = [r / wSum, g / wSum, b / wSum];
      }
      return out;
    };
    const mudLeftSmooth = smoothRGBList(mudLeftRGB);
    const mudRightSmooth = smoothRGBList(mudRightRGB);

    return {
      pb,
      bw,
      bh,
      toeUp,
      innerL,
      innerR,
      sToY,
      getSpanAtY,
      sampleBoxXY,
      toeTrimFrac,
      heelTrimFrac,
      cavBack,
      cavFront,
      tongueBack,
      tongueFront,
      insoleRGB,
      insoleLum,
      heelOuterRGB,
      midQuarterLeftRGB,
      midQuarterRightRGB,
      mudLeftSmooth,
      mudRightSmooth,
    };
  };

  // Multi-POV upper atlas assembly (with foreground side isolation & real back heel projection).
  const mapUArchToPhotoP = (uLocal, pL, pR) => {
    const uSh = 0.28;
    if (uLocal <= uSh) {
      const t = clampVal(uLocal / uSh, 0, 1);
      return pL * Math.pow(t, 1.12);
    }
    if (uLocal >= 1 - uSh) {
      const t = clampVal((1 - uLocal) / uSh, 0, 1);
      return 1 - (1 - pR) * Math.pow(t, 1.12);
    }
    const td = (uLocal - uSh) / (1 - 2 * uSh);
    return lerpVal(pL, pR, td);
  };

  // --- 1. BUILD 1024x512 CONTINUOUS UNWRAPPED UPPER ATLAS ---
  const UW = 1024;
  const UH = 512;
  const upperData = new Uint8ClampedArray(UW * UH * 4);

  const sideConfigs = [
    { side: -1, uStart: 0.015, uEnd: 0.485, xPixelMin: 0, xPixelMax: 511 },
    { side: 1, uStart: 0.515, uEnd: 0.985, xPixelMin: 512, xPixelMax: 1023 },
  ];

  const analysisCache = new Map();
  const getAnalysis = (bx) => {
    const key = `${bx.u0?.toFixed(4)}_${bx.u1?.toFixed(4)}_${bx.v0?.toFixed(4)}_${bx.v1?.toFixed(4)}_${bx.toeUp ? 1 : 0}_${bx.diagSplit ? bx.diagSplit.keepSide : 0}`;
    if (!analysisCache.has(key)) analysisCache.set(key, analyzeBoxForUnwrap(bx));
    return analysisCache.get(key);
  };

  for (const cfg of sideConfigs) {
    const { box, mirrorX } = getBoxForSide(cfg.side);
    const info = getAnalysis(box);
    const backHeelBox = hasRealBackPhoto ? analyzeBackHeelBox(cfg.side) : null;

    for (let cy = 0; cy < UH; cy++) {
      // Three.js flipY=true: cy=0 -> v=1.0 (toe), cy=UH-1 -> v=0.0 (heel).
      const vUV = 1 - cy / (UH - 1);
      const vLocal = clampVal((vUV - 0.02) / (0.98 - 0.02), 0, 1);
      const srcS = lerpVal(info.heelTrimFrac, 1 - info.toeTrimFrac, vLocal);
      const fy = info.sToY(srcS);
      const [xL, xR] = info.getSpanAtY(fy);
      const dyIdx = clampVal(Math.round(fy - info.pb.py0), 0, info.bh - 1);

      const flipX = Boolean(info.toeUp) !== Boolean(mirrorX);
      const sampleAtP = (pPhoto) => {
        const pFinal = flipX ? 1 - pPhoto : pPhoto;
        const fx = lerpVal(xL, xR, clampVal(pFinal, 0.005, 0.995));
        return info.sampleBoxXY(fx, fy, info.heelOuterRGB);
      };

      const leftQuarterBase = flipX ? info.midQuarterRightRGB : info.midQuarterLeftRGB;
      const rightQuarterBase = flipX ? info.midQuarterLeftRGB : info.midQuarterRightRGB;
      const leftMudRGB = flipX ? info.mudRightSmooth[dyIdx] : info.mudLeftSmooth[dyIdx];
      const rightMudRGB = flipX ? info.mudLeftSmooth[dyIdx] : info.mudRightSmooth[dyIdx];

      // Zone weights along shoe length vLocal (0=heel -> 1=toe)
      const rearHeelMask = 1 - smooth01(info.cavFront - 0.04, info.cavFront + 0.03, vLocal);
      const forefootMask = smooth01(0.62, 0.68, vLocal);
      const midQuarterMask = clampVal((1 - rearHeelMask) * (1 - forefootMask), 0, 1);

      // In the entire midfoot quarter (vLocal in [cavFront .. 0.64]), fill the lower cuff right above
      // the midsole with the clean quarter base leather color (never repeating dark side-logo edge pixels
      // downward into tree-trunk legs or blocks under the Swoosh / Lotto double-lozenge!).
      // In the forefoot (vLocal >= 0.64), forefootMask smoothly hands over to the solid mudguard.
      const leftUseCuffBase = midQuarterMask;
      const rightUseCuffBase = midQuarterMask;

      // Clean rear-heel leather color on this row (verified outer shell only — rejects collar foam & black lining!)
      const leftHeelOuter = (() => {
        const s0 = sampleAtP(0.022);
        return rgbDist(s0, info.heelOuterRGB) < 40
          ? [lerpVal(info.heelOuterRGB[0], s0[0], 0.45), lerpVal(info.heelOuterRGB[1], s0[1], 0.45), lerpVal(info.heelOuterRGB[2], s0[2], 0.45)]
          : info.heelOuterRGB;
      })();
      const rightHeelOuter = (() => {
        const s0 = sampleAtP(0.978);
        return rgbDist(s0, info.heelOuterRGB) < 40
          ? [lerpVal(info.heelOuterRGB[0], s0[0], 0.45), lerpVal(info.heelOuterRGB[1], s0[1], 0.45), lerpVal(info.heelOuterRGB[2], s0[2], 0.45)]
          : info.heelOuterRGB;
      })();

      for (let cx = cfg.xPixelMin; cx <= cfg.xPixelMax; cx++) {
        const uUV = cx / (UW - 1);
        const uLocal = clampVal((uUV - cfg.uStart) / (cfg.uEnd - cfg.uStart), 0, 1);
        const isLeftWall = uLocal < 0.28;
        const isRightWall = uLocal > 0.72;
        const wallElev = isLeftWall ? uLocal / 0.28 : isRightWall ? (1 - uLocal) / 0.28 : 1.0;

        let rgb;
        if (rearHeelMask > 0.99 || (vLocal < info.cavFront + 0.01 && !isLeftWall && !isRightWall)) {
          // Rear heel counter & rear quarter walls (vLocal < cavFront):
          // Paint clean outer heel-counter leather across the entire rear shell so neither dark inner
          // collar lining (Lotto) nor white/grey inner collar foam (Nike Dunk) ever bleeds outside!
          const tAcross = clampVal(uLocal, 0, 1);
          const baseHeel = [
            lerpVal(leftHeelOuter[0], rightHeelOuter[0], tAcross),
            lerpVal(leftHeelOuter[1], rightHeelOuter[1], tAcross),
            lerpVal(leftHeelOuter[2], rightHeelOuter[2], tAcross),
          ];
          const shade = lerpVal(-4.5, 3.5, clampVal(wallElev, 0, 1));
          const grain = (((cx * 11 + cy * 17) % 5) - 2) * 0.45;
          rgb = [baseHeel[0] + shade + grain, baseHeel[1] + shade + grain, baseHeel[2] + shade + grain];
        } else {
          // Midfoot + Forefoot: clean 3-band sidewall (lower cuff -> mid-quarter logo / mudguard -> eyestay shoulder)
          // seamlessly joined to the crisp dorsal top (laces, eyestay, perforated toe box).
          let sampledRGB;
          if (isLeftWall || isRightWall) {
            const quarterBase = isLeftWall ? leftQuarterBase : rightQuarterBase;
            const mudBase = isLeftWall ? leftMudRGB : rightMudRGB;
            const useCuff = isLeftWall ? leftUseCuffBase : rightUseCuffBase;

            // Midfoot un-foreshortening:
            //  wallElev in [0.00..0.24] (uLocal 0..0.067): clean lower cuff above midsole
            //  wallElev in [0.24..0.84] (uLocal 0.067..0.235): outer flank logo / Swoosh band p in [0.008..0.155]
            //  wallElev in [0.84..1.00] (uLocal 0.235..0.280): smooth transition to eyestay edge p in [0.155..0.220]
            let pSideMid;
            if (wallElev <= 0.24) {
              pSideMid = 0.008;
            } else if (wallElev <= 0.84) {
              const tLogo = (wallElev - 0.24) / 0.60;
              pSideMid = lerpVal(0.008, 0.155, Math.pow(tLogo, 1.04));
            } else {
              const tSh = (wallElev - 0.84) / 0.16;
              pSideMid = lerpVal(0.155, 0.220, tSh);
            }

            // Forefoot mudguard un-foreshortening:
            //  wallElev in [0.00..0.68]: clean solid mudguard leather (tangentially smoothed -> zero sawtooth!)
            //  wallElev in [0.68..1.00]: smooth transition across mudguard stitch line into dorsal toe box
            const pSideFore = wallElev <= 0.68
              ? lerpVal(0.015, 0.095, wallElev / 0.68)
              : lerpVal(0.095, 0.220, (wallElev - 0.68) / 0.32);

            const pSide = lerpVal(pSideMid, pSideFore, forefootMask);
            const pPhoto = isLeftWall ? pSide : 1 - pSide;
            const rawSideRGB = sampleAtP(pPhoto);

            // Blend lower cuff cleanly above midsole so side logos float cleanly at mid-quarter height
            // with spotless quarter leather underneath (zero dark vertical legs under logos).
            const cuffBlend = (1 - smooth01(0.16, 0.27, wallElev)) * useCuff;
            const midWithCuff = [
              lerpVal(rawSideRGB[0], quarterBase[0], cuffBlend),
              lerpVal(rawSideRGB[1], quarterBase[1], cuffBlend),
              lerpVal(rawSideRGB[2], quarterBase[2], cuffBlend),
            ];

            // Blend forefoot lower wall with tangentially smoothed mudguard color for crisp welt seam.
            const mudSmoothW = (1 - smooth01(0.55, 0.78, wallElev)) * forefootMask * 0.72;
            sampledRGB = [
              lerpVal(midWithCuff[0], mudBase[0], mudSmoothW),
              lerpVal(midWithCuff[1], mudBase[1], mudSmoothW),
              lerpVal(midWithCuff[2], mudBase[2], mudSmoothW),
            ];
          } else {
            const pPhoto = mapUArchToPhotoP(uLocal, 0.22, 0.78);
            sampledRGB = sampleAtP(pPhoto);
          }

          // Smooth C1 transition from rear heel counter into midfoot quarter.
          if (rearHeelMask > 0.001) {
            const tAcross = clampVal(uLocal, 0, 1);
            const baseHeel = [
              lerpVal(leftHeelOuter[0], rightHeelOuter[0], tAcross),
              lerpVal(leftHeelOuter[1], rightHeelOuter[1], tAcross),
              lerpVal(leftHeelOuter[2], rightHeelOuter[2], tAcross),
            ];
            const shade = lerpVal(-4.5, 3.5, clampVal(wallElev, 0, 1));
            rgb = [
              lerpVal(sampledRGB[0], baseHeel[0] + shade, rearHeelMask),
              lerpVal(sampledRGB[1], baseHeel[1] + shade, rearHeelMask),
              lerpVal(sampledRGB[2], baseHeel[2] + shade, rearHeelMask),
            ];
          } else {
            rgb = sampledRGB;
          }
        }

        // Multi-POV real side-view photo override on vertical sidewalls with foreground shoe isolation
        // and per-column adaptive white-midsole trim (so curved rear wedge soles never bleed onto black heels).
        if (hasRealSidePhoto && sideViewBox && (uLocal < 0.30 || uLocal > 0.70)) {
          const sideT = uLocal < 0.5 ? (uLocal / 0.28) : ((1 - uLocal) / 0.28);
          const sideBackFade = rearHeelMask > 0.01 && hasRealBackPhoto
            ? (1 - rearHeelMask * smooth01(0.08, 0.22, uLocal) * (1 - smooth01(0.78, 0.92, uLocal)))
            : 1.0;
          const blendW = (1 - smooth01(0.84, 1.07, sideT)) * sideBackFade;
          if (blendW > 0.01) {
            const along = sideViewBox.toeLeft ? (1 - vLocal) : vLocal;
            const sfx = lerpVal(sideViewBox.px0, sideViewBox.px1, clampVal(along * 0.94 + 0.03, 0.01, 0.99));
            const dx = clampVal(Math.round(sfx) - sideViewBox.px0, 0, sideViewBox.w - 1);
            const bY = sideBotY[dx];
            const tY = sideTopY[dx];
            const upperBotY = sideViewBox.upperBotY[dx];
            const soleCutPx = Math.max(4, bY - upperBotY);
            const profileHFrac = clampVal(0.38 + 0.58 * smooth01(0.08, 0.72, 1 - vLocal), 0.38, 0.96);
            const upperMaxPx = Math.min(bY - tY, sideFrontRefH * profileHFrac);
            const upperTopY = Math.max(tY + 1, bY - Math.max(soleCutPx + 4, upperMaxPx));
            const sfy = lerpVal(upperBotY, upperTopY, clampVal(sideT, 0, 1));
            if (isFg(sideViewRgba, sideViewWidth, Math.round(sfx), Math.round(sfy), sideViewAlphaCut, 60)) {
              const sideRGB = sampleBilinear(sideViewRgba, sideViewWidth, sideViewHeight, sfx, sfy, rgb, sideViewAlphaCut);
              rgb = [
                lerpVal(rgb[0], sideRGB[0], blendW),
                lerpVal(rgb[1], sideRGB[1], blendW),
                lerpVal(rgb[2], sideRGB[2], blendW),
              ];
            }
          }
        }

        // Multi-POV real back-view photo projection onto the rear heel counter (eliminates white center oval & captures heel tab).
        if (backHeelBox && rearHeelMask > 0.01) {
          const uCenterFade = smooth01(0.08, 0.22, uLocal) * (1 - smooth01(0.78, 0.92, uLocal));
          const backWeight = clampVal(rearHeelMask * uCenterFade, 0, 1);
          if (backWeight > 0.01) {
            const heelEndV = Math.max(0.11, info.cavBack + 0.04);
            const yNorm = clampVal((vLocal / heelEndV) * Math.sin(uLocal * Math.PI), 0, 1);
            const bfy = lerpVal(backHeelBox.upperBotY, backHeelBox.upperTopY, yNorm);
            const dyB = clampVal(Math.round(bfy - backHeelBox.py0), 0, backHeelBox.bh - 1);
            const pBackX = clampVal(1 - uLocal, 0.06, 0.94);
            const bfx = lerpVal(backHeelBox.rowL[dyB], backHeelBox.rowR[dyB], pBackX);
            if (isFg(backViewRgba, backViewWidth, Math.round(bfx), Math.round(bfy), backViewAlphaCut, 60)) {
              const backRGB = sampleBilinear(backViewRgba, backViewWidth, backViewHeight, bfx, bfy, rgb, backViewAlphaCut);
              rgb = [
                lerpVal(rgb[0], backRGB[0], backWeight),
                lerpVal(rgb[1], backRGB[1], backWeight),
                lerpVal(rgb[2], backRGB[2], backWeight),
              ];
            }
          }
        }

        const outO = (cy * UW + cx) * 4;
        upperData[outO] = clampVal(Math.round(rgb[0]), 0, 255);
        upperData[outO + 1] = clampVal(Math.round(rgb[1]), 0, 255);
        upperData[outO + 2] = clampVal(Math.round(rgb[2]), 0, 255);
        upperData[outO + 3] = 255;
      }
    }

    // Gentle local sharpening strictly inside the midfoot logo band so side logos stay crisp
    // without amplifying 1px edge noise on mudguards or heels.
    const snap = upperData.slice();
    const sharpAmount = 0.18;
    for (let cy = 1; cy < UH - 1; cy++) {
      const vUV = 1 - cy / (UH - 1);
      const vLocal = (vUV - 0.02) / (0.98 - 0.02);
      if (vLocal < info.cavFront + 0.02 || vLocal > 0.68) continue;
      for (let cx = cfg.xPixelMin + 1; cx < cfg.xPixelMax; cx++) {
        const uUV = cx / (UW - 1);
        const uLocal = (uUV - cfg.uStart) / (cfg.uEnd - cfg.uStart);
        if (uLocal < 0.06 || uLocal > 0.94 || (uLocal > 0.24 && uLocal < 0.76)) continue;
        const o = (cy * UW + cx) * 4;
        const oL = o - 4;
        const oR = o + 4;
        const oU = o - UW * 4;
        const oD = o + UW * 4;
        for (let ch = 0; ch < 3; ch++) {
          const blur = (snap[oL + ch] + snap[oR + ch] + snap[oU + ch] + snap[oD + ch]) * 0.25;
          const v = snap[o + ch] + (snap[o + ch] - blur) * sharpAmount;
          upperData[o + ch] = clampVal(Math.round(v), 0, 255);
        }
      }
    }
  }

  // --- 2. BUILD 256x256 DEDICATED CAVITY-FREE TONGUE TEXTURE ---
  const TW = 256;
  const TH = 256;
  const tongueData = new Uint8ClampedArray(TW * TH * 4);
  const tongueInfo = getAnalysis(primaryBox);

  // Measure row shoulder & center luminance from heel->toe to pinpoint the exact clean tongue crest
  // (immediately forward of the ankle cavity lip) and exact top lace bar (never including dark laces!).
  const measureTongueRow = (s) => {
    const fy = tongueInfo.sToY(s);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);
    let shR = 0;
    let shG = 0;
    let shB = 0;
    let shCnt = 0;
    for (const pSh of [0.28, 0.32, 0.36, 0.64, 0.68, 0.72]) {
      const c = tongueInfo.sampleBoxXY(lerpVal(xL, xR, pSh), fy, domRGB);
      shR += c[0];
      shG += c[1];
      shB += c[2];
      shCnt++;
    }
    let cLumSum = 0;
    let cMaxLum = 0;
    let cCnt = 0;
    for (let j = 0; j <= 8; j++) {
      const c = tongueInfo.sampleBoxXY(lerpVal(xL, xR, lerpVal(0.32, 0.68, j / 8)), fy, domRGB);
      const lv = lumOf(c[0], c[1], c[2]);
      cLumSum += lv;
      if (lv > cMaxLum) cMaxLum = lv;
      cCnt++;
    }
    const shRGB = shCnt ? [shR / shCnt, shG / shCnt, shB / shCnt] : domRGB;
    return {
      shRGB,
      shLum: lumOf(shRGB[0], shRGB[1], shRGB[2]),
      centerLum: cCnt ? cLumSum / cCnt : 180,
      centerMaxLum: cMaxLum,
    };
  };

  // Scan forward from inside cavity (s=0.16..0.44) to locate the exact bright tongue crest row
  // (catches both Lotto white tongue at s~0.26..0.37 and Nike Dunk white NIKE tag at s~0.25..0.34!).
  let detectedBack = clampVal(tongueInfo.cavFront + 0.01, 0.22, 0.44);
  const scanStartS = clampVal(Math.min(0.18, tongueInfo.cavBack + 0.08), 0.12, 0.24);
  const scanEndS = clampVal(Math.max(0.42, tongueInfo.cavFront + 0.08), 0.36, 0.48);
  const nFwdScan = 48;
  let peakBrightLum = tongueInfo.insoleLum;
  for (let i = 0; i <= nFwdScan; i++) {
    const s = lerpVal(scanStartS, scanEndS, i / nFwdScan);
    const m = measureTongueRow(s);
    if (m.shLum > peakBrightLum) peakBrightLum = m.shLum;
  }
  const hasBrightTongue = peakBrightLum > tongueInfo.insoleLum + 26;
  if (hasBrightTongue) {
    const enterThresh = lerpVal(tongueInfo.insoleLum, peakBrightLum, 0.62);
    for (let i = 0; i <= nFwdScan; i++) {
      const s = lerpVal(scanStartS, scanEndS, i / nFwdScan);
      const m = measureTongueRow(s);
      if (m.shLum >= enterThresh && rgbDist(m.shRGB, tongueInfo.insoleRGB) > 28) {
        detectedBack = clampVal(s + 0.008, 0.21, 0.44);
        break;
      }
    }
  }

  // Sample clean tongue base fabric color right inside [detectedBack .. detectedBack + 0.085].
  const tongueSamples = [];
  for (let k = 0; k <= 8; k++) {
    const s = lerpVal(detectedBack + 0.005, Math.min(0.56, detectedBack + 0.085), k / 8);
    const fy = tongueInfo.sToY(s);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);
    for (let j = 0; j <= 8; j++) {
      const fx = lerpVal(xL, xR, lerpVal(0.28, 0.72, j / 8));
      const c = tongueInfo.sampleBoxXY(fx, fy, domRGB);
      const lv = lumOf(c[0], c[1], c[2]);
      if (hasBrightTongue && rgbDist(c, tongueInfo.insoleRGB) < 28 && lv < peakBrightLum - 25) continue;
      tongueSamples.push({ rgb: c, lum: lv });
    }
  }
  tongueSamples.sort((a, b) => a.lum - b.lum);
  const tongueBaseRGB = tongueSamples.length >= 4
    ? tongueSamples[Math.floor(tongueSamples.length * 0.78)].rgb
    : parseHex(primaryBox?.tongueColor || shoeLayout.tongueColor, [240, 241, 244]);
  const tongueBaseLum = lumOf(tongueBaseRGB[0], tongueBaseRGB[1], tongueBaseRGB[2]);

  // Walk forward from detectedBack to find where the top lace bar begins (stops strictly BEFORE dark laces!).
  let safeTongueBack = detectedBack;
  let safeTongueFront = clampVal(detectedBack + 0.088, detectedBack + 0.050, 0.52);
  for (let i = 4; i <= 28; i++) {
    const sTest = detectedBack + i * 0.0045;
    if (sTest > 0.52) break;
    const m = measureTongueRow(sTest);
    // Dark horizontal lace bar cuts across both shoulders and center (e.g. Nike Dunk navy top lace)
    if (tongueBaseLum > 165 && m.centerLum < tongueBaseLum - 44 && m.shLum < tongueBaseLum - 32) {
      safeTongueFront = clampVal(sTest - 0.014, safeTongueBack + 0.042, 0.52);
      break;
    }
  }
  // Ensure we stay cleanly ahead of insole cavity lip.
  if (hasBrightTongue) {
    for (let i = 0; i <= 16; i++) {
      const sTest = lerpVal(safeTongueBack, safeTongueFront - 0.025, i / 16);
      const m = measureTongueRow(sTest);
      if (m.shLum >= tongueBaseLum - 24 && rgbDist(m.shRGB, tongueInfo.insoleRGB) > 26) {
        safeTongueBack = sTest;
        break;
      }
    }
  }
  if (safeTongueFront < safeTongueBack + 0.042) {
    safeTongueFront = Math.min(0.54, safeTongueBack + 0.058);
  }

  for (let ty = 0; ty < TH; ty++) {
    // Three.js flipY=true: ty=0 -> v=1.0 (top tongue crest), ty=TH-1 -> v=0.0 (base at laces).
    const vUV = 1 - ty / (TH - 1);
    const vNorm = clampVal((vUV - 0.04) / (0.96 - 0.04), 0, 1);

    // Center the verified tongue tag patch inside vNorm [0.16..0.78] with clean padded tongue margins above/below.
    const inTagV = clampVal((vNorm - 0.16) / (0.78 - 0.16), 0, 1);
    const topFeather = smooth01(0.70, 0.84, vNorm);
    const botFeather = 1 - smooth01(0.10, 0.22, vNorm);
    const sSample = lerpVal(safeTongueFront, safeTongueBack, inTagV);
    const fy = tongueInfo.sToY(sSample);
    const [xL, xR] = tongueInfo.getSpanAtY(fy);

    for (let tx = 0; tx < TW; tx++) {
      const uUV = tx / (TW - 1);
      const uNorm = clampVal((uUV - 0.04) / (0.96 - 0.04), 0, 1);
      // Crop strictly inside tongue interior [0.28..0.72] framed inside uNorm [0.16..0.84] so dark side
      // collar piping / eyestays stay out while LOTTO / NIKE text stays sharp & naturally proportioned.
      const inTagU = clampVal((uNorm - 0.16) / (0.84 - 0.16), 0, 1);
      const uOrient = tongueInfo.toeUp ? 1 - inTagU : inTagU;
      const pX = lerpVal(0.28, 0.72, uOrient);
      const fx = lerpVal(xL, xR, pX);

      let rgb = tongueInfo.sampleBoxXY(fx, fy, tongueBaseRGB);

      // Belt-and-suspenders guard strictly at the TOP crest & far outer margins (never inside central tag text!).
      const isTopCrestEdge = vNorm > 0.72 || uNorm < 0.16 || uNorm > 0.84;
      if (
        isTopCrestEdge &&
        tongueBaseLum > tongueInfo.insoleLum + 28 &&
        rgbDist(rgb, tongueInfo.insoleRGB) < 32 &&
        rgbDist(rgb, tongueBaseRGB) > 30
      ) {
        rgb = tongueBaseRGB;
      }

      // Feather top rounded padded tongue crest, bottom lace edge, and side margins cleanly into tongueBaseRGB.
      const sideEdgeFeather = Math.max(1 - smooth01(0.08, 0.22, uNorm), smooth01(0.78, 0.92, uNorm));
      const totalFeather = clampVal(Math.max(topFeather, botFeather, sideEdgeFeather), 0, 1);
      const grain = (((tx * 13 + ty * 7) % 5) - 2) * 0.55;
      const r = lerpVal(rgb[0], tongueBaseRGB[0] + grain, totalFeather);
      const g = lerpVal(rgb[1], tongueBaseRGB[1] + grain, totalFeather);
      const b = lerpVal(rgb[2], tongueBaseRGB[2] + grain, totalFeather);

      const o = (ty * TW + tx) * 4;
      tongueData[o] = clampVal(Math.round(r), 0, 255);
      tongueData[o + 1] = clampVal(Math.round(g), 0, 255);
      tongueData[o + 2] = clampVal(Math.round(b), 0, 255);
      tongueData[o + 3] = 255;
    }
  }

  return {
    upperWidth: UW,
    upperHeight: UH,
    upperData,
    tongueWidth: TW,
    tongueHeight: TH,
    tongueData,
    hasUnwrappedUpperAtlas: true,
    hasDedicatedTongueTexture: true,
    safeTongueBack,
    safeTongueFront,
    usedRealSidePhoto: hasRealSidePhoto,
    usedRealBackPhoto: hasRealBackPhoto,
  };
}

function extractShoeRgbaFromSource(imgData, canvas) {
  let rgbaData = imgData?.data || null;
  let width = imgData?.width || 0;
  let height = imgData?.height || 0;
  if ((!rgbaData || !width || !height) && canvas) {
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const read = ctx?.getImageData?.(0, 0, canvas.width, canvas.height);
      if (read) {
        rgbaData = read.data;
        width = read.width;
        height = read.height;
      }
    } catch {
      return null;
    }
  }
  if (!rgbaData || width < 8 || height < 8) return null;
  return { rgbaData, width, height };
}

function makeShoeTextureFromRGBA(data, w, h) {
  if (typeof document !== 'undefined') {
    try {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx && typeof ImageData !== 'undefined') {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        return { tex, canvas: c };
      }
    } catch {
      // fall through to DataTexture
    }
  }
  const dt = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  dt.flipY = true;
  dt.colorSpace = THREE.SRGBColorSpace;
  dt.wrapS = THREE.ClampToEdgeWrapping;
  dt.wrapT = THREE.ClampToEdgeWrapping;
  dt.magFilter = THREE.LinearFilter;
  dt.minFilter = THREE.LinearMipmapLinearFilter;
  dt.generateMipmaps = true;
  dt.needsUpdate = true;
  return { tex: dt, canvas: null };
}

/**
 * Wraps synthesizeShoeSurfaceBuffers into Three.js CanvasTextures (or DataTextures in headless mode)
 * for direct consumption by GarmentMesh3D shoe materials.
 */
export function buildShoeSurfaceTextures({
  imgData = null,
  canvas = null,
  shoeLayout = null,
  dominantColor = '#e2e4e8',
  sideViewImgData = null,
  sideViewLayout = null,
  backViewImgData = null,
  backViewLayout = null,
} = {}) {
  if (!shoeLayout || shoeLayout.mode === 'side') return null;
  const src = extractShoeRgbaFromSource(imgData, canvas);
  if (!src) return null;

  const synthesized = synthesizeShoeSurfaceBuffers({
    rgbaData: src.rgbaData,
    width: src.width,
    height: src.height,
    shoeLayout,
    dominantColor,
    sideViewRgba: sideViewImgData?.data || null,
    sideViewWidth: sideViewImgData?.width || 0,
    sideViewHeight: sideViewImgData?.height || 0,
    sideViewLayout,
    backViewRgba: backViewImgData?.data || null,
    backViewWidth: backViewImgData?.width || 0,
    backViewHeight: backViewImgData?.height || 0,
    backViewLayout,
  });
  if (!synthesized) return null;

  const upper = makeShoeTextureFromRGBA(synthesized.upperData, synthesized.upperWidth, synthesized.upperHeight);
  const tongue = makeShoeTextureFromRGBA(synthesized.tongueData, synthesized.tongueWidth, synthesized.tongueHeight);
  return {
    upperTexture: upper.tex,
    tongueTexture: tongue.tex,
    upperCanvas: upper.canvas,
    tongueCanvas: tongue.canvas,
    upperData: synthesized.upperData,
    tongueData: synthesized.tongueData,
    upperWidth: synthesized.upperWidth,
    upperHeight: synthesized.upperHeight,
    tongueWidth: synthesized.tongueWidth,
    tongueHeight: synthesized.tongueHeight,
    hasUnwrappedUpperAtlas: true,
    hasDedicatedTongueTexture: true,
    usedRealSidePhoto: synthesized.usedRealSidePhoto,
  };
}

/**
 * Wraps synthesizeBootSurfaceAtlas into a Three.js texture for boots.
 */
export function buildBootSurfaceTextures({
  imgData = null,
  canvas = null,
  shoeLayout = null,
  dominantColor = '#6b6b6e',
} = {}) {
  if (!shoeLayout || shoeLayout.mode === 'side') return null;
  const src = extractShoeRgbaFromSource(imgData, canvas);
  if (!src) return null;

  const synthesized = synthesizeBootSurfaceAtlas({
    rgbaData: src.rgbaData,
    width: src.width,
    height: src.height,
    shoeLayout,
    dominantColor,
  });
  if (!synthesized) return null;

  const upper = makeShoeTextureFromRGBA(synthesized.data, synthesized.width, synthesized.height);
  return {
    upperTexture: upper.tex,
    tongueTexture: null,
    upperCanvas: upper.canvas,
    upperData: synthesized.data,
    upperWidth: synthesized.width,
    upperHeight: synthesized.height,
    hasBootAtlas: true,
    bootAtlasSpec: synthesized.spec,
  };
}

function buildTextureCacheKey(url, patterned = false, backSynthOptions = {}) {
  const modeKey = `${backSynthOptions?.mode || 'auto'}-${backSynthOptions?.rawSlot || 'top'}-${backSynthOptions?.preserveSurface ? 1 : 0}`;
  return `${url}::${patterned ? 'pat' : 'sol'}::${modeKey}`;
}

export async function fetchAndCropTexture(url, patterned = false, backSynthOptions = {}) {
  if (!url || typeof document === 'undefined') return null;
  const cacheKey = buildTextureCacheKey(url, patterned, backSynthOptions);
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey);
  }
  if (pendingTexturePromises.has(cacheKey)) {
    return pendingTexturePromises.get(cacheKey);
  }
  const promise = loadAndCropTextureUncached(url, patterned, cacheKey, backSynthOptions).finally(() => {
    pendingTexturePromises.delete(cacheKey);
  });
  pendingTexturePromises.set(cacheKey, promise);
  return promise;
}

/**
 * Pre-warm garment cutout & texture caches before revealing the 3D dressing room
 * so the avatar and all active garments appear together on the first visible frame.
 */
export async function preloadGarmentTextures(items = []) {
  if (!Array.isArray(items) || items.length === 0 || typeof document === 'undefined') {
    return;
  }
  const tasks = items.map((entry) => {
    const garment = entry?.garment || entry;
    if (!garment?.url) return Promise.resolve(null);
    const slot = entry?.slot || garment?.slot;
    const rawSlot = resolveGarmentSlot(garment, slot);
    const garmentText = resolveGarmentMetadataText(garment);
    const patternLabel = String(garment?.pattern || garment?.rawItem?.pattern || '').toLowerCase().trim();
    const backSynthProfile = resolveBackSynthesisProfile({ garmentText, rawSlot, patternLabel });
    const reqs = [fetchAndCropTexture(garment.url, backSynthProfile.isExplicitPattern, backSynthProfile)];
    if (Array.isArray(garment.extraViews)) {
      for (const extraUrl of garment.extraViews.slice(0, 4)) {
        if (extraUrl && extraUrl !== garment.url) {
          reqs.push(fetchAndCropTexture(extraUrl, backSynthProfile.isExplicitPattern, backSynthProfile));
        }
      }
    }
    return Promise.allSettled(reqs);
  });
  await Promise.allSettled(tasks);
}

async function loadAndCropTextureUncached(url, patterned, cacheKey, backSynthOptions = {}) {

  let img;
  let objectUrlToRevoke = null;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Fetch failed');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    objectUrlToRevoke = objectUrl;
    img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Image decode failed'));
      i.src = objectUrl;
    });
  } catch {
    img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
  }

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    return null;
  }
  // Cap working resolution high enough to keep chest logos & multi-stripes sharp without blowing GPU memory
  const MAX_SIDE = 1024;
  const downScale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * downScale));
  const h = Math.max(1, Math.round(srcH * downScale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    ctx.drawImage(img, 0, 0, w, h);
  } finally {
    if (objectUrlToRevoke) {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }

  let imgData = null;
  try {
    imgData = ctx.getImageData(0, 0, w, h);
  } catch {
    imgData = null;
  }

  let minX = 0, maxX = w - 1, minY = 0, maxY = h - 1;
  let dominantColor = '#CBD5E1';
  let isLightBg = false;
  let bgR = 255, bgG = 255, bgB = 255;
  let bgMask = null;

  let isMultiTonePattern = false;
  if (imgData) {
    const data = imgData.data;

    // Check if the image already has a transparent cutout border (e.g. rembg PNG)
    let transparentBorderCount = 0;
    let borderTotal = 0;
    for (let x = 0; x < w; x++) {
      borderTotal += 2;
      if (data[(x) * 4 + 3] < 40) transparentBorderCount++;
      if (data[((h - 1) * w + x) * 4 + 3] < 40) transparentBorderCount++;
    }
    for (let y = 1; y < h - 1; y++) {
      borderTotal += 2;
      if (data[(y * w) * 4 + 3] < 40) transparentBorderCount++;
      if (data[(y * w + (w - 1)) * 4 + 3] < 40) transparentBorderCount++;
    }
    const alreadyCutout = borderTotal > 0 && (transparentBorderCount / borderTotal) > 0.25;

    // Detect solid studio background from 4 image corners only when not already a transparent cutout
    const cornerOffsets = [
      (2 * w + 2) * 4,
      (2 * w + (w - 3)) * 4,
      ((h - 3) * w + 2) * 4,
      ((h - 3) * w + (w - 3)) * 4,
    ];
    let crSum = 0, cgSum = 0, cbSum = 0, cCount = 0;
    const cornerSamples = [];
    for (const off of cornerOffsets) {
      if (off >= 0 && off < data.length - 4 && data[off + 3] > 40) {
        const cr = data[off], cg = data[off + 1], cb = data[off + 2];
        crSum += cr;
        cgSum += cg;
        cbSum += cb;
        cCount++;
        cornerSamples.push([cr, cg, cb]);
      }
    }
    let isNeutralStudioBg = false;
    if (cCount > 0 && !alreadyCutout) {
      bgR = crSum / cCount;
      bgG = cgSum / cCount;
      bgB = cbSum / cCount;
      isLightBg = bgR > 220 && bgG > 220 && bgB > 220;
      if (!isLightBg && cCount >= 3) {
        let maxCornerDist = 0;
        let maxCornerChroma = 0;
        for (const [cr, cg, cb] of cornerSamples) {
          const d = Math.hypot(cr - bgR, cg - bgG, cb - bgB);
          if (d > maxCornerDist) maxCornerDist = d;
          const chroma = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
          if (chroma > maxCornerChroma) maxCornerChroma = chroma;
        }
        const bgChroma = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);
        // Uniform neutral light-grey studio wall (e.g. [180..220]) — remove only when all corners agree
        isNeutralStudioBg = bgR >= 178 && bgG >= 178 && bgB >= 178
          && bgChroma <= 16
          && maxCornerChroma <= 20
          && maxCornerDist <= 55;
      }
    }

    // Background mask: fully transparent pixels are always background; near-white
    // (or uniform neutral light-grey studio wall) catalog backdrop is only background when
    // connected to the image border and closely matching the studio backdrop (so cream/white
    // zebra stripes, light shirts, or grey garments stay intact).
    const isLightPixel = (o) => {
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (Math.hypot(r - bgR, g - bgG, b - bgB) < 22 && r > 238 && g > 238 && b > 238) return true;
      return r > 246 && g > 246 && b > 246;
    };
    const measureSubjectCoreLum = () => {
      const cLums = [];
      const cStep = Math.max(1, Math.floor(Math.sqrt((w * h) / 2500)));
      for (let y = Math.floor(h * 0.28); y < Math.floor(h * 0.72); y += cStep) {
        for (let x = Math.floor(w * 0.28); x < Math.floor(w * 0.72); x += cStep) {
          const p = y * w + x;
          if (data[p * 4 + 3] >= 120) {
            const o = p * 4;
            cLums.push(0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]);
          }
        }
      }
      if (cLums.length < 25) return null;
      cLums.sort((a, b) => a - b);
      return cLums[Math.floor(cLums.length * 0.25)];
    };
    const trimFloodHalo = (lumFloorVal) => {
      const haloTrim = [];
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const p = y * w + x;
          if (bgMask[p]) continue;
          if (!bgMask[p - 1] && !bgMask[p + 1] && !bgMask[p - w] && !bgMask[p + w]) continue;
          const o = p * 4;
          const lum = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
          const ch = Math.max(data[o], data[o + 1], data[o + 2]) - Math.min(data[o], data[o + 1], data[o + 2]);
          if (lum >= lumFloorVal - 16 && ch <= 28) haloTrim.push(p);
        }
      }
      for (let k = 0; k < haloTrim.length; k++) bgMask[haloTrim[k]] = 1;
    };
    let studioShadowFloor = null;
    if (isNeutralStudioBg) {
      const borderLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const subjectCoreLum = measureSubjectCoreLum();
      if (subjectCoreLum !== null && borderLum - subjectCoreLum >= 48) {
        studioShadowFloor = Math.max(subjectCoreLum + 34, subjectCoreLum + 0.38 * (borderLum - subjectCoreLum));
      }
    }
    const isNeutralStudioPixel = (o, parentO) => {
      const r = data[o], g = data[o + 1], b = data[o + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const stepDist = parentO >= 0
        ? Math.hypot(r - data[parentO], g - data[parentO + 1], b - data[parentO + 2])
        : 0;
      const matchesUniform = chroma <= 22 && r >= 168 && g >= 168 && b >= 168
        && Math.hypot(r - bgR, g - bgG, b - bgB) <= 38
        && stepDist <= 16;
      if (matchesUniform) return true;
      if (studioShadowFloor !== null && chroma <= 24 && lum >= studioShadowFloor && stepDist <= 18) {
        return true;
      }
      return false;
    };
    healCutoutDetailNotches(data, w, h);
    bgMask = new Uint8Array(w * h);
    for (let p = 0; p < w * h; p++) {
      // Preserve semi-alpha detail edges (>= 32) so thin white logos and sleeve stripes survive;
      // healCutoutDetailNotches already healed enclosed stripe bites and stripped 1-2px bright studio AA halo.
      if (data[p * 4 + 3] < 32) bgMask[p] = 1;
    }
    if (isLightBg) {
      const stack = new Int32Array(w * h);
      let sp = 0;
      const push = (p) => {
        if (!bgMask[p] && isLightPixel(p * 4)) {
          bgMask[p] = 1;
          stack[sp++] = p;
        }
      };
      for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
      for (let y = 0; y < h; y++) { push(y * w); push(y * w + (w - 1)); }
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p - x) / w;
        if (x > 0) push(p - 1);
        if (x < w - 1) push(p + 1);
        if (y > 0) push(p - w);
        if (y < h - 1) push(p + w);
      }
    } else if (isNeutralStudioBg) {
      const preFloodMask = new Uint8Array(bgMask);
      const stack = new Int32Array(w * h);
      let sp = 0;
      let floodedCount = 0;
      const pushNeutral = (p, parentP) => {
        if (!bgMask[p] && isNeutralStudioPixel(p * 4, parentP >= 0 ? parentP * 4 : -1)) {
          bgMask[p] = 1;
          stack[sp++] = p;
          floodedCount++;
        }
      };
      for (let x = 0; x < w; x++) { pushNeutral(x, -1); pushNeutral((h - 1) * w + x, -1); }
      for (let y = 0; y < h; y++) { pushNeutral(y * w, -1); pushNeutral(y * w + (w - 1), -1); }
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w;
        const y = (p - x) / w;
        if (x > 0) pushNeutral(p - 1, p);
        if (x < w - 1) pushNeutral(p + 1, p);
        if (y > 0) pushNeutral(p - w, p);
        if (y < h - 1) pushNeutral(p + w, p);
      }
      // Safety guard: revert if flood fill captured almost nothing or ate a light-grey garment
      const totalPx = w * h;
      if (floodedCount < totalPx * 0.10 || floodedCount > totalPx * 0.95) {
        bgMask.set(preFloodMask);
      } else if (studioShadowFloor !== null) {
        trimFloodHalo(studioShadowFloor);
      }
    } else if (!alreadyCutout && cCount >= 4) {
      // Adaptive perimeter contrast flood-fill for real tabletop/wall photos with natural lighting
      // gradients or mottled stone/concrete surfaces where a dark/mid garment sits in the center.
      let minCLum = Infinity;
      let sumCLum = 0;
      let maxCChroma = 0;
      for (const [cr, cg, cb] of cornerSamples) {
        const cLum = 0.299 * cr + 0.587 * cg + 0.114 * cb;
        if (cLum < minCLum) minCLum = cLum;
        sumCLum += cLum;
        const cCh = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
        if (cCh > maxCChroma) maxCChroma = cCh;
      }
      const borderLum = sumCLum / cornerSamples.length;
      if (minCLum >= 90 && maxCChroma <= 42) {
        // Measure 25th-percentile luminance across central 44% box (ignores white chest logos/prints)
        const subjectCoreLum = measureSubjectCoreLum();
        if (subjectCoreLum !== null) {
          if (borderLum - subjectCoreLum >= 48) {
            const lumFloor = Math.max(subjectCoreLum + 32, subjectCoreLum + 0.38 * (borderLum - subjectCoreLum));
            const preFloodMask = new Uint8Array(bgMask);
            const stack = new Int32Array(w * h);
            let sp = 0;
            let floodedCount = 0;
            const pushAdaptive = (p, parentP) => {
              if (bgMask[p] || data[p * 4 + 3] < 40) return;
              const o = p * 4;
              const r = data[o], g = data[o + 1], b = data[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * b;
              const ch = Math.max(r, g, b) - Math.min(r, g, b);
              if (lum < lumFloor || ch > 38) return;
              if (parentP >= 0) {
                const po = parentP * 4;
                if (Math.hypot(r - data[po], g - data[po + 1], b - data[po + 2]) > 22) return;
              }
              bgMask[p] = 1;
              stack[sp++] = p;
              floodedCount++;
            };
            for (let x = 0; x < w; x++) { pushAdaptive(x, -1); pushAdaptive((h - 1) * w + x, -1); }
            for (let y = 0; y < h; y++) { pushAdaptive(y * w, -1); pushAdaptive(y * w + (w - 1), -1); }
            while (sp > 0) {
              const p = stack[--sp];
              const x = p % w, y = (p - x) / w;
              if (x > 0) pushAdaptive(p - 1, p);
              if (x < w - 1) pushAdaptive(p + 1, p);
              if (y > 0) pushAdaptive(p - w, p);
              if (y < h - 1) pushAdaptive(p + w, p);
            }
            const totalPx = w * h;
            let coreOpaque = 0, coreTotal = 0;
            for (let y = Math.floor(h * 0.38); y < Math.floor(h * 0.62); y += 2) {
              for (let x = Math.floor(w * 0.38); x < Math.floor(w * 0.62); x += 2) {
                coreTotal++;
                if (!bgMask[y * w + x]) coreOpaque++;
              }
            }
            const coreFrac = coreTotal > 0 ? coreOpaque / coreTotal : 0;
            if (floodedCount < totalPx * 0.14 || floodedCount > totalPx * 0.95 || coreFrac < 0.12) {
              bgMask.set(preFloodMask);
            } else {
              isNeutralStudioBg = true;
              trimFloodHalo(lumFloor);
            }
          }
        }
      }
    }

    // Remove enclosed studio-background holes trapped inside accessory loops (e.g. chin-strapped
    // trapper earflaps or tote/bucket handles) — handles both raw studio photos and rembg PNG cutouts
    // that missed an interior loop hole — while leaving small logos, patches, and light hats untouched.
    const optSlot = String(backSynthOptions?.rawSlot || '').toLowerCase();
    const isAccessoryLoopSlot = optSlot === 'headwear' || optSlot === 'hat' || optSlot === 'bag' || optSlot === 'scarf' || optSlot === 'accessories';
    if (isAccessoryLoopSlot && (isLightBg || isNeutralStudioBg || alreadyCutout)) {
      const holeVisited = new Uint8Array(w * h);
      const holeQueue = new Int32Array(w * h);
      const minHolePx = Math.max(40, Math.floor(w * h * 0.005));
      const maxHolePx = Math.floor(w * h * 0.22);
      const minNeutralVal = 158;
      for (let p = 0; p < w * h; p++) {
        if (bgMask[p] || holeVisited[p] || data[p * 4 + 3] < 40) continue;
        const po0 = p * 4;
        const r0 = data[po0], g0 = data[po0 + 1], b0 = data[po0 + 2];
        const ch0 = Math.max(r0, g0, b0) - Math.min(r0, g0, b0);
        const effMinNeutral = alreadyCutout ? 232 : minNeutralVal;
        const effMaxCh = alreadyCutout ? 12 : 22;
        if (ch0 > effMaxCh || r0 < effMinNeutral || g0 < effMinNeutral || b0 < effMinNeutral) continue;
        if (!alreadyCutout && Math.hypot(r0 - bgR, g0 - bgG, b0 - bgB) > 52) continue;
        holeVisited[p] = 1;
        let head = 0, tail = 0;
        let sumR = 0, sumG = 0, sumB = 0;
        let touchesOuterBg = 0;
        let edgeChecks = 0, contrastEdges = 0;
        holeQueue[tail++] = p;
        while (head < tail) {
          const curr = holeQueue[head++];
          const co = curr * 4;
          sumR += data[co]; sumG += data[co + 1]; sumB += data[co + 2];
          const cLum = 0.299 * data[co] + 0.587 * data[co + 1] + 0.114 * data[co + 2];
          const cx = curr % w, cy = (curr - cx) / w;
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (nx < 0 || nx >= w || ny < 0 || ny >= h) { touchesOuterBg++; continue; }
            const np = ny * w + nx;
            if (bgMask[np] || data[np * 4 + 3] < 40) { touchesOuterBg++; continue; }
            if (holeVisited[np]) continue;
            const no = np * 4;
            const nr = data[no], ng = data[no + 1], nb = data[no + 2];
            const nCh = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
            const closeSeed = Math.hypot(nr - r0, ng - g0, nb - b0) <= 46;
            const stepSmooth = Math.hypot(nr - data[co], ng - data[co + 1], nb - data[co + 2]) <= 18;
            if (nCh <= effMaxCh && nr >= effMinNeutral && ng >= effMinNeutral && nb >= effMinNeutral && closeSeed && stepSmooth) {
              holeVisited[np] = 1;
              holeQueue[tail++] = np;
            } else {
              edgeChecks++;
              const nLum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
              if (cLum - nLum >= 28) contrastEdges++;
            }
          }
        }
        if (tail >= minHolePx && tail <= maxHolePx) {
          const isEnclosedContrastHole = alreadyCutout
            ? (touchesOuterBg <= Math.max(8, tail * 0.01) && edgeChecks > 0 && (contrastEdges / edgeChecks) >= 0.45)
            : (Math.hypot((sumR / tail) - bgR, (sumG / tail) - bgG, (sumB / tail) - bgB) <= 38);
          if (isEnclosedContrastHole) {
            for (let k = 0; k < tail; k++) bgMask[holeQueue[k]] = 1;
            // Strip 1-2px bright anti-aliased fringe along the inner edge of the removed hole
            for (let pass = 0; pass < 2; pass++) {
              const haloAdd = [];
              for (let k = 0; k < tail; k++) {
                const hp = holeQueue[k];
                const hx = hp % w, hy = (hp - hx) / w;
                for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                  const nx = hx + dx, ny = hy + dy;
                  if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                  const np = ny * w + nx;
                  if (bgMask[np]) continue;
                  const no = np * 4;
                  const nr = data[no], ng = data[no + 1], nb = data[no + 2];
                  if (nr >= 135 && ng >= 135 && nb >= 135 && (Math.max(nr, ng, nb) - Math.min(nr, ng, nb)) <= 24) {
                    haloAdd.push(np);
                  }
                }
              }
              for (let k = 0; k < haloAdd.length; k++) {
                bgMask[haloAdd[k]] = 1;
                holeQueue[tail++] = haloAdd[k];
              }
            }
          }
        }
      }
    }

    // Connected-component island filter: remove tiny detached border shards / floating dust
    // while keeping all garment pattern components (e.g. zebra stripes, color blocks).
    try {
      const visited = new Uint8Array(w * h);
      const compQueue = new Int32Array(w * h);
      const components = [];
      let maxCompSize = 0;

      for (let p = 0; p < w * h; p++) {
        if (bgMask[p] || visited[p]) continue;
        visited[p] = 1;
        let head = 0;
        let tail = 0;
        compQueue[tail++] = p;
        while (head < tail) {
          const curr = compQueue[head++];
          const cx = curr % w;
          const cy = (curr - cx) / w;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= w) continue;
              const np = ny * w + nx;
              if (!bgMask[np] && !visited[np]) {
                visited[np] = 1;
                compQueue[tail++] = np;
              }
            }
          }
        }
        if (tail > maxCompSize) maxCompSize = tail;
        components.push(compQueue.slice(0, tail));
      }

      if (components.length > 1 && maxCompSize > 0) {
        const minKeepSize = Math.max(16, Math.floor(maxCompSize * 0.015));
        for (let c = 0; c < components.length; c++) {
          const comp = components[c];
          if (comp.length < minKeepSize) {
            for (let k = 0; k < comp.length; k++) {
              bgMask[comp[k]] = 1;
            }
          }
        }
      }
    } catch {}

    // Measure interior luminance distribution to distinguish solid dark garments
    // from high-contrast multi-tone patterns (zebra print, black/white stripes, checks, florals).
    try {
      let coreR = 0, coreG = 0, coreB = 0, coreCount = 0;
      let sumLum = 0, sumLumSq = 0, lightCount = 0, darkCount = 0;
      const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 4000)));
      for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.8); y += step) {
        for (let x = Math.floor(w * 0.2); x < Math.floor(w * 0.8); x += step) {
          const p = y * w + x;
          if (!bgMask[p] && data[p * 4 + 3] >= 200) {
            const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            coreR += r;
            coreG += g;
            coreB += b;
            sumLum += lum;
            sumLumSq += lum * lum;
            if (lum >= 175) lightCount++;
            if (lum <= 95) darkCount++;
            coreCount++;
          }
        }
      }
      if (coreCount > 20) {
        coreR /= coreCount;
        coreG /= coreCount;
        coreB /= coreCount;
        const coreLum = sumLum / coreCount;
        const lightCoreFrac = lightCount / coreCount;
        const darkCoreFrac = darkCount / coreCount;

        // Count alternating light<->dark fabric transitions per interior scanline so solid dark blazers
        // or leather boots with a single neck-label/collar pocket NEVER misclassify as zebra/patterned fabric!
        let totalTransitions = 0;
        let scannedRows = 0;
        const rowStride = Math.max(2, Math.floor((h * 0.5) / 18));
        for (let ry = Math.floor(h * 0.28); ry < Math.floor(h * 0.78); ry += rowStride) {
          let prevTone = 0;
          let rowTrans = 0;
          let rowOpaque = 0;
          for (let rx = Math.floor(w * 0.22); rx < Math.floor(w * 0.78); rx += 2) {
            const rp = ry * w + rx;
            if (!bgMask[rp] && data[rp * 4 + 3] >= 200) {
              rowOpaque++;
              const rLum = 0.299 * data[rp * 4] + 0.587 * data[rp * 4 + 1] + 0.114 * data[rp * 4 + 2];
              const tone = rLum >= 165 ? 1 : (rLum <= 105 ? -1 : 0);
              if (tone !== 0) {
                if (prevTone !== 0 && tone !== prevTone) rowTrans++;
                prevTone = tone;
              }
            }
          }
          if (rowOpaque >= 12) {
            totalTransitions += rowTrans;
            scannedRows++;
          }
        }
        const altTransitionsPerRow = scannedRows > 0 ? (totalTransitions / scannedRows) : 0;

        isMultiTonePattern =
          Boolean(patterned) ||
          (altTransitionsPerRow >= 3.2 && lightCoreFrac >= 0.14 && darkCoreFrac >= 0.14);

        const coreChroma = Math.max(coreR, coreG, coreB) - Math.min(coreR, coreG, coreB);
        // Strip trapped bright studio background pockets between sleeves & torso on non-cutout photos
        // ONLY inside enclosed underarm flank zones (never across sleeve stripes or chest logos).
        if (!alreadyCutout && !isMultiTonePattern && (coreLum < 180 || coreChroma > 24)) {
          const flankYMin = Math.floor(h * 0.28);
          const flankYMax = Math.ceil(h * 0.85);
          const flankLXMin = Math.floor(w * 0.16);
          const flankLXMax = Math.ceil(w * 0.42);
          const flankRXMin = Math.floor(w * 0.58);
          const flankRXMax = Math.ceil(w * 0.84);
          const inFlankZone = (x, y) =>
            y >= flankYMin && y <= flankYMax &&
            ((x >= flankLXMin && x <= flankLXMax) || (x >= flankRXMin && x <= flankRXMax));
          const isStudioFringe = (p) => {
            const o = p * 4;
            const r = data[o], g = data[o + 1], b = data[o + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            const distCore = Math.hypot(r - coreR, g - coreG, b - coreB);
            return lum >= 220 && chroma <= 26 && distCore > 50;
          };
          const fQueue = new Int32Array(w * h);
          let fHead = 0;
          let fTail = 0;
          for (let y = flankYMin; y <= Math.min(h - 1, flankYMax); y++) {
            for (let x = flankLXMin; x <= Math.min(w - 1, flankRXMax); x++) {
              if (!inFlankZone(x, y)) continue;
              const p = y * w + x;
              if (bgMask[p]) continue;
              const touchesBg =
                (x > 0 && bgMask[p - 1]) ||
                (x < w - 1 && bgMask[p + 1]) ||
                (y > 0 && bgMask[p - w]) ||
                (y < h - 1 && bgMask[p + w]);
              if (touchesBg && isStudioFringe(p)) {
                bgMask[p] = 1;
                fQueue[fTail++] = p;
              }
            }
          }
          while (fHead < fTail) {
            const p = fQueue[fHead++];
            const x = p % w;
            const y = (p - x) / w;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || nx >= w || ny < 0 || ny >= h || !inFlankZone(nx, ny)) continue;
              const np = ny * w + nx;
              if (!bgMask[np] && isStudioFringe(np)) {
                bgMask[np] = 1;
                fQueue[fTail++] = np;
              }
            }
          }
        }
      }
    } catch {}

    let foundMinX = w, foundMaxX = 0, foundMinY = h, foundMaxY = 0;
    let sumR = 0, sumG = 0, sumB = 0, countDom = 0;

    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        const off = row + x * 4;
        if (!bgMask[y * w + x]) {
          if (x < foundMinX) foundMinX = x;
          if (x > foundMaxX) foundMaxX = x;
          if (y < foundMinY) foundMinY = y;
          if (y > foundMaxY) foundMaxY = y;

          // Sample genuine fabric / shoe leather
          sumR += data[off];
          sumG += data[off + 1];
          sumB += data[off + 2];
          countDom++;
        }
      }
    }

    if (foundMaxX > foundMinX && foundMaxY > foundMinY) {
      minX = foundMinX;
      maxX = foundMaxX;
      minY = foundMinY;
      maxY = foundMaxY;
    }

    if (countDom > 0) {
      const r = Math.round(sumR / countDom).toString(16).padStart(2, '0');
      const g = Math.round(sumG / countDom).toString(16).padStart(2, '0');
      const b = Math.round(sumB / countDom).toString(16).padStart(2, '0');
      dominantColor = `#${r}${g}${b}`;
    }
  }

  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

  // Read crop pixels ONCE into memory, run background removal, halo trim, and edge despill
  // in a single pass, and write back once (eliminating repeated GPU<->CPU getImageData stalls).
  let cleanCropImgData = null;
  try {
    cleanCropImgData = cropCtx.getImageData(0, 0, cropW, cropH);
    const eData = cleanCropImgData.data;

    // 1. Remove background, detached cutout shards, and studio fringes from the crop (keeps interior whites intact)
    if (imgData && bgMask) {
      for (let cy = 0; cy < cropH; cy++) {
        for (let cx = 0; cx < cropW; cx++) {
          if (bgMask[(minY + cy) * w + (minX + cx)]) {
            eData[(cy * cropW + cx) * 4 + 3] = 0;
          }
        }
      }
    }

    // 2. Trim only 1 pass of semi-transparent light fringe (< 200 alpha) without chewing into opaque details
    for (let pass = 0; pass < 1; pass++) {
      const kill = [];
      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          const p = y * cropW + x;
          const alpha = eData[p * 4 + 3];
          if (alpha === 0 || alpha >= 200) continue;
          const left = x > 0 ? eData[(p - 1) * 4 + 3] : 255;
          const right = x < cropW - 1 ? eData[(p + 1) * 4 + 3] : 255;
          const up = y > 0 ? eData[(p - cropW) * 4 + 3] : 255;
          const down = y < cropH - 1 ? eData[(p + cropW) * 4 + 3] : 255;
          if (Math.min(left, right, up, down) < 64) kill.push(p);
        }
      }
      for (let k = 0; k < kill.length; k++) {
        eData[kill[k] * 4 + 3] = 0;
      }
    }

    // 3. Per-row edge despill & light-fringe trim: clean only 1-2px of semi-transparent (< 210) AA studio fringe
    // without ever eroding opaque stripes, collar piping, or trims.
    if (!isMultiTonePattern) {
      for (let y = 0; y < cropH; y++) {
        const row = y * cropW;
        let x = 0;
        while (x < cropW) {
          while (x < cropW && eData[(row + x) * 4 + 3] < 32) x++;
          if (x >= cropW) break;
          const a = x;
          while (x < cropW && eData[(row + x) * 4 + 3] >= 32) x++;
          const b = x - 1;
          const span = b - a + 1;
          if (span < 16) continue;

          const d0 = Math.min(2, Math.floor(span * 0.05));
          const d1 = Math.max(d0 + 2, Math.min(18, Math.floor(span * 0.22)));

          let lR = 0, lG = 0, lB = 0, lN = 0;
          for (let cx = a + d0; cx <= Math.min(b, a + d1); cx++) {
            const o = (row + cx) * 4;
            if (eData[o + 3] >= 200) {
              lR += eData[o]; lG += eData[o + 1]; lB += eData[o + 2]; lN++;
            }
          }
          let rR = 0, rG = 0, rB = 0, rN = 0;
          for (let cx = Math.max(a, b - d1); cx <= b - d0; cx++) {
            const o = (row + cx) * 4;
            if (eData[o + 3] >= 200) {
              rR += eData[o]; rG += eData[o + 1]; rB += eData[o + 2]; rN++;
            }
          }

          if (lN > 0) {
            lR /= lN; lG /= lN; lB /= lN;
            const lLum = 0.299 * lR + 0.587 * lG + 0.114 * lB;
            const lChroma = Math.max(lR, lG, lB) - Math.min(lR, lG, lB);
            for (let cx = a; cx < a + d0; cx++) {
              const o = (row + cx) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - lLum > 28 && ch <= lChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }

          if (rN > 0) {
            rR /= rN; rG /= rN; rB /= rN;
            const rLum = 0.299 * rR + 0.587 * rG + 0.114 * rB;
            const rChroma = Math.max(rR, rG, rB) - Math.min(rR, rG, rB);
            for (let cx = b; cx > b - d0; cx--) {
              const o = (row + cx) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - rLum > 28 && ch <= rChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }
        }
      }

      // 3b. Per-column vertical bottom & top semi-transparent AA fringe cleanup (max 2px, never opaque features)
      for (let x = 0; x < cropW; x++) {
        let y = 0;
        while (y < cropH) {
          while (y < cropH && eData[(y * cropW + x) * 4 + 3] < 32) y++;
          if (y >= cropH) break;
          const aY = y;
          while (y < cropH && eData[(y * cropW + x) * 4 + 3] >= 32) y++;
          const bY = y - 1;
          const spanY = bY - aY + 1;
          if (spanY < 16) continue;

          const d0Y = Math.min(2, Math.floor(spanY * 0.05));
          const d1Y = Math.max(d0Y + 2, Math.min(18, Math.floor(spanY * 0.22)));

          let tR = 0, tG = 0, tB = 0, tN = 0;
          for (let cy = aY + d0Y; cy <= Math.min(bY, aY + d1Y); cy++) {
            const o = (cy * cropW + x) * 4;
            if (eData[o + 3] >= 200) {
              tR += eData[o]; tG += eData[o + 1]; tB += eData[o + 2]; tN++;
            }
          }
          let bR = 0, bG = 0, bB = 0, bN = 0;
          for (let cy = Math.max(aY, bY - d1Y); cy <= bY - d0Y; cy++) {
            const o = (cy * cropW + x) * 4;
            if (eData[o + 3] >= 200) {
              bR += eData[o]; bG += eData[o + 1]; bB += eData[o + 2]; bN++;
            }
          }

          if (tN > 0) {
            tR /= tN; tG /= tN; tB /= tN;
            const tLum = 0.299 * tR + 0.587 * tG + 0.114 * tB;
            const tChroma = Math.max(tR, tG, tB) - Math.min(tR, tG, tB);
            for (let cy = aY; cy < aY + d0Y; cy++) {
              const o = (cy * cropW + x) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - tLum > 26 && ch <= tChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }

          if (bN > 0) {
            bR /= bN; bG /= bN; bB /= bN;
            const bLum = 0.299 * bR + 0.587 * bG + 0.114 * bB;
            const bChroma = Math.max(bR, bG, bB) - Math.min(bR, bG, bB);
            for (let cy = bY; cy > bY - d0Y; cy--) {
              const o = (cy * cropW + x) * 4;
              if (eData[o + 3] >= 210) break;
              const r = eData[o], g = eData[o + 1], bl = eData[o + 2];
              const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
              const ch = Math.max(r, g, bl) - Math.min(r, g, bl);
              if (lum - bLum > 26 && ch <= bChroma + 14) {
                eData[o + 3] = 0;
              } else {
                break;
              }
            }
          }
        }
      }

      // 3c. Peel 1-3px opaque bright studio border halos & enclosed dark-garment cuff/slit hairlines
      stripOpaqueBrightStudioHalos(eData, cropW, cropH);
    }

    // 4. Tight post-despill bounding box trim so cleared drop-shadow bands never leave empty bottom/side stripes
    cropCtx.putImageData(cleanCropImgData, 0, 0);
    let tightMinX = cropW, tightMaxX = -1, tightMinY = cropH, tightMaxY = -1;
    for (let cy = 0; cy < cropH; cy++) {
      for (let cx = 0; cx < cropW; cx++) {
        if (eData[(cy * cropW + cx) * 4 + 3] >= 120) {
          if (cx < tightMinX) tightMinX = cx;
          if (cx > tightMaxX) tightMaxX = cx;
          if (cy < tightMinY) tightMinY = cy;
          if (cy > tightMaxY) tightMaxY = cy;
        }
      }
    }
    if (
      tightMaxX > tightMinX &&
      tightMaxY > tightMinY &&
      (tightMinX > 0 || tightMinY > 0 || tightMaxX < cropW - 1 || tightMaxY < cropH - 1)
    ) {
      const tw = tightMaxX - tightMinX + 1;
      const th = tightMaxY - tightMinY + 1;
      const tmp = document.createElement('canvas');
      tmp.width = tw;
      tmp.height = th;
      tmp.getContext('2d', { willReadFrequently: true }).drawImage(cropCanvas, tightMinX, tightMinY, tw, th, 0, 0, tw, th);
      cropCanvas.width = tw;
      cropCanvas.height = th;
      cropCtx.drawImage(tmp, 0, 0);
      cleanCropImgData = cropCtx.getImageData(0, 0, tw, th);
    }
  } catch {}

  const finalCropW = cropCanvas.width;
  const finalCropH = cropCanvas.height;

  const texture = new THREE.CanvasTexture(cropCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;

  const aspect = finalCropW / finalCropH;
  const hasSleeves = aspect > 0.80;

  let solidU = 0.5;
  let solidV = 0.5;
  // Footwear & top sleeve photo layouts: locate silhouette wings & shoes before edge padding
  const effW = finalCropW;
  const effH = finalCropH;
  let shoeLayout = { mode: aspect > 1.25 ? 'side' : 'top', toeLeft: true, boxes: null, box: null };
  let bagLayout = null;
  let gloveLayout = null;
  let beltLayout = null;
  let headwearLayout = null;
  let topUvLayout = null;
  try {
    const layoutData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    shoeLayout = extractShoePhotoLayout(layoutData, effW, effH);
    bagLayout = extractBagPhotoLayout(layoutData, effW, effH, dominantColor);
    gloveLayout = extractGlovePhotoLayout(layoutData, effW, effH);
    beltLayout = extractBeltPhotoLayout(layoutData, effW, effH, dominantColor);
    if (String(backSynthOptions?.rawSlot || '').toLowerCase() === 'headwear') {
      const N_BINS = 20;
      const binLums = Array.from({ length: N_BINS }, () => []);
      const binMinX = new Float32Array(N_BINS).fill(1);
      const binMaxX = new Float32Array(N_BINS).fill(0);
      const stepY = Math.max(1, Math.floor(effH / 120));
      const stepX = Math.max(1, Math.floor(effW / 120));
      for (let cy = 0; cy < effH; cy += stepY) {
        const vPos = 1.0 - cy / Math.max(1, effH - 1);
        const bi = Math.min(N_BINS - 1, Math.max(0, Math.floor(vPos * N_BINS)));
        for (let cx = 0; cx < effW; cx += stepX) {
          const idx = (cy * effW + cx) * 4;
          if (layoutData[idx + 3] < 40) continue;
          const lum = 0.299 * layoutData[idx] + 0.587 * layoutData[idx + 1] + 0.114 * layoutData[idx + 2];
          binLums[bi].push(lum);
          const uPos = cx / Math.max(1, effW - 1);
          if (uPos < binMinX[bi]) binMinX[bi] = uPos;
          if (uPos > binMaxX[bi]) binMaxX[bi] = uPos;
        }
      }
      const medAt = (arr) => {
        if (!arr.length) return -1;
        const s = arr.slice().sort((a, b) => a - b);
        return s[s.length >> 1];
      };
      const meds = binLums.map(medAt);
      const spans = binLums.map((_, bi) => Math.max(0, binMaxX[bi] - binMinX[bi]));
      // Find brightest cloth band in middle/brim range v in [0.40..0.70] (bins 8..13)
      let peakBin = 10;
      let peakLum = -1;
      for (let bi = 8; bi <= 13; bi++) {
        if (meds[bi] > peakLum && spans[bi] >= 0.30) {
          peakLum = meds[bi];
          peakBin = bi;
        }
      }
      let bLoBin = peakBin;
      let bHiBin = peakBin;
      if (peakLum >= 90) {
        while (bLoBin > 7 && meds[bLoBin - 1] >= peakLum * 0.72) bLoBin--;
        while (bHiBin < 14 && meds[bHiBin + 1] >= peakLum * 0.72) bHiBin++;
      }
      const vBrimLo = Math.max(0.38, bLoBin / N_BINS);
      const vBrimHi = Math.min(0.68, (bHiBin + 1) / N_BINS);
      // Compare lower cape region v in [0.10..0.38] (bins 2..7) against brim cloth brightness
      const botMeds = [];
      for (let bi = 2; bi <= 7; bi++) {
        if (meds[bi] >= 0 && spans[bi] >= 0.25) botMeds.push(meds[bi]);
      }
      const botLum = botMeds.length ? botMeds.reduce((a, b) => a + b, 0) / botMeds.length : -1;
      const hasDarkUnderCapeBottom = peakLum >= 120 && botLum >= 0 && botLum < peakLum * 0.62;
      let vCrownHi = 0.92;
      for (let bi = N_BINS - 1; bi >= 14; bi--) {
        if (meds[bi] >= 0 && spans[bi] >= 0.24) {
          vCrownHi = Math.min(0.95, (bi + 0.85) / N_BINS);
          break;
        }
      }
      const vCrownLo = Math.max(0.56, Math.min(0.68, vBrimHi - 0.03));
      headwearLayout = {
        vBrimLo,
        vBrimHi,
        vCrownLo,
        vCrownHi: Math.max(vCrownLo + 0.16, vCrownHi),
        hasDarkUnderCapeBottom,
      };
    }
    if (aspect > 0.35) {
      topUvLayout = extractTopPhotoUvLayout(layoutData, effW, effH);
    }
  } catch {
    // Keep default layout
  }

  try {
    const cData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    let sumOx = 0;
    let sumOy = 0;
    let countO = 0;
    const stride = Math.max(1, Math.floor(Math.min(effW, effH) / 64));
    for (let cy = 0; cy < effH; cy += stride) {
      const row = cy * effW * 4;
      for (let cx = 0; cx < effW; cx += stride) {
        if (cData[row + cx * 4 + 3] > 240) {
          sumOx += cx;
          sumOy += cy;
          countO++;
        }
      }
    }
    if (countO > 0) {
      let bestX = Math.round(sumOx / countO);
      let bestY = Math.round(sumOy / countO);
      const checkIdx = (Math.min(effH - 1, Math.max(0, bestY)) * effW + Math.min(effW - 1, Math.max(0, bestX))) * 4;
      if (cData[checkIdx + 3] <= 240) {
        // Centroid landed in an empty gap (e.g. between a pair of shoes or inside a neckline):
        // snap to the center of the first detected shoe box or nearest genuinely interior opaque pixel.
        if (shoeLayout.boxes?.length) {
          const b0 = shoeLayout.boxes[0];
          bestX = Math.round(((b0.u0 + b0.u1) * 0.5) * effW);
          bestY = Math.round((1.0 - (b0.v0 + b0.v1) * 0.5) * effH);
        } else {
          let bestDist = Infinity;
          for (let cy = 4; cy < effH - 4; cy += stride) {
            const row = cy * effW * 4;
            for (let cx = 4; cx < effW - 4; cx += stride) {
              if (cData[row + cx * 4 + 3] > 245) {
                const d2 = (cx - bestX) * (cx - bestX) + (cy - bestY) * (cy - bestY);
                if (d2 < bestDist) {
                  bestDist = d2;
                  bestX = cx;
                  bestY = cy;
                }
              }
            }
          }
        }
      }
      solidU = Math.max(0.02, Math.min(0.98, bestX / effW));
      solidV = Math.max(0.02, Math.min(0.98, 1.0 - (bestY / effH)));
    }
  } catch {
    solidU = 0.5;
    solidV = 0.5;
  }

  // Seamless repeating interior fabric tile (excludes buttons, pockets, cuffs, and outer edges):
  // powers isotropic 3D sleeve & side-flank pattern continuity AND clean back-sheet detail inpainting.
  let fabricTileResult = null;
  try {
    fabricTileResult = buildFabricTileTexture(cropCanvas, topUvLayout, dominantColor);
  } catch {
    fabricTileResult = null;
  }
  const fabricTile = fabricTileResult?.tile || null;
  const fabricTileTexture = fabricTileResult?.texture || null;
  const fabricTileMeta = fabricTileResult?.meta || null;
  let collarTexture = null;
  try {
    collarTexture = buildCollarTexture(cropCanvas, fabricTileResult, topUvLayout, dominantColor);
  } catch {
    collarTexture = null;
  }
  let hoodTexture = null;
  try {
    const slotLower = String(backSynthOptions?.rawSlot || '').toLowerCase();
    if (slotLower === 'top' || slotLower === 'outerwear' || topUvLayout?.hasProtrudingHood) {
      hoodTexture = buildHoodTexture(cropCanvas, fabricTileResult, topUvLayout, dominantColor, cleanCropImgData);
    }
  } catch {
    hoodTexture = null;
  }

  // Back sheet texture: synthesize FIRST from the pristine un-padded cropCanvas
  // so margins are genuinely transparent and flank analysis never samples filled margin bands!
  let backTexture = null;
  try {
    backTexture = buildBackTexture({
      frontCanvas: cropCanvas,
      backCanvas: null,
      dominantColor,
      backSynthOptions,
      fabricTile,
      topUvLayout,
    });
  } catch {
    backTexture = null;
  }

  // Gap-free variant for clothing shells:
  // Fills interior holes (armhole cutouts, inner wedges) and transparent margins
  // with clean edge fabric color/repeating cloth tile. NEVER mirrors interior graphics into margins!
  let filledTexture = null;
  let fillCanvas = null;
  try {
    fillCanvas = document.createElement('canvas');
    fillCanvas.width = effW;
    fillCanvas.height = effH;
    const fctx = fillCanvas.getContext('2d', { willReadFrequently: true });
    fctx.drawImage(cropCanvas, 0, 0);
    fillTransparentCanvasMargins(
      fillCanvas,
      dominantColor,
      isMultiTonePattern || Boolean(fabricTile?.isPatterned),
      fabricTile,
      {
        isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
        preserveNeckKeyhole: backSynthOptions?.rawSlot !== 'bottom',
      }
    );

    filledTexture = new THREE.CanvasTexture(fillCanvas);
    filledTexture.colorSpace = THREE.SRGBColorSpace;
    filledTexture.wrapS = THREE.ClampToEdgeWrapping;
    filledTexture.wrapT = THREE.ClampToEdgeWrapping;
    filledTexture.generateMipmaps = true;
    filledTexture.minFilter = THREE.LinearMipmapLinearFilter;
    filledTexture.magFilter = THREE.LinearFilter;
    filledTexture.anisotropy = 4;
    filledTexture.needsUpdate = true;
  } catch {
    filledTexture = null;
  }

  // Opaque variant (transparent pixels filled seamlessly with edge leather/fabric colour)
  const opaqueCanvas = document.createElement('canvas');
  opaqueCanvas.width = effW;
  opaqueCanvas.height = effH;
  const opaqueCtx = opaqueCanvas.getContext('2d', { willReadFrequently: true });
  opaqueCtx.drawImage(cropCanvas, 0, 0);
  fillTransparentCanvasMargins(
    opaqueCanvas,
    dominantColor,
    isMultiTonePattern || Boolean(fabricTile?.isPatterned),
    fabricTile,
    {
      isColorBlockedSleeves: Boolean(topUvLayout?.isColorBlockedSleeves),
      preserveNeckKeyhole: backSynthOptions?.rawSlot !== 'bottom',
    }
  );
  const opaqueTexture = new THREE.CanvasTexture(opaqueCanvas);
  opaqueTexture.colorSpace = THREE.SRGBColorSpace;
  opaqueTexture.wrapS = THREE.ClampToEdgeWrapping;
  opaqueTexture.wrapT = THREE.ClampToEdgeWrapping;
  opaqueTexture.anisotropy = 4;
  opaqueTexture.needsUpdate = true;

  // Silhouette mask (grid resolution) + colour statistics for the silhouette shell builder:
  // Extract from the clean, un-padded cutout BEFORE edge padding so detached shards or
  // padded borders never bloat the 3D silhouette or trigger false leg splits.
  let shellMask = null;
  let canvasStats = null;
  try {
    const sData = cleanCropImgData ? cleanCropImgData.data : cropCtx.getImageData(0, 0, effW, effH).data;
    const alpha = new Uint8Array(effW * effH);
    for (let p = 0; p < alpha.length; p++) alpha[p] = sData[p * 4 + 3];

    const { nx, ny } = chooseGridResolution(aspect);
    shellMask = {
      mask: resampleAlphaMask(alpha, effW, effH, nx, ny),
      runsByRow: extractRowRuns(alpha, effW, effH, nx, ny),
      nx,
      ny,
    };
    canvasStats = computeCanvasStats(cropCanvas);

    // Gently mirror-pad edge RGB outward by a few pixels AFTER mask & backTexture extraction
    // so UV boundary vertices never sample transparent edge pixels.
    mirrorPadEdges(cropCanvas, 4);
    dilateCanvasEdges(cropCanvas, 2);
    texture.needsUpdate = true;
  } catch {
    shellMask = null;
  }

  const res = {
    texture,
    backTexture,
    opaqueTexture,
    filledTexture,
    fabricTileTexture,
    fabricTileMeta,
    collarTexture,
    hoodTexture,
    dominantColor,
    hasSleeves,
    aspect,
    solidU,
    solidV,
    canvas: cropCanvas,
    cleanCropImgData,
    fillCanvas: fillCanvas || cropCanvas,
    shellMask,
    canvasStats,
    topUvLayout,
    shoeLayout: { ...shoeLayout, solidU, solidV },
    bagLayout,
    gloveLayout,
    beltLayout,
    headwearLayout,
    bounds: {
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      hasSleeves,
    },
  };

  setTextureCache(cacheKey, res);
  return res;
}

const DEFAULT_GARMENT_TEXTURE_STATE = {
  texture: null,
  opaqueTexture: null,
  filledTexture: null,
  dominantColor: '#CBD5E1',
  hasSleeves: true,
  aspect: 1.0,
  solidU: 0.5,
  solidV: 0.5,
  topUvLayout: null,
  headwearLayout: null,
  headwearAtlasTexture: null,
  multiViewBeltStrapTexture: null,
  backTexture: null,
  fabricTileTexture: null,
  fabricTileMeta: null,
  collarTexture: null,
  hoodTexture: null,
  backSource: null,
  sideShoeImgData: null,
  sideShoeLayout: null,
  backShoeImgData: null,
  backShoeLayout: null,
  cleanCropImgData: null,
  ready: false,
  bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
};

function useGarmentTexture(url, extraUrls = [], patterned = false, backSynthOptions = {}, extraViewMeta = null) {
  const synthMode = backSynthOptions?.mode || 'auto';
  const synthSlot = backSynthOptions?.rawSlot || 'top';
  const synthPreserve = Boolean(backSynthOptions?.preserveSurface);

  const [data, setData] = useState(() => {
    if (!url) {
      return { ...DEFAULT_GARMENT_TEXTURE_STATE, ready: true };
    }
    const cacheKey = buildTextureCacheKey(url, patterned, {
      mode: synthMode,
      rawSlot: synthSlot,
      preserveSurface: synthPreserve,
    });
    const cached = textureCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        backTexture: cached.backTexture || null,
        hoodTexture: cached.hoodTexture || null,
        headwearAtlasTexture: null,
        multiViewBeltStrapTexture: null,
        backSource: 'front-aligned',
        ready: true,
      };
    }
    return DEFAULT_GARMENT_TEXTURE_STATE;
  });
  const extraKey = (extraUrls || []).filter(Boolean).join('|');
  const extraMetaKey = extraViewMeta ? JSON.stringify(extraViewMeta) : '';

  useEffect(() => {
    const resolvedSynthOpts = {
      mode: synthMode,
      rawSlot: synthSlot,
      preserveSurface: synthPreserve,
    };
    let mounted = true;
    if (!url) {
      setData({
        texture: null,
        opaqueTexture: null,
        filledTexture: null,
        dominantColor: '#CBD5E1',
        hasSleeves: true,
        aspect: 1.0,
        solidU: 0.5,
        solidV: 0.5,
        topUvLayout: null,
        headwearLayout: null,
        headwearAtlasTexture: null,
        multiViewBeltStrapTexture: null,
        backTexture: null,
        backSource: null,
        sideShoeImgData: null,
        sideShoeLayout: null,
        backShoeImgData: null,
        backShoeLayout: null,
        cleanCropImgData: null,
        ready: true,
        bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
      });
      return undefined;
    }

    fetchAndCropTexture(url, patterned, resolvedSynthOpts)
      .then(async (res) => {
        if (!mounted) return;
        if (!res) throw new Error('fetchAndCropTexture returned null');
        setData({
          ...res,
          headwearAtlasTexture: null,
          multiViewBeltStrapTexture: null,
          backTexture: res.backTexture || null,
          backSource: 'front-aligned',
          ready: true,
        });

        // ── Item group: inspect all additional POV images (back, leftSide, rightSide, top) ──
        if (!res.canvas || !res.shellMask) return;
        let backCanvas = null;
        let sideShoeImgData = null;
        let sideShoeLayout = null;
        let backShoeImgData = null;
        let backShoeLayout = null;
        const candidates = extraKey ? extraKey.split('|') : [];
        const parsedMeta = extraMetaKey ? JSON.parse(extraMetaKey) : null;
        const loadedViews = [];
        for (const u of candidates) {
          if (!u || u === url) continue;
          try {
            const other = await fetchAndCropTexture(u, patterned, resolvedSynthOpts);
            if (!other?.canvas) continue;
            const hintText = [parsedMeta?.[u], u].filter(Boolean).join(' ');
            const viewRole = classifyGroupView(res.canvasStats, other.canvasStats, hintText, { inItemGroup: true });
            if (synthSlot === 'shoes') {
              if (!sideShoeImgData && other.shoeLayout?.mode === 'side') {
                sideShoeImgData = other.cleanCropImgData || null;
                sideShoeLayout = other.shoeLayout;
              } else if (!backShoeImgData && other.shoeLayout?.mode !== 'side' && other.cleanCropImgData) {
                const bBoxes = other.shoeLayout?.boxes;
                const isStandingBackPair = other.shoeLayout?.mode === 'pair' && Array.isArray(bBoxes) && bBoxes.length >= 2
                  && (bBoxes[1].u0 - bBoxes[0].u1 >= 0.06)
                  && bBoxes.every((bx) => {
                    const bw = bx?.pixelBox ? (bx.pixelBox.px1 - bx.pixelBox.px0 + 1) : ((bx.u1 - bx.u0) * (other.cleanCropImgData.width || 1));
                    const bh = bx?.pixelBox ? (bx.pixelBox.py1 - bx.pixelBox.py0 + 1) : ((bx.v1 - bx.v0) * (other.cleanCropImgData.height || 1));
                    const asp = bw / Math.max(1, bh);
                    return asp >= 0.38 && asp <= 0.95;
                  });
                const singleAsp = Number.isFinite(other.aspect)
                  ? other.aspect
                  : (other.cleanCropImgData.width / Math.max(1, other.cleanCropImgData.height));
                const isStandingSingleHeel = other.shoeLayout?.mode === 'top' && singleAsp >= 0.42 && singleAsp <= 0.95 && viewRole !== 'front';
                if (viewRole === 'back' || /(?:back|rear|heel)/i.test(hintText) || isStandingBackPair || isStandingSingleHeel) {
                  backShoeImgData = other.cleanCropImgData;
                  backShoeLayout = other.shoeLayout;
                }
              }
            } else {
              loadedViews.push({
                url: u,
                other,
                stats: other.canvasStats,
                shellMask: other.shellMask,
                hintText,
              });
            }
          } catch {
            // ignore unusable view
          }
        }
        if (!mounted) return;

        let resolvedViews = { back: null, leftSide: null, rightSide: null, top: null };
        if (synthSlot !== 'shoes' && loadedViews.length > 0) {
          resolvedViews = resolveGroupViews(res.canvasStats, loadedViews);
          if (resolvedViews.back?.other) {
            backCanvas = resolvedViews.back.other.fillCanvas || resolvedViews.back.other.canvas;
          }
        }

        const hasMultiNonShoeViews = Boolean(
          resolvedViews.back || resolvedViews.leftSide || resolvedViews.rightSide || resolvedViews.top
        );
        if (!hasMultiNonShoeViews && !backCanvas && !sideShoeImgData && !backShoeImgData) return;

        const multiViewTex = (synthSlot !== 'shoes' && hasMultiNonShoeViews)
          ? buildMultiViewGarmentTextures({
              slot: synthSlot,
              frontSource: res.fillCanvas || res.canvas,
              backSource: resolvedViews.back?.other?.fillCanvas || resolvedViews.back?.other?.canvas || null,
              leftSideSource: resolvedViews.leftSide?.other?.fillCanvas || resolvedViews.leftSide?.other?.canvas || null,
              rightSideSource: resolvedViews.rightSide?.other?.fillCanvas || resolvedViews.rightSide?.other?.canvas || null,
              topSource: resolvedViews.top?.other?.fillCanvas || resolvedViews.top?.other?.canvas || null,
              dominantColor: res.dominantColor,
            })
          : null;

        const nextBackTexture = multiViewTex?.backTexture
          || (backCanvas
            ? buildBackTexture({
                frontCanvas: res.canvas,
                backCanvas,
                dominantColor: res.dominantColor,
                backSynthOptions: resolvedSynthOpts,
              })
            : null);

        setData((prev) => (prev.texture === res.texture
          ? {
              ...prev,
              headwearAtlasTexture: multiViewTex?.headwearAtlasTexture || prev.headwearAtlasTexture,
              headwearLayout: multiViewTex?.headwearAtlasMeta
                ? { ...(prev.headwearLayout || {}), ...multiViewTex.headwearAtlasMeta }
                : prev.headwearLayout,
              multiViewBeltStrapTexture: multiViewTex?.beltStrapTexture || prev.multiViewBeltStrapTexture,
              fabricTileTexture: multiViewTex?.sideTileTexture || prev.fabricTileTexture,
              backTexture: nextBackTexture || prev.backTexture,
              backSource: (backCanvas || multiViewTex?.usedRealBackPhoto) ? 'photo' : prev.backSource,
              sideShoeImgData: sideShoeImgData || prev.sideShoeImgData,
              sideShoeLayout: sideShoeLayout || prev.sideShoeLayout,
              backShoeImgData: backShoeImgData || prev.backShoeImgData,
              backShoeLayout: backShoeLayout || prev.backShoeLayout,
            }
          : prev));
      })
      .catch(() => {
        // Fallback standard texture loader
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        loader.load(
          url,
          (tex) => {
            if (!mounted) return;
            tex.colorSpace = THREE.SRGBColorSpace;
            setData({
              texture: tex,
              opaqueTexture: tex,
              filledTexture: tex,
              dominantColor: '#CBD5E1',
              hasSleeves: true,
              aspect: 1.0,
              solidU: 0.5,
              solidV: 0.5,
              topUvLayout: null,
              backTexture: null,
              backSource: null,
              ready: true,
              bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
            });
          },
          undefined,
          (err) => {
            if (!mounted) return;
            console.warn('[useGarmentTexture] TextureLoader fallback failed for', url, err);
            setData((prev) => ({
              ...prev,
              ready: true,
              texture: null,
            }));
          }
        );
      });

    return () => {
      mounted = false;
    };
  }, [url, extraKey, extraMetaKey, patterned, synthMode, synthSlot, synthPreserve]);

  return data;
}

export function useShoePhotoLayout(url, patterned = false) {
  const [shoeLayout, setShoeLayout] = useState(null);

  useEffect(() => {
    let mounted = true;
    if (!url) {
      setShoeLayout(null);
      return undefined;
    }
    fetchAndCropTexture(url, patterned)
      .then((res) => {
        if (mounted) setShoeLayout(res?.shoeLayout || null);
      })
      .catch(() => {
        if (mounted) setShoeLayout(null);
      });
    return () => {
      mounted = false;
    };
  }, [url, patterned]);

  return shoeLayout;
}

// ─── Sleeve Classification & Length Resolution ───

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
 * Creates 3D Top or Outerwear geometry with anatomically contoured torso shell
 * wrapping seamlessly 360° around the avatar's body AND left/right sleeve shells.
 */
export function createAnatomicalTopGeometry({
  isMale = false,
  hasSleeves = true,
  sleeveFactor = 1.0,
  yTop = isMale ? 1.53 : 1.47,
  yBottom = isMale ? 0.88 : 0.84,
  layerOffset = 0.015,
  uSwatch = 0.50,
  vSwatch = 0.50,
  standalone = false,
  isTucked = false,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];

  // 1. Torso Shell (wrapping 360° continuously around collar, chest, waist, and hips)
  const ny = 20;
  const nx = 28;
  const yShoulder = isMale ? 1.48 : 1.42;
  const yWaistTop = isMale ? 1.095 : 1.065;
  const effBottom = isTucked ? (isMale ? 1.03 : 1.00) : yBottom;
  const hasAnySleeve = hasSleeves && sleeveFactor > 0.05;

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny;
    const y = yTop - vNorm * (yTop - effBottom);
    const slice = getTorsoSlice(y, isMale);

    const uTuck = (isTucked && y <= yWaistTop) ? Math.min(1.0, Math.max(0.0, (yWaistTop - y) / Math.max(0.01, yWaistTop - effBottom))) : 0;
    const effOffset = isTucked && y <= yWaistTop ? (layerOffset * (1 - uTuck) + 0.001 * uTuck) : layerOffset;
    const scaleRad = 1.0 - (isTucked ? 0.06 * uTuck : 0);
    const rx = (slice.rx + effOffset) * scaleRad;
    const rz = (slice.rz + effOffset) * scaleRad;
    const cz = slice.cz;

    // vTex runs from 0.98 (collar) to 0.02 (bottom hem)
    const vTex = 0.98 - vNorm * 0.94;

    // Anatomical trapezoid UV mapping: collar to shoulder flare
    let uLeft, uRight;
    if (y >= yShoulder) {
      const tNeck = (y - yShoulder) / Math.max(0.01, yTop - yShoulder);
      uLeft = 0.22 + tNeck * (0.41 - 0.22);
      uRight = 0.78 - tNeck * (0.78 - 0.59);
    } else {
      uLeft = hasAnySleeve ? 0.20 : 0.05;
      uRight = hasAnySleeve ? 0.80 : 0.95;
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      // theta: -PI (back center) -> -PI/2 (left flank) -> 0 (front center) -> +PI/2 (right flank) -> +PI (back center)
      const theta = -Math.PI + uFrac * 2 * Math.PI;

      const x = rx * Math.sin(theta);
      const isFront = Math.cos(theta) >= 0;

      // Anatomical bust / chest & belly projection guaranteeing zero penetration
      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = (y >= 1.12 && y <= 1.34 && !isMale) ? 0.026 * bustFactor : 0.0;
      const frontCos = Math.pow(Math.max(0, Math.cos(theta)), 0.65);
      const rzFrontEff = ((slice.rzFront || slice.rz) + effOffset) * scaleRad;
      const rzBackEff = ((slice.rzBack || slice.rz) + effOffset) * scaleRad;
      const backEase = 0.012 * (1 - uTuck);
      const z = isFront
        ? cz + (rzFrontEff + bustBulge) * frontCos
        : cz - (rzBackEff + backEase) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      // Continuous 360° UV projection: front and back views share the same texture and pattern
      // without side-flank UV jumps or tears.
      const uT = uLeft + ((Math.sin(theta) + 1) * 0.5) * (uRight - uLeft);
      uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nx;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2. Left & Right Sleeves (tailored elliptical contours, continuous shoulder-armscye bridge)
  if (hasAnySleeve) {
    const sides = [-1, 1]; // Left (-X), Right (+X)
    const nySleeve = Math.max(5, Math.round(10 * Math.min(1.0, sleeveFactor * 1.5)));
    const nxSleeve = 16;

    const yArmStart = isMale ? 1.45 : 1.40;
    const fullYArmEnd = isMale ? 1.069 : 0.956;
    const yArmEnd = yArmStart - sleeveFactor * (yArmStart - fullYArmEnd);

    // Seamless shoulder-to-armscye bridge with ZERO void or gap:
    const shoulderRx = (isMale ? 0.205 : 0.185) + layerOffset * 0.4;
    const xArmStart = shoulderRx - 0.005;
    const fullXArmEnd = isMale ? 0.355 : 0.325;
    const xArmEnd = xArmStart + sleeveFactor * (fullXArmEnd - xArmStart);

    const fullZArmEnd = isMale ? 0.012 : 0.009;
    const zArmEnd = 0.020 + sleeveFactor * (fullZArmEnd - 0.020);

    // Slim, tailored sleeve radii (eliminates barrel appearance)
    const rArmStart = 0.054 + Math.min(0.010, layerOffset * 0.3);
    const fullRArmEnd = 0.038 + Math.min(0.008, layerOffset * 0.2);
    const rArmEnd = rArmStart - sleeveFactor * (rArmStart - fullRArmEnd);

    // Sleeve UV runs from shoulder seam (0.85) down to cuff in the 2D photo
    const vCuff = 0.85 - sleeveFactor * (0.85 - 0.15);
    const uCuffOffset = sleeveFactor * (0.23 - 0.08);

    sides.forEach((side) => {
      const startIdx = verts.length / 3;

      for (let i = 0; i <= nySleeve; i++) {
        const t = i / nySleeve;
        const yArm = yArmStart - t * (yArmStart - yArmEnd);
        const xArm = side * (xArmStart + t * (xArmEnd - xArmStart));
        const zArm = 0.020 + t * (zArmEnd - 0.020);
        const rArm = rArmStart - t * (rArmStart - rArmEnd);
        const rx = rArm * 0.88; // Elliptical tailored cross-section
        const rz = rArm * 1.05;

        const vTex = 0.85 - t * (0.85 - vCuff);
        const uCenter = side === -1
          ? 0.20 - t * uCuffOffset
          : 0.80 + t * uCuffOffset;

        for (let j = 0; j <= nxSleeve; j++) {
          const uFrac = j / nxSleeve;
          const theta = -Math.PI + uFrac * 2 * Math.PI;
          const x = xArm + rx * Math.sin(theta);
          const y = yArm;
          const z = zArm + rz * Math.cos(theta);
          verts.push(x, y, z);

          const uArm = uCenter + Math.sin(theta) * 0.09 * Math.min(1.0, sleeveFactor);
          uvs.push(Math.max(0.01, Math.min(0.99, uArm)), Math.max(0.01, Math.min(0.99, vTex)));
        }
      }

      for (let i = 0; i < nySleeve; i++) {
        for (let j = 0; j < nxSleeve; j++) {
          const a = startIdx + i * (nxSleeve + 1) + j;
          const b = a + 1;
          const c = a + (nxSleeve + 1);
          const d = c + 1;
          const uFracMid = (j + 0.5) / nxSleeve;
          const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) {
            frontIndices.push(a, c, b, b, c, d);
          } else {
            backIndices.push(a, c, b, b, c, d);
          }
        }
      }

      // Manifold cuff end-cap (sealed cap vertex at cuff center)
      const cuffCenterIdx = verts.length / 3;
      const yCuffCenter = yArmEnd;
      const xCuffCenter = side * xArmEnd;
      const zCuffCenter = zArmEnd;
      verts.push(xCuffCenter, yCuffCenter, zCuffCenter);
      uvs.push(side === 1 ? 0.85 : 0.15, vCuff);

      const cuffRingStart = startIdx + nySleeve * (nxSleeve + 1);
      for (let j = 0; j < nxSleeve; j++) {
        const v0 = cuffRingStart + j;
        const v1 = cuffRingStart + j + 1;
        const uFracMid = (j + 0.5) / nxSleeve;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(v0, v1, cuffCenterIdx);
        } else {
          backIndices.push(v0, v1, cuffCenterIdx);
        }
      }
    });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

export const createAnatomicalTorsoGeometry = (opts) => createAnatomicalTopGeometry(opts);

/**
 * Creates 3D Dress geometry combining a contoured bodice and a flared lower skirt shell
 * that wraps around the avatar's body in 3D down past the knees.
 */
export function createAnatomicalDressGeometry({
  isMale = false,
  hasSleeves = false,
  sleeveFactor = 1.0,
  yTop = isMale ? 1.53 : 1.47,
  yBottom = 0.50,
  layerOffset = 0.018,
  uSwatch = 0.50,
  vSwatch = 0.50,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];

  // 1. Bodice & Flared Skirt 360° Shell
  const ny = 22;
  const nx = 26;
  const yShoulder = isMale ? 1.48 : 1.42;

  for (let i = 0; i <= ny; i++) {
    const vNorm = i / ny;
    const y = yTop - vNorm * (yTop - yBottom);
    const slice = getTorsoSlice(Math.max(0.84, y), isMale);

    let rx = slice.rx + layerOffset;
    let rz = slice.rz + layerOffset;
    const cz = slice.cz;

    // Flare skirt naturally below hips (y < 0.84)
    if (y < 0.84) {
      const flareRatio = Math.pow((0.84 - y) / (0.84 - yBottom), 1.15);
      rx += flareRatio * 0.14;
      rz += flareRatio * 0.10;
    }

    const vTex = 0.98 - vNorm * 0.94;

    let uLeft, uRight;
    if (y >= yShoulder) {
      const tNeck = (y - yShoulder) / Math.max(0.01, yTop - yShoulder);
      uLeft = 0.12 + tNeck * (0.35 - 0.12);
      uRight = 0.88 - tNeck * (0.88 - 0.65);
    } else {
      uLeft = hasSleeves ? 0.20 : 0.05;
      uRight = hasSleeves ? 0.80 : 0.95;
    }

    for (let j = 0; j <= nx; j++) {
      const uFrac = j / nx;
      const theta = -Math.PI + uFrac * 2 * Math.PI;

      const x = rx * Math.sin(theta);
      const isFront = Math.cos(theta) >= 0;

      // Anatomical bust / chest & belly projection
      const bustFactor = Math.max(0, Math.cos(theta * 1.3));
      const bustBulge = (y >= 1.12 && y <= 1.34 && !isMale) ? 0.026 * bustFactor : 0.0;
      const frontCos = Math.pow(Math.max(0, Math.cos(theta)), 0.65);
      const rzFrontEff = (slice.rzFront || rz) + layerOffset;
      const rzBackEff = (slice.rzBack || rz) + layerOffset;
      const z = isFront
        ? cz + (rzFrontEff + bustBulge) * frontCos
        : cz - (rzBackEff + 0.012) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      const uT = uLeft + ((Math.sin(theta) + 1) * 0.5) * (uRight - uLeft);
      uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nx; j++) {
      const a = i * (nx + 1) + j;
      const b = a + 1;
      const c = a + (nx + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nx;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2. Dress Sleeves (if dress has sleeves)
  const hasAnyDressSleeve = hasSleeves && sleeveFactor > 0.05;
  if (hasAnyDressSleeve) {
    const sides = [-1, 1];
    const nySleeve = Math.max(4, Math.round(10 * Math.min(1.0, sleeveFactor * 1.5)));
    const nxSleeve = 12;

    const yArmStart = isMale ? 1.48 : 1.42;
    const fullYArmEnd = isMale ? 0.96 : 0.90;
    const yArmEnd = yArmStart - sleeveFactor * (yArmStart - fullYArmEnd);

    const shoulderRx = (isMale ? 0.195 : 0.170) + layerOffset * 0.4;
    const xArmStart = shoulderRx + 0.015;
    const fullXArmEnd = isMale ? 0.355 : 0.325;
    const xArmEnd = xArmStart + sleeveFactor * (fullXArmEnd - xArmStart);

    const fullZArmEnd = 0.040;
    const zArmEnd = 0.020 + sleeveFactor * (fullZArmEnd - 0.020);

    const rArmStart = 0.060 + layerOffset;
    const fullRArmEnd = 0.042 + layerOffset;
    const rArmEnd = rArmStart - sleeveFactor * (rArmStart - fullRArmEnd);

    const vCuff = 0.85 - sleeveFactor * (0.85 - 0.20);
    const uCuffOffset = sleeveFactor * (0.23 - 0.08);

    sides.forEach((side) => {
      const startIdx = verts.length / 3;

      for (let i = 0; i <= nySleeve; i++) {
        const t = i / nySleeve;
        const yArm = yArmStart - t * (yArmStart - yArmEnd);
        const xArm = side * (xArmStart + t * (xArmEnd - xArmStart));
        const zArm = 0.020 + t * (zArmEnd - 0.020);
        const rArm = rArmStart - t * (rArmStart - rArmEnd);
        const vTex = 0.85 - t * (0.85 - vCuff);
        const uCenter = side === -1
          ? 0.23 - t * uCuffOffset
          : 0.77 + t * uCuffOffset;

        for (let j = 0; j <= nxSleeve; j++) {
          const uFrac = j / nxSleeve;
          const theta = -Math.PI + uFrac * 2 * Math.PI;
          const x = xArm + rArm * Math.sin(theta);
          const y = yArm;
          const z = zArm + rArm * Math.cos(theta);
          verts.push(x, y, z);

          const uArm = uCenter + ((Math.sin(theta) + 1) * 0.5 - 0.5) * (0.14 * Math.min(1.0, sleeveFactor * 1.3));
          uvs.push(Math.max(0.01, Math.min(0.99, uArm)), Math.max(0.01, Math.min(0.99, vTex)));
        }
      }

      for (let i = 0; i < nySleeve; i++) {
        for (let j = 0; j < nxSleeve; j++) {
          const a = startIdx + i * (nxSleeve + 1) + j;
          const b = a + 1;
          const c = a + (nxSleeve + 1);
          const d = c + 1;
          const uFracMid = (j + 0.5) / nxSleeve;
          const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) {
            frontIndices.push(a, c, b, b, c, d);
          } else {
            backIndices.push(a, c, b, b, c, d);
          }
        }
      }
    });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

export function createAnatomicalBottomGeometry({
  isMale = false,
  isSkirt = false,
  isShorts = false,
  yTop = 1.05,
  yHem = 0.10,
  layerOffset = 0.014,
  uSwatch = 0.50,
  vSwatch = 0.50,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];

  // A. SKIRT MODE
  if (isSkirt) {
    const ny = 18;
    const nx = 28;
    const waistSlice = getTorsoSlice(yTop, isMale);
    const waistOff = Math.min(layerOffset, 0.0018); // <= 2mm physical fabric thickness at waistline
    const rxWaist = (waistSlice ? waistSlice.rx : 0.145) + waistOff;
    const rzFrontWaist = (waistSlice ? (waistSlice.rzFront || waistSlice.rz) : 0.095) + waistOff;
    const rzBackWaist = (waistSlice ? (waistSlice.rzBack || waistSlice.rz) : 0.095) + waistOff;
    const cz = waistSlice ? waistSlice.cz : 0.020;

    for (let i = 0; i <= ny; i++) {
      const vNorm = i / ny;
      const y = yTop - vNorm * (yTop - yHem);
      const bodySlice = getTorsoSlice(Math.max(0.50, y), isMale);

      // Smooth A-line contour anchored to exact waist circumference (<= 2mm thick at waist)
      const flareRatio = Math.pow(vNorm, 1.15);
      const rx = Math.max((bodySlice ? bodySlice.rx : rxWaist) + waistOff, rxWaist + flareRatio * 0.08);
      const rzFront = Math.max((bodySlice ? (bodySlice.rzFront || bodySlice.rz) : rzFrontWaist) + waistOff, rzFrontWaist + flareRatio * 0.05);
      const rzBack = Math.max((bodySlice ? (bodySlice.rzBack || bodySlice.rz) : rzBackWaist) + waistOff, rzBackWaist + flareRatio * 0.05);

      const vTex = 1.0 - vNorm;

      for (let j = 0; j <= nx; j++) {
        const uFrac = j / nx;
        const theta = -Math.PI + uFrac * 2 * Math.PI;
        const x = rx * Math.sin(theta);
        const isFront = Math.cos(theta) >= 0;
        const z = isFront
          ? cz + rzFront * Math.cos(theta)
          : cz - rzBack * Math.abs(Math.cos(theta));
        verts.push(x, y, z);

        // Continuous 360° UV mapping so front and back views share the skirt texture & pattern
        const uT = 0.5 + Math.sin(theta) * 0.42;
        uvs.push(Math.max(0.01, Math.min(0.99, uT)), Math.max(0.01, Math.min(0.99, vTex)));
      }
    }

    const frontIndices = [];
    const backIndices = [];

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        const uFracMid = (j + 0.5) / nx;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
        }
      }
    }

    const allIndices = [...frontIndices, ...backIndices];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
    geo.clearGroups();
    geo.addGroup(0, frontIndices.length, 0);
    geo.addGroup(frontIndices.length, backIndices.length, 1);
    geo.computeVertexNormals();
    return geo;
  }

  // B. PANTS / JEANS / TROUSERS / SHORTS MODE
  // Strict Waist & Crotch Anchor:
  // 1) Unified 360° pelvis shell from waistband (yWaist) down to crotch line (yCrotch).
  //    Pants can NEVER bifurcate or split higher than the crotch line.
  // 2) Bifurcated left/right leg cylinders exclusively from yCrotch down to yAnkle.
  const yWaist = yTop;
  const yCrotch = isMale ? 0.86 : 0.82;
  const yAnkle = isShorts ? (isMale ? 0.58 : 0.54) : Math.min(yHem, yCrotch - 0.06);

  // 1) Upper Pelvis & Waistband Shell (yWaist -> yCrotch)
  const nyPelvis = 8;
  const nxPelvis = 28;
  const pelvisStartIdx = verts.length / 3;
  const pelvisTexSpan = Math.min(0.42, Math.max(0.22, (yWaist - yCrotch) / Math.max(0.18, yWaist - yAnkle)));

  for (let i = 0; i <= nyPelvis; i++) {
    const tPelvis = i / nyPelvis; // 0 at waist, 1 at crotch
    const y = yWaist - tPelvis * (yWaist - yCrotch);
    const sliceTorso = getTorsoSlice(y, isMale);
    const legTopSlice = getLegSlice(yCrotch, isMale);
    const fitOff = Math.max(0.0055, Math.min(layerOffset, 0.012));

    // Smooth convergence across lower pelvis (tPelvis >= 0.65) to match leg top ring
    // Eliminates any lateral or front/back step between pelvis and legs at all viewing angles.
    const legOuterEdge = legTopSlice.cx + legTopSlice.r + fitOff;
    const tBlend = Math.max(0, Math.min(1, (tPelvis - 0.65) / 0.35));
    const sBlend = tBlend * tBlend * (3 - 2 * tBlend);

    const rx = (1 - sBlend) * (sliceTorso.rx + fitOff) + sBlend * legOuterEdge;
    const cz = (1 - sBlend) * sliceTorso.cz + sBlend * legTopSlice.cz;
    const rzFront = (1 - sBlend) * ((sliceTorso.rzFront || sliceTorso.rz) + fitOff) + sBlend * (legTopSlice.rzFront + fitOff);
    const rzBack = (1 - sBlend) * ((sliceTorso.rzBack || sliceTorso.rz) + fitOff) + sBlend * (legTopSlice.rzBack + fitOff);
    const vTex = 0.98 - tPelvis * pelvisTexSpan * 0.94;

    for (let j = 0; j <= nxPelvis; j++) {
      const uFrac = j / nxPelvis;
      const theta = -Math.PI + uFrac * 2 * Math.PI;
      const isFront = Math.cos(theta) >= 0;
      const x = rx * Math.sin(theta);
      // Subtle crotch saddle indentation exclusively at the bottom crotch boundary (tPelvis -> 1)
      const centerT = Math.max(0, 1 - Math.abs(Math.sin(theta)) / 0.28);
      const saddlePinch = Math.pow(tPelvis, 2.5) * centerT * 0.008;
      const z = isFront
        ? cz + Math.max(0.02, rzFront - saddlePinch) * Math.cos(theta)
        : cz - Math.max(0.02, rzBack - saddlePinch) * Math.abs(Math.cos(theta));
      verts.push(x, y, z);

      const uTex = 0.5 + 0.46 * Math.sin(theta);
      uvs.push(
        Math.max(0.02, Math.min(0.98, uTex)),
        Math.max(0.02, Math.min(0.98, vTex))
      );
    }
  }

  const frontIndices = [];
  const backIndices = [];

  for (let i = 0; i < nyPelvis; i++) {
    for (let j = 0; j < nxPelvis; j++) {
      const a = pelvisStartIdx + i * (nxPelvis + 1) + j;
      const b = a + 1;
      const c = a + (nxPelvis + 1);
      const d = c + 1;
      const uFracMid = (j + 0.5) / nxPelvis;
      const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
      if (Math.cos(thetaMid) >= 0) {
        frontIndices.push(a, c, b, b, c, d);
      } else {
        backIndices.push(a, c, b, b, c, d);
      }
    }
  }

  // 2) Lower Leg Tubes (yCrotch -> yAnkle, strictly <= yCrotch)
  const nyLeg = 14;
  const nxLeg = 18;
  const legSides = [-1, 1]; // Right (-X), Left (+X)

  legSides.forEach((side) => {
    const startIdx = verts.length / 3;

    for (let i = 0; i <= nyLeg; i++) {
      const vLeg = i / nyLeg;
      const y = yCrotch - vLeg * (yCrotch - yAnkle);
      const slice = getLegSlice(y, isMale);
      const cx = side * slice.cx;
      const cz = slice.cz;
      const fitOff = Math.max(0.0055, Math.min(layerOffset, 0.012));
      const minAnkleRx = isShorts ? 0 : 0.048;
      const minAnkleRz = isShorts ? 0 : 0.054;
      const rx = Math.max(minAnkleRx, slice.r + fitOff);
      const rzFront = Math.max(minAnkleRz, (slice.rzFront || slice.r) + fitOff);
      const rzBack = Math.max(minAnkleRz, (slice.rzBack || slice.r) + fitOff);

      const vTex = (0.98 - pelvisTexSpan * 0.94) - vLeg * (1 - pelvisTexSpan) * 0.94;

      for (let j = 0; j <= nxLeg; j++) {
        const uFrac = j / nxLeg;
        const theta = -Math.PI + uFrac * 2 * Math.PI;

        const isFront = Math.cos(theta) >= 0;
        const x = cx + rx * Math.sin(theta);
        const z = isFront
          ? cz + rzFront * Math.cos(theta)
          : cz - rzBack * Math.abs(Math.cos(theta));
        verts.push(x, y, z);

        const legCenter = side === -1 ? 0.30 : 0.70;
        const legSpan = 0.18;
        const uLeg = legCenter + Math.sin(theta) * (side === -1 ? legSpan : -legSpan);
        uvs.push(
          Math.max(0.02, Math.min(0.98, uLeg)),
          Math.max(0.02, Math.min(0.98, vTex))
        );
      }
    }

    for (let i = 0; i < nyLeg; i++) {
      for (let j = 0; j < nxLeg; j++) {
        const a = startIdx + i * (nxLeg + 1) + j;
        const b = a + 1;
        const c = a + (nxLeg + 1);
        const d = c + 1;
        const uFracMid = (j + 0.5) / nxLeg;
        const thetaMid = -Math.PI + uFracMid * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) {
          frontIndices.push(a, c, b, b, c, d);
        } else {
          backIndices.push(a, c, b, b, c, d);
        }
      }
    }
  });

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates 3D footwear geometry mapping directly over avatar feet stance.
 */
export function createAnatomicalFootwearGeometry({
  isMale = false,
  yTop = 0.095,
  ySole = -0.008,
  layerOffset = 0.012,
} = {}) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];

  const footCenterX = isMale ? 0.158 : 0.178;
  const footSides = [-footCenterX, footCenterX];
  const ny = 6;
  const nx = 16;

  footSides.forEach((cx, idx) => {
    const startIdx = verts.length / 3;

    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const y = yTop - v * (yTop - ySole);

      // Ankle collar down to toe/sole center and radii
      const cz = isMale
        ? 0.025 + v * (0.065 - 0.025)
        : 0.045 + v * (0.113 - 0.045);
      const rx = (isMale ? 0.052 : 0.046) + v * 0.014 + layerOffset;
      const rz = (isMale ? 0.090 : 0.082) + v * 0.055 + layerOffset;
      const vTex = 1.0 - v;

      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const x = cx + rx * Math.sin(theta);
        const z = cz + rz * Math.cos(theta);
        verts.push(x, y, z);

        const uT = idx === 0
          ? 0.02 + ((Math.sin(theta) + 1) * 0.5) * 0.46
          : 0.52 + ((Math.sin(theta) + 1) * 0.5) * 0.46;
        uvs.push(Math.max(0, Math.min(1, uT)), Math.max(0, Math.min(1, vTex)));
      }
    }

    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = startIdx + i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  });

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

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
 * Creates 3D accessory geometry mapped directly to its anatomical anchor on the avatar:
 *  - 'watch': Wristwatch / bracelet wrapped around the avatar's LEFT wrist (+X side)
 *             with a raised watch dial/bezel on the dorsal wrist surface.
 *  - 'necktie': Contoured collar band + knot + tapered front blade hanging from the
 *               neckline (y = 1.50 M / 1.44 F) down to the beltline (y = 1.06 M / 1.04 F),
 *               or outer scarf/shawl at Layer 8 (+0.019m) over outerwear.
 *  - 'belt': 360° contoured elliptical strap (`deformWeight = 1.0`) + flat rigid front buckle
 *            (`deformWeight = 0.0`) around the waistline (y = 1.08 M / 1.05 F), dynamically
 *            wrapping active bottom (`+0.002m` over Layer 3) or bare avatar/dress (`+0.011m`).
 *  - 'headwear': Rigid crown dome + visor/brim on the head (`deformWeight = 0.0`).
 *  - 'glasses': Rigid front frame + nose bridge + side temples resting on the face (`deformWeight = 0.0`).
 *  - 'bag': Rigid handbag/shoulder bag body (`deformWeight = 0.0`) + conforming shoulder/crossbody
 *           strap (`deformWeight = 1.0`) wrapped `+0.003m` over the outermost active torso layer.
 */
export function createAnatomicalAccessoryGeometry(
  type,
  {
    isMale = false,
    layerOffset = LAYER_COLLISION_OFFSETS.belt,
    hasBottom = false,
    hasOuterwear = false,
    hasTop = false,
    hasCollaredTop = false,
    collarOpen = false,
    garmentText = '',
    aspect = 1.0,
    beltSpec = null,
    beltLayout = null,
  } = {}
) {
  const geo = new THREE.BufferGeometry();
  const verts = [];
  const uvs = [];
  const indices = [];
  const deformWeights = [];
  let glassesFrontIdxCount = 0;

  const baseHeadY = isMale ? 1.70 : 1.62;

  if (type === 'watch') {
    // Avatar's anatomical LEFT wrist (+X side) in canonical A-pose:
    // Female wrist (arm t=0.70): center = (+0.362, 0.969, +0.008), forearm axis = (0.422, -0.906, 0.047)
    // Male wrist   (arm t=0.70): center = (+0.415, 1.047, +0.016), forearm axis = (0.434, -0.899, 0.062)
    const cx = isMale ? 0.415 : 0.362;
    const cy = isMale ? 1.047 : 0.969;
    const cz = isMale ? 0.016 : 0.008;
    const ax = isMale ? 0.434 : 0.422;
    const ay = isMale ? -0.899 : -0.906;
    const az = isMale ? 0.062 : 0.047;
    const aLen = Math.hypot(ax, ay, az) || 1;
    const uX = ax / aLen, uY = ay / aLen, uZ = az / aLen;

    // Orthonormal frame perpendicular to the angled forearm:
    // n1 points anterior-dorsal (+Z), n2 = u x n1 points lateral-radial (+X/+Y)
    let d1X = -uZ, d1Y = 0, d1Z = uX; // roughly +Z? Wait: uX > 0, so (0,0,1) Gram-Schmidt:
    // Project world +Z (0, 0, 1) perpendicular to u:
    d1X = -uZ * uX;
    d1Y = -uZ * uY;
    d1Z = 1 - uZ * uZ;
    const d1L = Math.hypot(d1X, d1Y, d1Z) || 1;
    const n1X = d1X / d1L, n1Y = d1Y / d1L, n1Z = d1Z / d1L;
    // n2 = u x n1
    const n2X = uY * n1Z - uZ * n1Y;
    const n2Y = uZ * n1X - uX * n1Z;
    const n2Z = uX * n1Y - uY * n1X;

    const bandHalfW = 0.012;
    const r1 = isMale ? 0.041 : 0.036; // dorsal-palmar wrist clearance radius
    const r2 = isMale ? 0.045 : 0.040; // radial-ulnar wrist clearance radius
    const ny = 6;
    const nx = 28;

    // 1. 360° Contoured Wrist Strap Band perpendicular to forearm axis (deformable = 1.0)
    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const s = (0.5 - v) * 2 * bandHalfW;
      const ringCx = cx + s * uX;
      const ringCy = cy + s * uY;
      const ringCz = cz + s * uZ;
      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const px = ringCx + r1 * cosT * n1X + r2 * sinT * n2X;
        const py = ringCy + r1 * cosT * n1Y + r2 * sinT * n2Y;
        const pz = ringCz + r1 * cosT * n1Z + r2 * sinT * n2Z;
        verts.push(px, py, pz);
        uvs.push(u, 1 - v);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        const b = a + 1;
        const c = a + (nx + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    // 2. 3D Raised Watch Case Wall + Dial Face on anterior-outer wrist surface (rigid case = 0.0)
    const caseAngle = Math.PI * 0.18; // faces cleanly toward front-3/4 camera
    const dirX = Math.cos(caseAngle) * n1X + Math.sin(caseAngle) * n2X;
    const dirY = Math.cos(caseAngle) * n1Y + Math.sin(caseAngle) * n2Y;
    const dirZ = Math.cos(caseAngle) * n1Z + Math.sin(caseAngle) * n2Z;
    const tanX = -Math.sin(caseAngle) * n1X + Math.cos(caseAngle) * n2X;
    const tanY = -Math.sin(caseAngle) * n1Y + Math.cos(caseAngle) * n2Y;
    const tanZ = -Math.sin(caseAngle) * n1Z + Math.cos(caseAngle) * n2Z;

    const baseR = isMale ? 0.042 : 0.037;
    const caseDepth = 0.0085;
    const caseRadius = isMale ? 0.023 : 0.020;
    const nCaseR = 20;

    // Bezel side wall connecting strap surface to raised dial face
    const wallStartIdx = verts.length / 3;
    for (let ring = 0; ring <= 1; ring++) {
      const h = baseR + ring * caseDepth;
      const bx = cx + h * dirX;
      const by = cy + h * dirY;
      const bz = cz + h * dirZ;
      for (let j = 0; j <= nCaseR; j++) {
        const phi = (j / nCaseR) * 2 * Math.PI;
        const cP = Math.cos(phi) * caseRadius;
        const sP = Math.sin(phi) * caseRadius;
        verts.push(
          bx + cP * tanX + sP * uX,
          by + cP * tanY + sP * uY,
          bz + cP * tanZ + sP * uZ
        );
        uvs.push(0.5 + 0.42 * Math.cos(phi), 0.5 + 0.42 * Math.sin(phi));
        deformWeights.push(0.0);
      }
    }
    for (let j = 0; j < nCaseR; j++) {
      const a = wallStartIdx + j;
      const b = a + 1;
      const c = a + (nCaseR + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }

    // Raised Watch Dial Face Cap
    const dialStartIdx = verts.length / 3;
    const dialX = cx + (baseR + caseDepth) * dirX;
    const dialY = cy + (baseR + caseDepth) * dirY;
    const dialZ = cz + (baseR + caseDepth) * dirZ;
    verts.push(dialX, dialY, dialZ);
    uvs.push(0.5, 0.5);
    deformWeights.push(0.0);
    for (let j = 0; j <= nCaseR; j++) {
      const phi = (j / nCaseR) * 2 * Math.PI;
      const cP = Math.cos(phi) * caseRadius;
      const sP = Math.sin(phi) * caseRadius;
      verts.push(
        dialX + cP * tanX + sP * uX,
        dialY + cP * tanY + sP * uY,
        dialZ + cP * tanZ + sP * uZ
      );
      uvs.push(0.5 + 0.38 * Math.cos(phi), 0.5 + 0.38 * Math.sin(phi));
      deformWeights.push(0.0);
    }
    for (let j = 1; j <= nCaseR; j++) {
      indices.push(dialStartIdx, dialStartIdx + j, dialStartIdx + j + 1);
    }
  } else if (type === 'necktie' || type === 'scarf') {
    // Contoured 3D Necktie (nested strictly inside collared shirt fold with knot framed in V-cradle)
    // or Outer Scarf/Shawl (Layer 8 wrapped outside outerwear and collars).
    const isScarf = type === 'scarf' || /(?:scarf|shawl|wrap|stole|pashmina|צעיף|שאל|מטפחת)/i.test(garmentText);
    const nestUnderCollar = !isScarf && (hasCollaredTop || (hasTop && !collarOpen));
    const tieOffset = isScarf
      ? Math.max(LAYER_COLLISION_OFFSETS.outer_accessory, layerOffset)
      : nestUnderCollar
        ? (hasOuterwear ? LAYER_COLLISION_OFFSETS.base_top + 0.005 : LAYER_COLLISION_OFFSETS.mid_layer + 0.004)
        : Math.max(LAYER_COLLISION_OFFSETS.mid_layer + 0.002, layerOffset);
    const yTop = isMale ? (nestUnderCollar ? 1.508 : 1.502) : (nestUnderCollar ? 1.434 : 1.436);
    const yKnotBottom = isMale ? 1.472 : 1.402;
    const yTip = isMale ? 1.06 : 1.04;

    // 1. Neck Strap around the neck (tucked strictly between collar stand +3.2mm and outer folded wing +8..13mm)
    const smoothT = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const nyCollar = 3;
    const nxCollar = 24;
    const collarStartIdx = verts.length / 3;
    for (let i = 0; i <= nyCollar; i++) {
      const v = i / nyCollar;
      for (let j = 0; j <= nxCollar; j++) {
        const u = j / nxCollar;
        if (nestUnderCollar) {
          const gapAng = 0.08;
          const theta = gapAng + u * (2 * Math.PI - 2 * gapAng);
          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const backRatio = 1 - smoothT(-0.35, 0.75, cosT);
          const backTopY = hasOuterwear ? (isMale ? 1.526 : 1.439) : (isMale ? 1.539 : 1.448);
          const backBotY = hasOuterwear ? (isMale ? 1.520 : 1.433) : (isMale ? 1.533 : 1.442);
          const yBandTop = backTopY * backRatio + (yTop - 0.002) * (1 - backRatio);
          const yBandBot = backBotY * backRatio + (yTop - 0.011) * (1 - backRatio);
          const y = yBandTop - v * (yBandTop - yBandBot);
          const neckPt = sampleAnatomicalNeckRing(y, theta, isMale, 0.0024);
          const maxStrapRx = isMale ? 0.066 : 0.051;
          const strapX = Math.min(neckPt.rx, maxStrapRx) * sinT;
          verts.push(strapX, neckPt.y, neckPt.z);
        } else {
          const y = yTop - v * (yTop - (isMale ? 1.44 : 1.385));
          const slice = getTorsoSlice(y, isMale);
          const theta = -Math.PI + u * 2 * Math.PI;
          const rx = Math.min(slice.rx, isMale ? 0.082 : 0.068) + tieOffset;
          const rz = Math.min(slice.rz, isMale ? 0.078 : 0.066) + tieOffset;
          verts.push(rx * Math.sin(theta), y, slice.cz + rz * Math.cos(theta));
        }
        uvs.push(0.35 + u * 0.30, 0.96 - v * 0.08);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < nyCollar; i++) {
      for (let j = 0; j < nxCollar; j++) {
        const a = collarStartIdx + i * (nxCollar + 1) + j;
        indices.push(a, a + nxCollar + 1, a + 1, a + 1, a + nxCollar + 1, a + nxCollar + 2);
      }
    }

    // 2. Front Tie Knot / Scarf Drape Blade (yTop -> yTip)
    const nyBlade = 22;
    const nxBlade = 6;
    const bladeStartIdx = verts.length / 3;
    const ySpanBlade = Math.max(0.10, yTop - yTip);
    const knotSpanFrac = (yTop - yKnotBottom) / ySpanBlade;
    const chestSliceTie = getTorsoSlice(isMale ? 1.30 : 1.24, isMale);
    const chestAnchorTieZ = chestSliceTie.cz + (chestSliceTie.rzFront || chestSliceTie.rz);
    for (let i = 0; i <= nyBlade; i++) {
      const v = i / nyBlade; // 0 at top knot, 1 at bottom tip
      const y = yTop - v * ySpanBlade;
      const slice = getTorsoSlice(y, isMale);

      let halfWidth;
      let knotBumpZ = 0;
      if (isScarf) {
        halfWidth = 0.065 + Math.sin(v * Math.PI) * 0.020;
        knotBumpZ = 0.006;
      } else if (v <= knotSpanFrac) {
        const kt = v / Math.max(0.02, knotSpanFrac);
        halfWidth = (nestUnderCollar ? 0.022 : 0.026) - kt * (nestUnderCollar ? 0.009 : 0.010);
        knotBumpZ = Math.sin(kt * Math.PI * 0.72) * (nestUnderCollar ? 0.009 : 0.009);
      } else if (v < 0.86) {
        const bt = (v - knotSpanFrac) / (0.86 - knotSpanFrac);
        halfWidth = 0.013 + bt * 0.029; // expands naturally down chest placket to 4.2cm blade
        const postKnotEase = Math.max(0, 1 - (v - knotSpanFrac) / 0.14);
        knotBumpZ = postKnotEase * 0.0055;
      } else {
        const tt = (v - 0.86) / 0.14;
        halfWidth = Math.max(0.002, 0.042 * (1 - tt)); // crisp V-point tip
      }

      const neckFront = (nestUnderCollar && v <= knotSpanFrac + 0.06)
        ? sampleAnatomicalNeckRing(y, 0, isMale, 0.0042)
        : null;
      // Clear shirt chest placket + untucked fit ease across full sternum/belly without floating at neck;
      // when worn under outerwear (`hasOuterwear`), tuck the lower blade smoothly inside the buttoned blazer front below y ≈ 1.32.
      const shirtFrontBonus = (!isScarf && (hasCollaredTop || hasTop))
        ? (hasOuterwear
            ? (isMale ? 0.019 : 0.020)
            : (isMale ? 0.030 : 0.035))
        : tieOffset;
      const manubriumBump = (!isScarf && (hasCollaredTop || hasTop))
        ? Math.exp(-Math.pow((y - (isMale ? 1.462 : 1.394)) / 0.034, 2)) * (hasOuterwear ? 0.002 : 0.003)
        : 0;
      const underBlazerFade = (!isScarf && hasOuterwear)
        ? smoothT(isMale ? 1.36 : 1.30, isMale ? 1.24 : 1.18, y)
        : 0;
      const tLowDrape = (!isScarf && !hasOuterwear && (hasCollaredTop || hasTop) && y < (isMale ? 1.30 : 1.24))
        ? smoothT(isMale ? 1.30 : 1.24, isMale ? 1.12 : 1.08, y)
        : 0;
      const rawTorsoZ = slice.cz + (slice.rzFront || slice.rz);
      const drapedTorsoZ = rawTorsoZ * (1 - tLowDrape) + Math.max(rawTorsoZ, chestAnchorTieZ * 0.96) * tLowDrape;
      const bustClear = (!isScarf && !isMale && y >= 1.15 && y <= 1.32 && (hasCollaredTop || hasTop))
        ? Math.sin(Math.max(0, Math.min(1, (y - 1.15) / 0.17)) * Math.PI) * (hasOuterwear ? 0.008 : 0.015)
        : 0;
      const baseFrontZ = drapedTorsoZ + (shirtFrontBonus + manubriumBump + bustClear) * (1 - 0.85 * underBlazerFade);
      const rzFrontZ = neckFront
        ? Math.max(baseFrontZ, neckFront.z + 0.0045)
        : baseFrontZ;
      for (let j = 0; j <= nxBlade; j++) {
        const u = j / nxBlade; // 0..1 across tie width
        const x = (u - 0.5) * 2 * halfWidth;
        const bevelZ = Math.sin(u * Math.PI) * (v <= knotSpanFrac ? 0.005 : 0.0035);
        const z = rzFrontZ + knotBumpZ + bevelZ;
        verts.push(x, y, z);
        uvs.push(0.32 + u * 0.36, 0.98 - v * 0.94);
        deformWeights.push(1.0);
      }
    }
    for (let i = 0; i < nyBlade; i++) {
      for (let j = 0; j < nxBlade; j++) {
        const a = bladeStartIdx + i * (nxBlade + 1) + j;
        const b = a + 1;
        const c = a + (nxBlade + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    if (!isScarf) {
      geo.userData.isNecktieOverlay = true;
      geo.userData.isInnerLayer = Boolean(hasOuterwear);
    }
  } else if (type === 'headwear') {
    // Rigid Anchor Transformation: snug scale offset on Head crown with zero shrinkwrap deformation
    const ny = 8;
    const nx = 20;
    const rHead = 0.118;
    for (let i = 0; i <= ny; i++) {
      const v = i / ny;
      const phi = v * (Math.PI * 0.45);
      const y = baseHeadY - 0.032 + rHead * Math.cos(phi);
      const r = rHead * Math.sin(phi) + 0.012;

      for (let j = 0; j <= nx; j++) {
        const u = j / nx;
        const theta = -Math.PI + u * 2 * Math.PI;
        const headCenterZ = 0.035 + (isMale ? MALE_HEAD_POSTURE_SHIFT_Z : 0);
        verts.push(r * Math.sin(theta), y, headCenterZ + r * Math.cos(theta));
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < ny; i++) {
      for (let j = 0; j < nx; j++) {
        const a = i * (nx + 1) + j;
        indices.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
  } else if (type === 'glasses') {
    // Align center of glasses directly to measured pupil/eyelash height (`1.6705 m` M / `1.569 m` F)
    // matching the 2D outfit view, with proportional frame bounds and nose-bridge clearance.
    const yEye = isMale ? 1.6705 : 1.569;
    const frameW = isMale ? 0.138 : 0.132;
    const clampedAspect = Number.isFinite(aspect) && aspect > 0.4
      ? Math.max(2.1, Math.min(3.6, aspect))
      : 3.0;
    const frameH = Math.max(0.038, Math.min(0.056, frameW / clampedAspect));
    const zFront = isMale ? 0.145 : 0.160;
    const zCurveDrop = 0.029;
    const nxG = 16;
    const nyG = 4;
    for (let i = 0; i <= nyG; i++) {
      const v = i / nyG;
      const y = yEye + frameH * 0.50 - v * frameH;
      for (let j = 0; j <= nxG; j++) {
        const u = j / nxG;
        const x = (u - 0.5) * frameW;
        const curveZ = zFront - Math.pow(Math.abs(u - 0.5) * 2, 1.8) * zCurveDrop;
        verts.push(x, y, curveZ);
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < nyG; i++) {
      for (let j = 0; j < nxG; j++) {
        const a = i * (nxG + 1) + j;
        indices.push(a, a + nxG + 1, a + 1, a + 1, a + nxG + 1, a + nxG + 2);
      }
    }
    glassesFrontIdxCount = indices.length;

    // 2. Sculpted 3D Temple Arms / Handles (Group 1): connect seamlessly into the outer frame
    // hinges, clear the lateral temples, rest directly atop the superior ear crease, and curve
    // cleanly behind the ears on both male and female GLBs.
    const yHinge = yEye + frameH * 0.18;
    const zOuter = zFront - zCurveDrop;
    const templeStations = isMale
      ? [
          [frameW * 0.455, yHinge, zOuter + 0.004, 0.0030, 0.0014],
          [frameW * 0.495, yHinge, zOuter - 0.003, 0.0033, 0.0015],
          [0.0725, yHinge - 0.002, 0.080, 0.0029, 0.0014],
          [0.0755, yHinge - 0.005, 0.045, 0.0025, 0.0013],
          [0.0772, 1.671, 0.018, 0.0023, 0.0013], // superior ear crease (front)
          [0.0778, 1.669, 0.002, 0.0022, 0.0013], // resting atop ear crest
          [0.0762, 1.660, -0.010, 0.0024, 0.0014], // curving down behind ear helix
          [0.0740, 1.646, -0.018, 0.0022, 0.0013], // behind-ear tip
        ]
      : [
          [frameW * 0.455, yHinge, zOuter + 0.004, 0.0028, 0.0013],
          [frameW * 0.495, yHinge, zOuter - 0.003, 0.0031, 0.0014],
          [0.0695, yHinge - 0.001, 0.095, 0.0027, 0.0013],
          [0.0725, yHinge - 0.001, 0.062, 0.0024, 0.0012],
          [0.0742, 1.575, 0.038, 0.0022, 0.0012], // superior ear crease (front)
          [0.0748, 1.574, 0.022, 0.0021, 0.0012], // resting atop ear crest
          [0.0728, 1.564, 0.010, 0.0023, 0.0013], // curving down behind ear helix
          [0.0698, 1.550, 0.000, 0.0021, 0.0012], // behind-ear tip
        ];
    const segN = 8;
    for (const side of [-1, 1]) {
      const armStart = verts.length / 3;
      const nSt = templeStations.length;
      for (let s = 0; s < nSt; s++) {
        const [xAbs, py, pz, halfH, halfW] = templeStations[s];
        const px = side * xAbs;
        // Tangent along the temple spine in YZ plane to orient the cross-section cleanly around the ear bend
        const sPrev = Math.max(0, s - 1);
        const sNext = Math.min(nSt - 1, s + 1);
        const dy = templeStations[sNext][1] - templeStations[sPrev][1];
        const dz = templeStations[sNext][2] - templeStations[sPrev][2];
        const tLen = Math.hypot(dy, dz) || 1;
        // Up normal perpendicular to spine tangent in YZ plane (pointing generally +Y)
        const nyUp = -dz / tLen;
        const nzUp = dy / tLen;
        for (let k = 0; k <= segN; k++) {
          const ang = (k / segN) * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          // Slightly squared superellipse cross-section for realistic acetate/metal temples
          const rx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.72) * halfW;
          const ry = Math.sign(sa) * Math.pow(Math.abs(sa), 0.72) * halfH;
          verts.push(px + rx, py + ry * nyUp, pz + ry * nzUp);
          uvs.push(s / (nSt - 1), k / segN);
          deformWeights.push(0.0);
        }
      }
      const stride = segN + 1;
      for (let s = 0; s < nSt - 1; s++) {
        for (let k = 0; k < segN; k++) {
          const a = armStart + s * stride + k;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      // Close rear temple tip cap cleanly
      const tipCenterIdx = verts.length / 3;
      const tipSt = templeStations[nSt - 1];
      verts.push(side * tipSt[0], tipSt[1], tipSt[2]);
      uvs.push(1, 0.5);
      deformWeights.push(0.0);
      const lastRing = armStart + (nSt - 1) * stride;
      for (let k = 0; k < segN; k++) {
        indices.push(lastRing + k, tipCenterIdx, lastRing + k + 1);
      }
    }
  } else if (type === 'bag') {
    // 1. Rigid Bag_Body (`deformWeight = 0.0`) slim rounded tote/handbag near right hip (-X side)
    const cx = isMale ? -0.235 : -0.21;
    const cy = isMale ? 0.84 : 0.80;
    const cz = 0.03;
    const hw = 0.032;
    const hh = 0.105;
    const hd = 0.088;
    const nyB = 8;
    const nxB = 20;
    for (let i = 0; i <= nyB; i++) {
      const v = i / nyB;
      const y = cy + hh - v * (hh * 2);
      for (let j = 0; j <= nxB; j++) {
        const u = j / nxB;
        const theta = -Math.PI + u * 2 * Math.PI;
        const sx = Math.sin(theta);
        const cz0 = Math.cos(theta);
        verts.push(
          cx + hw * Math.sign(sx) * Math.pow(Math.abs(sx), 0.55),
          y,
          cz + hd * Math.sign(cz0) * Math.pow(Math.abs(cz0), 0.55)
        );
        uvs.push(u, 1 - v);
        deformWeights.push(0.0);
      }
    }
    for (let i = 0; i < nyB; i++) {
      for (let j = 0; j < nxB; j++) {
        const a = i * (nxB + 1) + j;
        indices.push(a, a + nxB + 1, a + 1, a + 1, a + nxB + 1, a + nxB + 2);
      }
    }

    // 2. Conforming Strap (`deformWeight = 1.0`) for crossbody / shoulder / backpack bags:
    // Shrinkwraps against outermost active torso layer (Outerwear +0.016m or Mid-Layer +0.010m) + 0.003m
    const hasStrap = /(?:crossbody|shoulder|messenger|satchel|tote|backpack|תיק צד|תיק כתף|תרמיל|גב)/i.test(garmentText);
    if (hasStrap) {
      const strapStartIdx = verts.length / 3;
      const baseTorsoLayer = hasOuterwear
        ? LAYER_COLLISION_OFFSETS.outerwear
        : LAYER_COLLISION_OFFSETS.mid_layer;
      const strapOffset = baseTorsoLayer + LAYER_COLLISION_OFFSETS.bag_strap_delta;
      const yShoulder = isMale ? 1.46 : 1.40;
      const yBagTop = cy + hh;
      const nyS = 14;
      const nxS = 2;
      const strapHalfW = 0.012;
      for (let i = 0; i <= nyS; i++) {
        const v = i / nyS;
        const y = yShoulder - v * (yShoulder - yBagTop);
        const slice = getTorsoSlice(y, isMale);
        const xCenter = (isMale ? 0.11 : 0.09) * (1 - v) + cx * v;
        const rzFront = (slice.rzFront || slice.rz) + strapOffset;
        for (let j = 0; j <= nxS; j++) {
          const u = j / nxS;
          const x = xCenter + (u - 0.5) * 2 * strapHalfW;
          const z = slice.cz + rzFront;
          verts.push(x, y, z);
          uvs.push(0.45 + u * 0.1, 0.95 - v * 0.4);
          deformWeights.push(1.0);
        }
      }
      for (let i = 0; i < nyS; i++) {
        for (let j = 0; j < nxS; j++) {
          const a = strapStartIdx + i * (nxS + 1) + j;
          indices.push(a, a + nxS + 1, a + 1, a + 1, a + nxS + 1, a + nxS + 2);
        }
      }
    }
  } else {
    return createRealisticBeltGeometry({
      isMale,
      hasBottom,
      layerOffset,
      getTorsoSlice,
      garmentText,
      beltSpec,
      beltLayout,
    });
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(indices);
  if (type === 'glasses' && glassesFrontIdxCount > 0 && indices.length > glassesFrontIdxCount) {
    geo.clearGroups();
    geo.addGroup(0, glassesFrontIdxCount, 0);
    geo.addGroup(glassesFrontIdxCount, indices.length - glassesFrontIdxCount, 1);
  }
  geo.computeVertexNormals();
  return geo;
}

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

export function normalizeSlipOnFootwearSpec(spec, garmentText = '') {
  if (!spec || spec.kind !== 'flat') return spec;
  const text = String(garmentText || '').toLowerCase();
  const isOpenTopFlat = /(?:^|[^\p{L}\p{N}])(?:ballet|ballerina|mary\s*jane|slingback|d['’]orsay|court\s*shoe|pumps?|[הו]?בלרינה)(?=$|[^\p{L}\p{N}])/iu.test(text);
  const isClosedSlipOn = !isOpenTopFlat &&
    /(?:slip[-\s]?on|סליפ[-\s]?און|loafer|moccasin|espadrille|boat\s*shoe|deck\s*shoe|driving\s*shoe|monk\s*strap|smoking\s*shoe)/i.test(text);
  if (!isClosedSlipOn) return spec;
  return {
    ...spec,
    kind: 'loafer',
    collar: Math.min(Number(spec.collar) || 0.092, 0.092),
    hasTongue: true,
  };
}

/**
 * Strips detached collar-interior cylinders/plugs (materialIndex 2) from non-boot shoes,
 * replaces them with a flush anatomical footbed deck built from the outsole contour,
 * and adds comfortable dorsal/lateral upper room for closed loafers/slip-ons/sneakers
 * so avatar feet sit naturally inside the shoe without shrinking or forward displacement.
 */
export function refineClosedShoeGeometry(geo, { isMale = false, spec = null, standalone = false } = {}) {
  if (!geo || !geo.attributes?.position || !Array.isArray(geo.groups)) return geo;
  const kind = spec?.kind || 'sneaker';
  if (kind === 'sandal' || kind === 'boot' || kind === 'ankle_boot' || geo.userData?.hasSculptedOpenCollar) return geo;

  // Sculpted closed sneaker / loafer lasts built by footwearBuilder3D already include watertight
  // rolled collar lining (group 2), recessed footbed, and dedicated tongue (group 3).
  // Preserve 100% of their authentic silhouette in standalone mode, and apply only gentle,
  // floor-only anatomical clearance on avatar feet (never crushing the toe box or heel counter).
  if (geo.userData?.hasSculptedClosedLast) {
    if (standalone) return geo;

    const posAttr = geo.attributes.position;
    const idxAttr = geo.getIndex();
    if (!posAttr || !idxAttr) return geo;

    const out = geo.clone();
    out.userData = { ...(geo.userData || {}) };
    const arr = out.attributes.position.array;
    const indices = idxAttr.array;

    const soleVerts = new Set();
    const fitVerts = new Set();
    for (const grp of out.groups) {
      const end = grp.start + grp.count;
      for (let i = grp.start; i < end; i++) {
        const vi = indices[i];
        if (grp.materialIndex === 1) {
          soleVerts.add(vi);
        } else if (grp.materialIndex === 0 || grp.materialIndex === 3) {
          fitVerts.add(vi);
        }
      }
    }

    const smooth = (e0, e1, v) => {
      const t = Math.max(0, Math.min(1, (v - e0) / Math.max(1e-4, e1 - e0)));
      return t * t * (3 - 2 * t);
    };

    const footCxAbs = isMale ? 0.1485 : 0.1715;
    const heelZ = isMale ? -0.070 : -0.013;
    const ankleZ = isMale ? -0.005 : 0.035;
    const ballZ = isMale ? 0.122 : 0.168;
    const toeZ = isMale ? 0.197 : 0.239;

    // Bare avatar dorsal foot height profile (strictly floor-only clearance so zero instep poke-through).
    const dorsalKnots = isMale
      ? [
          [0.025, 0.082],
          [0.044, 0.088],
          [0.063, 0.082],
          [0.082, 0.072],
          [0.101, 0.059],
          [0.120, 0.046],
          [0.140, 0.036],
          [0.159, 0.028],
          [0.178, 0.023],
          [0.197, 0.020],
        ]
      : [
          [0.059, 0.086],
          [0.077, 0.088],
          [0.095, 0.084],
          [0.113, 0.073],
          [0.131, 0.058],
          [0.149, 0.051],
          [0.167, 0.040],
          [0.185, 0.032],
          [0.203, 0.026],
          [0.221, 0.022],
          [0.239, 0.019],
        ];
    const evalFootTopY = (zVal) => {
      if (zVal <= dorsalKnots[0][0]) return dorsalKnots[0][1];
      const last = dorsalKnots[dorsalKnots.length - 1];
      if (zVal >= last[0]) return last[1];
      for (let i = 0; i < dorsalKnots.length - 1; i++) {
        const a = dorsalKnots[i];
        const b = dorsalKnots[i + 1];
        if (zVal >= a[0] && zVal <= b[0]) {
          const t = (zVal - a[0]) / Math.max(1e-4, b[0] - a[0]);
          return a[1] + (b[1] - a[1]) * t;
        }
      }
      return last[1];
    };

    const soleTopBins = [];
    for (const vi of soleVerts) {
      const b = vi * 3;
      soleTopBins.push([arr[b + 2], arr[b + 1]]);
    }
    const getLocalSoleTopY = (zVal) => {
      let bestY = -Infinity;
      for (let i = 0; i < soleTopBins.length; i++) {
        if (Math.abs(soleTopBins[i][0] - zVal) <= 0.018 && soleTopBins[i][1] > bestY) {
          bestY = soleTopBins[i][1];
        }
      }
      return Number.isFinite(bestY) ? bestY : (kind === 'sneaker' ? 0.004 : -0.004);
    };

    let moved = false;
    for (const vi of fitVerts) {
      if (soleVerts.has(vi)) continue;
      const b = vi * 3;
      const xOld = arr[b];
      const yOld = arr[b + 1];
      const zOld = arr[b + 2];
      const localSoleTopY = getLocalSoleTopY(zOld);
      if (yOld <= localSoleTopY + 0.0025) continue;

      const sign = xOld < 0 ? -1 : 1;
      const absX = Math.abs(xOld);
      let xNew = xOld;
      let yNew = yOld;

      // 1. Subtle midfoot lateral fullness only in lower quarter wall (zero toe-box distortion).
      if (yOld < 0.056 && zOld > heelZ + 0.012 && zOld < ballZ + 0.018) {
        const wallBellY = smooth(localSoleTopY + 0.0025, localSoleTopY + 0.014, yOld) * (1 - smooth(0.036, 0.056, yOld));
        const zGate = smooth(heelZ + 0.012, heelZ + 0.036, zOld) * (1 - smooth(ballZ - 0.005, ballZ + 0.018, zOld));
        const dxFoot = absX - footCxAbs;
        const sideGain = dxFoot > 0 ? (isMale ? 0.0045 : 0.0040) : 0.0020;
        const distGate = smooth(0.018, 0.034, Math.abs(dxFoot));
        const deltaX = (dxFoot >= 0 ? 1 : -1) * sideGain * wallBellY * zGate * distGate;
        if (Math.abs(deltaX) > 1e-6) {
          xNew = sign * (absX + deltaX);
          moved = true;
        }
      }

      // 2. Floor-only dorsal instep clearance so avatar forefoot/instep never pokes through vamp/tongue.
      if (zOld >= ankleZ + 0.010 && zOld <= toeZ - 0.010 && yOld > localSoleTopY + 0.012) {
        const spineCenterGate = 1 - smooth(0.018, 0.044, Math.abs(absX - footCxAbs));
        const zDorsalGate = smooth(ankleZ + 0.010, ankleZ + 0.032, zOld) * (1 - smooth(ballZ + 0.018, toeZ - 0.010, zOld));
        const reqY = evalFootTopY(zOld) + 0.0045;
        if (yOld < reqY && spineCenterGate > 0.01 && zDorsalGate > 0.01) {
          yNew = yOld + (reqY - yOld) * spineCenterGate * zDorsalGate;
          moved = true;
        }
      }

      arr[b] = xNew;
      arr[b + 1] = yNew;
    }

    if (moved) {
      out.attributes.position.needsUpdate = true;
      out.computeVertexNormals();
      out.computeBoundingBox();
      out.computeBoundingSphere();
    }
    return out;
  }

  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  const idxAttr = geo.getIndex();
  if (!idxAttr) return geo;

  const oldPositions = posAttr.array;
  const oldUvs = uvAttr ? uvAttr.array : null;
  const oldIndices = idxAttr.array;
  const oldVertCount = posAttr.count;

  const soleVerts = [];
  const keptVertSet = new Set();
  const upperVertSet = new Set();
  const keptGroups = [];
  const keptIndices = [];

  for (const grp of geo.groups) {
    if (grp.materialIndex === 2) {
      // Drop floating collarWall cylinder, insoleCap drum, and socklinerCap cork plug.
      continue;
    }
    const start = keptIndices.length;
    const end = grp.start + grp.count;
    for (let i = grp.start; i < end; i++) {
      const vi = oldIndices[i];
      keptIndices.push(vi);
      keptVertSet.add(vi);
      if (grp.materialIndex === 1) {
        soleVerts.push(vi);
      } else if (grp.materialIndex === 0) {
        upperVertSet.add(vi);
      }
    }
    keptGroups.push({ start, count: grp.count, materialIndex: grp.materialIndex });
  }

  // Copy vertex attributes cleanly before aligning X/Z, lofting upper, and appending flush footbed.
  const newPositions = Array.from(oldPositions);
  const newUvs = oldUvs ? Array.from(oldUvs) : new Array(oldVertCount * 2).fill(0.5);

  const smooth = (e0, e1, v) => {
    const t = Math.max(0, Math.min(1, (v - e0) / Math.max(1e-4, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  // Unified anatomical height-split fitting (applied across sole and upper so welt stays watertight):
  // 1. Lower foot enclosure (y <= 0.050 m) stays centered on the real foot (no inward shift) and adds
  //    vertical lower-quarter sidewall fullness so lateral midfoot / 5th-metatarsal bones never poke out.
  // 2. Upper collar rim (y > 0.052 m around ankle) centers smoothly onto true ankle midline (ankleCxAbs)
  //    and tapers snugly around both sides of the ankle so no lateral collar gap forms.
  // 3. Upper posterior heel collar (y > 0.024 m behind ankle) contours forward toward the Achilles curve
  //    while keeping the lower calcaneus heel cup and outsole anchored cleanly around the heel bone.
  const ankleCxAbs = isMale ? 0.1441 : 0.1657;
  const footCxAbs = isMale ? 0.1485 : 0.1715;
  const collarShiftIn = isMale ? 0.0085 : 0.0045;
  const heelZ = isMale ? -0.070 : -0.013;
  const ankleZ = isMale ? -0.005 : 0.035;
  const ballZ = isMale ? 0.122 : 0.168;
  const toeZ = isMale ? 0.203 : 0.245;
  const dzBase = kind === 'sneaker' ? 0.003 : 0.002;

  // Measure actual sole welt top-Y per Z station so upper welt-edge vertices stay 100% welded to the sole (zero slit).
  const soleTopBins = [];
  for (const vi of soleVerts) {
    const b = vi * 3;
    soleTopBins.push([newPositions[b + 2], newPositions[b + 1]]);
  }
  const getLocalSoleTopY = (zVal) => {
    let bestY = -Infinity;
    for (let i = 0; i < soleTopBins.length; i++) {
      if (Math.abs(soleTopBins[i][0] - zVal) <= 0.018 && soleTopBins[i][1] > bestY) {
        bestY = soleTopBins[i][1];
      }
    }
    return Number.isFinite(bestY) ? bestY : (kind === 'sneaker' ? 0.004 : -0.004);
  };

  for (const vi of keptVertSet) {
    const b = vi * 3;
    const xOld = newPositions[b];
    const yOld = newPositions[b + 1];
    const zOld = newPositions[b + 2];
    const sign = xOld < 0 ? -1 : 1;
    const absX = Math.abs(xOld);
    const isUpperVert = upperVertSet.has(vi);
    const localSoleTopY = getLocalSoleTopY(zOld);

    // 1. Lower sidewall fullness (above welt seam .. 0.056m) prevents sloped quarter panels from clipping outer foot
    let xFitAbs = absX;
    if (isUpperVert && yOld > localSoleTopY + 0.002 && yOld < 0.062 && zOld < toeZ - 0.025) {
      const wallBellY = smooth(localSoleTopY + 0.002, localSoleTopY + 0.015, yOld) * (1 - smooth(0.036, 0.056, yOld));
      const foreBackGate = smooth(heelZ - 0.015, heelZ + 0.012, zOld) * (1 - smooth(ballZ + 0.020, toeZ - 0.015, zOld));
      const dxFoot = absX - footCxAbs;
      // Outer (lateral) foot flares wider at 5th metatarsal/cuboid than inner arch
      const sideGainBase = dxFoot > 0 ? (isMale ? 0.0078 : 0.0068) : 0.0030;
      const sideGain = sideGainBase * (kind === 'loafer' ? 0.88 : 1.0);
      const sideDir = dxFoot >= 0 ? 1 : -1;
      const distGate = smooth(0.012, 0.028, Math.abs(dxFoot));
      xFitAbs += sideDir * sideGain * wallBellY * foreBackGate * distGate;
    }

    // 2. Smoothly transition from foot centerline below (0 shift) to ankle centerline at collar rim (y > 0.052)
    const collarZMask = 1 - smooth(ankleZ + 0.015, ankleZ + 0.068, zOld);
    const upperCollarMask = smooth(0.052, 0.078, yOld) * collarZMask;
    const xAbsCentered = xFitAbs - collarShiftIn * upperCollarMask;
    const collarScaleX = 1.0 + (0.90 - 1.0) * upperCollarMask;
    const xNew = sign * (ankleCxAbs + (xAbsCentered - ankleCxAbs) * collarScaleX);

    // 3. Z alignment: keep lower heel cup anchored behind calcaneus while curving upper heel collar
    // forward along the Achilles tendon so no posterior gap opens behind the leg, plus dorsal tongue ease.
    let zNew = zOld + dzBase;
    const achHeightT = smooth(0.028, 0.075, yOld);
    const rearZoneT = 1 - smooth(heelZ + 0.005, ankleZ + 0.022, zOld);
    const achPull = (isMale ? 0.022 : 0.015) * achHeightT * rearZoneT;
    zNew += achPull;

    const backGate = smooth(heelZ + 0.020, ankleZ, zOld);
    const frontGate = 1 - smooth(ballZ + 0.015, toeZ, zOld);
    const instepYGate = smooth(0.028, 0.062, yOld);
    const throatBell = Math.exp(-Math.pow((zOld - (ankleZ + 0.010)) / 0.055, 2));
    zNew += 0.018 * throatBell * backGate * frontGate * instepYGate;

    let yNew = yOld;
    if ((kind === 'loafer' || kind === 'sneaker') && isUpperVert && yOld > localSoleTopY + 0.002) {
      const wallT = smooth(localSoleTopY + 0.002, localSoleTopY + 0.022, yOld);
      let lift;
      if (kind === 'loafer') {
        const fwdBoost = smooth(ankleZ - 0.005, ankleZ + 0.045, zNew) * (1 - smooth(ballZ + 0.03, toeZ + dzBase, zNew) * 0.5);
        lift = 0.008 + 0.030 * fwdBoost;
      } else {
        const fwdBoost = smooth(ankleZ - 0.005, ankleZ + 0.045, zNew) * (1 - smooth(ankleZ + 0.095, ballZ + dzBase, zNew));
        lift = 0.006 + 0.018 * fwdBoost;
      }
      yNew = yOld + lift * wallT;
    }

    newPositions[b] = xNew;
    newPositions[b + 1] = yNew;
    newPositions[b + 2] = zNew;
  }

  // Build flush contour footbed deck (materialIndex: 2) directly inside sole welt perimeter per foot.
  const footbedIdxStart = keptIndices.length;
  for (const side of [-1, 1]) {
    const pts = [];
    for (const vi of soleVerts) {
      const b = vi * 3;
      const x = newPositions[b];
      if ((side < 0 && x < 0) || (side > 0 && x >= 0)) {
        pts.push([x, newPositions[b + 1], newPositions[b + 2]]);
      }
    }
    if (pts.length < 12) continue;

    let zMin = Infinity;
    let zMax = -Infinity;
    for (const p of pts) {
      if (p[2] < zMin) zMin = p[2];
      if (p[2] > zMax) zMax = p[2];
    }
    const zSpan = zMax - zMin;
    if (zSpan < 0.05) continue;

    const nRows = 24;
    const slices = [];
    for (let r = 0; r <= nRows; r++) {
      const t = r / nRows;
      const zc = zMin + 0.004 + t * (zSpan - 0.008);
      const halfWin = (zSpan / nRows) * 0.75;
      let topY = -Infinity;
      const winPts = [];
      for (const p of pts) {
        if (Math.abs(p[2] - zc) <= halfWin) {
          winPts.push(p);
          if (p[1] > topY) topY = p[1];
        }
      }
      if (!winPts.length || !Number.isFinite(topY)) continue;
      let xMin = Infinity;
      let xMax = -Infinity;
      for (const p of winPts) {
        if (p[1] >= topY - 0.005) {
          if (p[0] < xMin) xMin = p[0];
          if (p[0] > xMax) xMax = p[0];
        }
      }
      if (!Number.isFinite(xMin) || !Number.isFinite(xMax)) continue;
      const cx = (xMin + xMax) * 0.5;
      const hw = Math.max(0.004, (xMax - xMin) * 0.48);
      slices.push({ z: zc, cx, hw, y: topY + 0.0015 });
    }
    if (slices.length < 3) continue;

    const baseVert = newPositions.length / 3;
    for (let i = 0; i < slices.length; i++) {
      const s = slices[i];
      newPositions.push(s.cx - s.hw, s.y, s.z);
      newPositions.push(s.cx + s.hw, s.y, s.z);
      newUvs.push(0.25, i / Math.max(1, slices.length - 1));
      newUvs.push(0.75, i / Math.max(1, slices.length - 1));
    }
    for (let i = 0; i < slices.length - 1; i++) {
      const a = baseVert + i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      keptIndices.push(a, c, b, b, c, d);
    }
  }
  const footbedIdxCount = keptIndices.length - footbedIdxStart;
  if (footbedIdxCount > 0) {
    keptGroups.push({ start: footbedIdxStart, count: footbedIdxCount, materialIndex: 2 });
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPositions, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(newUvs, 2));
  const useUint32 = newPositions.length / 3 > 65535;
  out.setIndex(new THREE.BufferAttribute(useUint32 ? new Uint32Array(keptIndices) : new Uint16Array(keptIndices), 1));
  for (const g of keptGroups) {
    out.addGroup(g.start, g.count, g.materialIndex);
  }
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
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

/**
 * Vertical placement + clearance of a garment shell for each clothing slot,
 * expressed in the avatar's base (un-morphed) metric space.
 * Enforces the 9-Layer Collision Protocol radial offsets and realistic fabric thickness (0.2 mm to 3.0 mm).
 */
export function resolveShellFit({
  rawSlot,
  garmentText = '',
  isMale = false,
  hasOuterwear = false,
  hasBottom = false,
  garment = null,
  aspect = 0.55,
  shellMask = null,
  isOverCoat = false,
  hasOverCoat = false,
} = {}) {
  const fullText = `${garmentText} ${resolveGarmentMetadataText(garment)}`.toLowerCase();
  const has = (...words) => words.some((w) => fullText.includes(w));
  const isStrapless = has(
    'strapless', 'tube', 'bandeau', 'corset', 'bustier', 'sweetheart',
    'סטרפלס', 'בנדו', 'קורסט', 'מחוך', 'בוסטייה', 'טיוב',
    'sans bretelles', 'trägerlos', 'korsett', 'palabra de honor', 'corse', 'corsé',
    'بدון حمالات', 'كورسيه', 'مشد'
  );
  const isWideOrLoose = has('wide', 'loose', 'baggy', 'oversized', 'hip-hop', 'hip hop', 'cargo', 'relaxed', 'boyfriend', 'flair', 'flare', 'palazzo', 'ball gown', 'רחב', 'רפוי', 'אוברסייז');
  if (rawSlot === 'top') {
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'top',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const isExplicitOuterwear =
      hasUnicodeTerm(fullText, RE_NON_TUCKABLE_TOP) ||
      has('overcoat', 'parka', 'puffer') ||
      yBottom < (isMale ? 0.90 : 0.86);
    const isTuckable = !isExplicitOuterwear;
    const isTucked = hasBottom && isTuckable;
    const yTop = isStrapless ? (isMale ? 1.34 : 1.30) : (isMale ? 1.515 : 1.455);
    const fabricThickness = resolveFabricThickness(fullText, 'top', false);
    // Layer 1 (+0.003m) when tucked into bottom or worn under outerwear; Layer 4 (+0.010m) when worn as outer mid-layer
    const layerOffset = (hasOuterwear || isTucked)
      ? LAYER_COLLISION_OFFSETS.base_top
      : LAYER_COLLISION_OFFSETS.mid_layer;
    return { yTop, yBottom, layerOffset, fabricThickness, isSkirt: false, isStrapless, isWideOrLoose, isTucked, lengthType };
  }
  if (rawSlot === 'outerwear') {
    const idText = `${garmentText} ${garment ? resolveGarmentIdentityText(garment) : ''}`.toLowerCase().trim();
    const cutText = idText || fullText;
    const hasExplicitLongCoat = hasUnicodeTerm(cutText, RE_EXPLICIT_LONG_COAT);
    const isStandardBlazerOrJacket =
      !hasExplicitLongCoat &&
      hasUnicodeTerm(cutText, RE_BLAZER_JACKET_CUT);
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'outerwear',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const fabricThickness = resolveFabricThickness(fullText, 'outerwear', false);
    const layerOffset = isOverCoat
      ? LAYER_COLLISION_OFFSETS.outer_coat
      : (hasOverCoat ? LAYER_COLLISION_OFFSETS.mid_layer + 0.003 : LAYER_COLLISION_OFFSETS.outerwear);
    // Layer 7 (+0.016m, or +0.025m over mid-layer coat): worn strictly outside bottoms and mid-layers
    return {
      yTop: isMale ? 1.520 : 1.460,
      yBottom,
      layerOffset,
      fabricThickness,
      isSkirt: false,
      isStrapless: false,
      isWideOrLoose: !isStandardBlazerOrJacket || isWideOrLoose,
      lengthType,
    };
  }
  if (rawSlot === 'dress') {
    const { lengthType, yBottom } = resolveGarmentLength({
      garment,
      garmentText: fullText,
      slot: 'dress',
      isSkirt: false,
      shellMask,
      aspect,
      isMale,
    });
    const yTop = isStrapless ? (isMale ? 1.34 : 1.30) : (isMale ? 1.515 : 1.455);
    const fabricThickness = resolveFabricThickness(fullText, 'dress', false);
    return {
      yTop,
      yBottom,
      layerOffset: LAYER_COLLISION_OFFSETS.mid_layer,
      fabricThickness,
      isSkirt: false,
      isStrapless,
      isWideOrLoose,
      lengthType,
    };
  }
  if (rawSlot === 'bottom') {
    const isSkirt = hasUnicodeTerm(fullText, RE_SKIRT_TERMS);
    const { lengthType, yBottom } = resolveBottomLength({
      garment,
      garmentText: fullText,
      aspect,
      isMale,
      isSkirt,
      shellMask,
    }) || {};
    const fabricThickness = resolveFabricThickness(fullText, 'bottom', isSkirt);
    return {
      yTop: isMale ? 1.08 : 1.05,
      yBottom,
      layerOffset: LAYER_COLLISION_OFFSETS.bottom,
      fabricThickness,
      isSkirt,
      isStrapless: false,
      isWideOrLoose,
      lengthType,
    };
  }
  return null;
}

/**
 * GarmentMesh3D
 *
 * Renders an active outfit piece in the 3D Try-On Dressing Room. Clothing keeps the
 * silhouette of its own photo (sleeves, pant legs, hem) as a front/back shell that is
 * inflated to the avatar's body profile; item-group back views supply the back sheet.
 * Footwear and accessories use dedicated fitted geometry.
 */


/**
 * Displaces vertices radially outward with deterministic sinusoidal bunching along
 * the torso/armpit/hem when a loose inner garment is forced under a tight outer layer.
 */
function applyLayeringBunchingDisplacement(geo, amplitude = 0.011) {
  const pos = geo?.attributes?.position;
  if (!pos) return geo;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0.72 || y > 1.48) continue;
    const rad = Math.hypot(x, z);
    if (rad < 0.03) continue;
    const wave = 0.55 + 0.45 * Math.sin(y * 34.0 + Math.abs(x) * 18.0);
    const bump = amplitude * wave;
    pos.setX(i, x + (x / rad) * bump);
    pos.setZ(i, z + (z / rad) * bump);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals?.();
  return geo;
}

export function GarmentMeshCore({
  garment,
  slot,
  isMale = false,
  visible = true,
  hasOuterwear = false,
  hasBottom = false,
  hasTop = false,
  hasNecktie = false,
  hasCollaredTop = false,
  collarMode = 'auto',
  shoeKind = null,
  shoeCollar = 0,
  morphInfluences = null,
  footPose = null,
  showAvatar = true,
  standaloneMode = false,
  morphField = null,
  extraLayerOffset = 0,
  renderOrderOffset = 0,
  hoodMode = 'off',
  hasHoodOn = false,
  bandanaStyle = null,
  layeringConflict = null,
  showConflictHighlight = true,
  isOverCoat = false,
  hasOverCoat = false,
  hasSleevedOverCoat = false,
  hasCoatLayer = false,
}) {
  const isStandalone = Boolean(!showAvatar || standaloneMode);
  const patternLabel = String(garment?.pattern || garment?.rawItem?.pattern || '').toLowerCase().trim();
  const metadataText = useMemo(() => resolveGarmentMetadataText(garment), [garment]);
  const rawSlot = resolveGarmentSlot(garment, slot || garment?.slot);
  const garmentText = metadataText;
  const backSynthProfile = useMemo(
    () => resolveBackSynthesisProfile({ garmentText, rawSlot, patternLabel }),
    [garmentText, rawSlot, patternLabel]
  );
  const isPatterned = backSynthProfile.isExplicitPattern;
  const {
    texture,
    opaqueTexture = null,
    filledTexture = null,
    dominantColor,
    hasSleeves: autoHasSleeves,
    aspect = 1.0,
    solidU = 0.5,
    solidV = 0.5,
    topUvLayout = null,
    shoeLayout = null,
    bagLayout = null,
    gloveLayout = null,
    beltLayout = null,
    headwearLayout = null,
    headwearAtlasTexture = null,
    multiViewBeltStrapTexture = null,
    canvas: cropCanvas = null,
    cleanCropImgData = null,
    sideShoeImgData = null,
    sideShoeLayout = null,
    backShoeImgData = null,
    backShoeLayout = null,
    shellMask = null,
    backTexture = null,
    fabricTileTexture = null,
    fabricTileMeta = null,
    collarTexture = null,
    hoodTexture = null,
    backSource = null,
    ready: textureReady = false,
  } = useGarmentTexture(garment?.url, garment?.extraViews, isPatterned, backSynthProfile, garment?.extraViewMeta);

  const pbrProps = useMemo(() => resolveMaterialPBRProps(garmentText, rawSlot), [garmentText, rawSlot]);
  const footwearSpec = useMemo(
    () =>
      rawSlot === 'shoes'
        ? normalizeFootwearSpecWithLayout(
            normalizeSlipOnFootwearSpec(
              normalizeFlatFootwearSpec(resolveFootwearSpec(garment), garmentText),
              garmentText
            ),
            shoeLayout,
            garmentText
          )
        : null,
    [rawSlot, garment, garmentText, shoeLayout]
  );
  const bagSpec = useMemo(
    () => (rawSlot === 'bag' ? resolveBagSpec(garment, aspect) : null),
    [rawSlot, garment, aspect]
  );
  const gloveSpec = useMemo(
    () => (rawSlot === 'gloves' ? resolveGloveSpec({ ...(garment || {}), title: garmentText }) : null),
    [rawSlot, garment, garmentText]
  );
  const beltSpec = useMemo(
    () => (rawSlot === 'belt' ? resolveBeltSpec(garment, garmentText) : null),
    [rawSlot, garment, garmentText]
  );
  const beltStrapTexture = useMemo(() => {
    if (rawSlot !== 'belt' || typeof document === 'undefined') return null;
    try {
      const canvas = document.createElement('canvas');
      drawBeltStrapTextureCanvas(canvas, beltLayout, beltSpec);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  }, [rawSlot, beltLayout, beltSpec]);

  useEffect(() => {
    return () => {
      beltStrapTexture?.dispose?.();
    };
  }, [beltStrapTexture]);

  const shoeTextures = useMemo(() => {
    if (rawSlot !== 'shoes' || !shoeLayout || shoeLayout.mode === 'side') return null;
    const kind = footwearSpec?.kind || 'sneaker';
    if (!cleanCropImgData && !cropCanvas) return null;
    if (kind === 'boot' || kind === 'ankle_boot' || kind === 'flat' || kind === 'heel') {
      try {
        return buildBootSurfaceTextures({
          imgData: cleanCropImgData,
          canvas: cropCanvas,
          shoeLayout,
          dominantColor,
        });
      } catch {
        return null;
      }
    }
    if (kind !== 'sneaker' && kind !== 'loafer') return null;
    try {
      return buildShoeSurfaceTextures({
        imgData: cleanCropImgData,
        canvas: cropCanvas,
        shoeLayout,
        dominantColor,
        sideViewImgData: sideShoeImgData,
        sideViewLayout: sideShoeLayout,
        backViewImgData: backShoeImgData,
        backViewLayout: backShoeLayout,
      });
    } catch {
      return null;
    }
  }, [rawSlot, footwearSpec?.kind, shoeLayout, cleanCropImgData, cropCanvas, dominantColor, sideShoeImgData, sideShoeLayout, backShoeImgData, backShoeLayout]);

  useEffect(() => {
    return () => {
      shoeTextures?.upperTexture?.dispose?.();
      shoeTextures?.tongueTexture?.dispose?.();
    };
  }, [shoeTextures]);

  const effectiveShoeLayout = useMemo(() => {
    if (!shoeLayout) return null;
    if (!shoeTextures) return shoeLayout;
    return {
      ...shoeLayout,
      hasUnwrappedUpperAtlas: Boolean(shoeTextures.hasUnwrappedUpperAtlas),
      hasDedicatedTongueTexture: Boolean(shoeTextures.hasDedicatedTongueTexture),
      hasBootAtlas: Boolean(shoeTextures.hasBootAtlas),
    };
  }, [shoeLayout, shoeTextures]);

  // ── Silhouette shell fit: resolve early so base geometry and templates can safely use shellFit parameters ──
  const shellFit = useMemo(
    () => resolveShellFit({ rawSlot, garmentText, isMale, hasOuterwear, hasBottom, garment, aspect, shellMask, isOverCoat, hasOverCoat }),
    [rawSlot, garmentText, isMale, hasOuterwear, hasBottom, garment, aspect, shellMask, isOverCoat, hasOverCoat]
  );
  const fitProfile = useMemo(
    () => analyzeGarmentFit({
      garment,
      rawSlot,
      garmentText,
      shellMask,
      isSkirt: Boolean(shellFit?.isSkirt),
    }),
    [garment, rawSlot, garmentText, shellMask, shellFit]
  );
  const itemIsHooded = useMemo(
    () => isHoodedGarment({
      rawSlot,
      garmentText,
      slot: slot || garment?.slot,
      category: garment?.category || garment?.rawItem?.category,
    }),
    [rawSlot, garmentText, slot, garment]
  );

  const apparelSilhouette = useMemo(
    () =>
      (['dress', 'bottom', 'top', 'outerwear'].includes(rawSlot)) && shellMask
        ? extractApparelSilhouetteProfile({
            shellMask,
            aspect,
            rawSlot,
            isSkirt: Boolean(shellFit?.isSkirt),
            garment,
            garmentText,
          })
        : null,
    [rawSlot, shellMask, aspect, shellFit?.isSkirt, garment, garmentText]
  );

  const fabricTileInfo = useMemo(() => {
    if (!fabricTileMeta || !fabricTileTexture) return null;
    return resolveFabricTileInfo({ fabricTileMeta, topUvLayout, shellFit, isMale, rawSlot });
  }, [fabricTileMeta, fabricTileTexture, topUvLayout, shellFit, isMale, rawSlot]);

  // Build the appropriate 3D geometry matching this slot and garment type
  // (authored in the avatar's base, un-morphed coordinate space)
  const baseGeometry = useMemo(() => {
    if (!visible) return null;

    // Morph-driven reshaping is applied afterwards via the avatar morph field
    const yShift = 0;
    const rxShift = Number.isFinite(extraLayerOffset) ? extraLayerOffset : 0;

    // 1. TOP (Parametric Photo-Silhouette Tops, Corsets, Bustiers, Strapless & Hoodies)
    if (rawSlot === 'top') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'top', aspect, garment });
      const necklineStyle = detectNecklineStyle({ garmentText, garment });
      const isStraplessTop = shellFit?.isStrapless || necklineStyle === 'strapless' || necklineStyle === 'sweetheart';
      const isExplicitOuterwear = hasUnicodeTerm(garmentText, RE_NON_TUCKABLE_TOP);
      const isTuckable = !isExplicitOuterwear;
      const isConflictingInner = Boolean(
        layeringConflict && (layeringConflict.inner_role || 'top') === 'top'
      );
      const isTucked = hasBottom && isTuckable && !isConflictingInner;
      const baseTopOff = Math.min(LAYER_COLLISION_OFFSETS.mid_layer, 0.0055);
      const layerOffset = (
        isConflictingInner
          ? Math.max(LAYER_COLLISION_OFFSETS.mid_layer, 0.017)
          : (hasOuterwear || isTucked)
            ? LAYER_COLLISION_OFFSETS.base_top
            : (hasBottom ? Math.min(LAYER_COLLISION_OFFSETS.mid_layer, 0.0065) : baseTopOff)
      ) + rxShift;

      const topGeo = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasSleeves: (!hasOuterwear || isConflictingInner) && !isStraplessTop && (sleeveStyle.type !== 'sleeveless' || Boolean(apparelSilhouette?.sleeveFromMask)),
        sleeveFactor: (hasOuterwear && !isConflictingInner) || isStraplessTop ? 0 : Math.max(sleeveStyle.factor, apparelSilhouette?.sleeveFromMask?.factor || 0),
        hasBottom,
        hasOuterwear,
        isTucked,
        isHooded: itemIsHooded,
        hoodMode,
        hasNecktie,
        collarMode,
        yTop: shellFit?.yTop,
        yBottom: shellFit?.yBottom,
        layerOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle,
        topUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
      if (isConflictingInner && topGeo) {
        applyLayeringBunchingDisplacement(topGeo, 0.011);
      }
      if (
        topGeo &&
        topUvLayout &&
        (topUvLayout.left?.hasBand || topUvLayout.right?.hasBand) &&
        sleeveStyle.factor <= 0.62 &&
        !topGeo.userData?.hasMappedSleeveUvs &&
        topGeo.attributes?.uv &&
        !fabricTileInfo?.applyToSleeves
      ) {
        remapTopTshirtSleeveUvs(topGeo.attributes.position, topGeo.attributes.uv, topUvLayout, topGeo);
      }
      return topGeo;
    }

    // 2. OUTERWEAR (Parametric Photo-Silhouette Blazers, Coats, Trenches, Cardigans & Hooded Outerwear)
    if (rawSlot === 'outerwear') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'outerwear', aspect, garment });
      const necklineStyle = detectNecklineStyle({ garmentText, garment });
      const isConflictingOuter = Boolean(
        layeringConflict && (layeringConflict.outer_role || 'outerwear') === 'outerwear'
      );
      const coatDelta = LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear;
      const baseOwOff = isOverCoat
        ? LAYER_COLLISION_OFFSETS.outer_coat
        : (hasOverCoat ? LAYER_COLLISION_OFFSETS.mid_layer + 0.003 : LAYER_COLLISION_OFFSETS.outerwear);
      const extraCoatShift = isOverCoat ? Math.max(0, rxShift - coatDelta) : rxShift;
      const layerOffset = baseOwOff - (isConflictingOuter ? 0.004 : 0) + extraCoatShift;
      const suppressInnerSleeves = Boolean(hasSleevedOverCoat && !isConflictingOuter);

      return createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        hasSleeves: !suppressInnerSleeves && (sleeveStyle.type !== 'sleeveless' || Boolean(apparelSilhouette?.sleeveFromMask)),
        sleeveFactor: suppressInnerSleeves ? 0 : Math.max(sleeveStyle.factor, apparelSilhouette?.sleeveFromMask?.factor || 0),
        hasBottom,
        hasOuterwear: suppressInnerSleeves,
        isTucked: false,
        isHooded: itemIsHooded,
        hoodMode,
        hasNecktie,
        collarMode,
        yTop: shellFit?.yTop,
        yBottom: shellFit?.yBottom,
        layerOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle,
        topUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 3. DRESS (Parametric Photo-Silhouette Contoured Dress)
    if (rawSlot === 'dress') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'dress', aspect, garment });
      const necklineStyle = detectNecklineStyle({ garmentText, garment });
      const hasExplicitDressSleeves =
        hasUnicodeTerm(garmentText, buildUnicodeTermRegex(['sleeve', 'sleeves', 'שרוול', 'שרוולים', 'manche', 'manga', 'ärmel'])) ||
        Boolean(garment?.garment_anatomy?.sleeve_length && garment.garment_anatomy.sleeve_length !== 'sleeveless');
      const hasDressSleeves =
        (sleeveStyle.type !== 'sleeveless' && (autoHasSleeves || hasExplicitDressSleeves || sleeveStyle.factor >= 0.90)) ||
        Boolean(apparelSilhouette?.sleeveFromMask);

      const isConflictingDress = Boolean(layeringConflict && layeringConflict.inner_role === 'dress');
      const dressGeo = createRealisticDressGeometry({
        isMale,
        hasSleeves: (hasDressSleeves && sleeveStyle.type !== 'sleeveless') || Boolean(apparelSilhouette?.sleeveFromMask),
        sleeveFactor: Math.max(sleeveStyle.factor, apparelSilhouette?.sleeveFromMask?.factor || 0),
        yTop: shellFit?.yTop,
        yBottom: shellFit?.yBottom,
        layerOffset: (isConflictingDress ? Math.max(LAYER_COLLISION_OFFSETS.mid_layer, 0.017) : LAYER_COLLISION_OFFSETS.mid_layer) + rxShift,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle,
        topUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
      if (isConflictingDress && dressGeo) {
        applyLayeringBunchingDisplacement(dressGeo, 0.011);
      }
      return dressGeo;
    }

    // 4. BOTTOM (Parametric Photo-Silhouette Skirts, Trousers & Shorts)
    if (rawSlot === 'bottom') {
      const isSkirt = Boolean(shellFit?.isSkirt) || hasUnicodeTerm(garmentText, RE_SKIRT_TERMS);
      const isShorts = !isSkirt && (
        hasUnicodeTerm(garmentText, RE_SHORTS_TERMS) ||
        shellFit?.lengthType === 'shorts' ||
        shellFit?.lengthType === 'mini_shorts' ||
        shellFit?.lengthType === 'bermuda'
      );

      const hasBootShoe = shoeKind === 'boot' || shoeKind === 'ankle_boot';
      return createRealisticBottomGeometry({
        isMale,
        isSkirt,
        isShorts,
        yTop: (isMale ? 1.08 : 1.05) + yShift,
        yHem: shellFit?.yBottom,
        layerOffset: LAYER_COLLISION_OFFSETS.bottom + rxShift,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        hasBootShoe,
        bootCollarY: hasBootShoe ? (Number(shoeCollar) || (shoeKind === 'boot' ? 0.40 : 0.15)) : 0,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 5. SHOES
    if (rawSlot === 'shoes') {
      const rawShoeGeo = createRealisticFootwearGeometry({
        isMale,
        spec: footwearSpec,
        layout: effectiveShoeLayout,
        standalone: isStandalone,
      });
      return refineClosedShoeGeometry(rawShoeGeo, {
        isMale,
        spec: footwearSpec,
        standalone: isStandalone,
      });
    }

    // 6. BAGS (backpack, belt_bag, crossbody, shoulder, tote, handbag, clutch)
    if (rawSlot === 'bag') {
      const coatBoost = hasCoatLayer && hasOuterwear ? (LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear) : 0;
      const bagLayerOffset =
        (hasOuterwear ? LAYER_COLLISION_OFFSETS.outer_accessory : LAYER_COLLISION_OFFSETS.mid_layer + 0.004) + coatBoost + rxShift;
      return createRealisticBagGeometry({
        isMale,
        spec: bagSpec,
        layerOffset: bagLayerOffset,
        standalone: isStandalone,
        shellMask,
      });
    }

    // 7. HEADWEAR (Baseball Caps, Fedoras, Beanies, Berets, Cowboy Hats, Headscarves)
    if (rawSlot === 'headwear') {
      const hatOffset = LAYER_COLLISION_OFFSETS.outer_accessory + rxShift;
      return createRealisticHeadwearGeometry({
        isMale,
        layerOffset: hatOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        headwearLayout,
        bandanaStyle,
        hasHoodOn: Boolean(hasHoodOn),
      });
    }

    // 7b. GLOVES & MITTENS (Full 5-finger, fingerless, mittens, opera/elbow gloves)
    if (rawSlot === 'gloves') {
      const gloveOffset = Math.max(0.0024, (extraLayerOffset || 0) + 0.0028);
      return createRealisticGlovesGeometry({
        isMale,
        spec: gloveSpec,
        layout: gloveLayout,
        layerOffset: gloveOffset,
        standalone: isStandalone,
        garment,
      });
    }

    // 8. ACCESSORIES (watch, necktie/scarf, belt, glasses)
    const coatBoost = hasCoatLayer && rawSlot !== 'belt' ? (LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear) : 0;
    const accessoryLayerOffset =
      (rawSlot === 'necktie'
        ? LAYER_COLLISION_OFFSETS.outer_accessory
        : rawSlot === 'belt'
          ? LAYER_COLLISION_OFFSETS.belt
          : LAYER_COLLISION_OFFSETS.outer_accessory) + coatBoost;
    return createAnatomicalAccessoryGeometry(rawSlot, {
      isMale,
      layerOffset: accessoryLayerOffset + rxShift,
      hasBottom,
      hasOuterwear,
      hasTop,
      hasCollaredTop,
      collarOpen: collarMode === 'open',
      garmentText,
      aspect,
      beltSpec,
      beltLayout,
    });
  }, [visible, rawSlot, garmentText, isMale, hasOuterwear, hasBottom, hasTop, hasNecktie, hasCollaredTop, collarMode, shoeKind, shoeCollar, autoHasSleeves, aspect, solidU, solidV, topUvLayout, fabricTileInfo, footwearSpec, effectiveShoeLayout, bagSpec, gloveSpec, gloveLayout, beltSpec, beltLayout, headwearLayout, bandanaStyle, hasHoodOn, isStandalone, shellMask, shellFit, fitProfile, apparelSilhouette, garment, extraLayerOffset, itemIsHooded, hoodMode, layeringConflict, isOverCoat, hasOverCoat, hasSleevedOverCoat, hasCoatLayer]);

  const geometry = useMemo(() => {
    const isRigidAccessory = rawSlot === 'headwear' || rawSlot === 'glasses';
    const upperHasArmSleeves =
      ['top', 'outerwear', 'dress'].includes(rawSlot) &&
      (baseGeometry?.userData?.hasSleeves === true ||
        (baseGeometry?.userData?.hasSleeves === undefined &&
          Boolean(baseGeometry?.userData?.yTop) &&
          !baseGeometry?.userData?.isStrapless &&
          (Boolean(apparelSilhouette?.sleeveFromMask) || detectSleeveStyle({ garmentText, rawSlot, aspect, garment }).factor > 0.05)));
    const morphed = isStandalone
      ? baseGeometry
      : applyAvatarMorphsToGeometry(baseGeometry, morphField, morphInfluences, {
          includeArms:
            rawSlot === 'watch' ||
            rawSlot === 'gloves' ||
            upperHasArmSleeves ||
            (rawSlot === 'bag' &&
              bagSpec &&
              !bagSpec.hasLongShoulderStrap &&
              bagSpec.kind !== 'backpack' &&
              bagSpec.kind !== 'belt_bag'),
          rigidAnchor: isRigidAccessory,
          exactLowerBody: rawSlot === 'shoes' || (rawSlot === 'bottom' && !shellFit?.isSkirt),
          minClearance: rawSlot === 'outerwear' ? (isOverCoat ? 0.029 : (hasOverCoat ? 0.015 : 0.022)) : undefined,
        });
    // Footwear follows the heeled foot pose applied to the avatar
    return rawSlot === 'shoes' ? poseGeometry(morphed, footPose) : morphed;
  }, [baseGeometry, morphField, morphInfluences, rawSlot, bagSpec, footPose, isStandalone, shellFit?.isSkirt, apparelSilhouette, autoHasSleeves, garmentText, aspect, garment, isOverCoat, hasOverCoat]);

  const heelGeometry = useMemo(
    () => (rawSlot === 'shoes' && visible && footwearSpec && footwearSpec.heelHeight >= 0.02
      ? createHeelGeometry({ isMale, spec: footwearSpec, pose: footPose })
      : null),
    [rawSlot, visible, isMale, footwearSpec, footPose]
  );

  const hardwareGeometry = useMemo(() => {
    if (rawSlot !== 'shoes' || !visible || !footwearSpec) return null;
    const baseHw = createFootwearHardwareGeometry({ isMale, spec: footwearSpec, layout: shoeLayout, pose: null });
    if (!baseHw) return null;
    const morphedHw = isStandalone
      ? baseHw
      : applyAvatarMorphsToGeometry(baseHw, morphField, morphInfluences, {
          exactLowerBody: true,
        });
    const posedHw = poseGeometry(morphedHw, footPose);
    if (morphedHw !== baseHw) baseHw.dispose?.();
    if (posedHw !== morphedHw) morphedHw.dispose?.();
    return posedHw;
  }, [rawSlot, visible, isMale, footwearSpec, shoeLayout, footPose, isStandalone, morphField, morphInfluences]);

  // VRAM cleanup: dispose transient morphed and generated geometries on unmount / recompute
  useEffect(() => {
    return () => {
      if (baseGeometry) baseGeometry.dispose?.();
      if (geometry && geometry !== baseGeometry) geometry.dispose?.();
      if (heelGeometry) heelGeometry.dispose?.();
      if (hardwareGeometry) hardwareGeometry.dispose?.();
    };
  }, [baseGeometry, geometry, heelGeometry, hardwareGeometry]);

  const isHijab = useMemo(() => {
    if (rawSlot !== 'headwear') return false;
    const hatKind = baseGeometry?.userData?.hatKind;
    if (hatKind === 'hijab') return true;
    if (
      hatKind &&
      ['baseball_cap', 'beanie', 'fedora', 'cowboy', 'beret', 'flat_cap', 'legionnaire', 'trapper', 'newsboy', 'bandana', 'headband'].includes(hatKind)
    ) {
      return false;
    }
    return isHijabGarment(garmentText, garment);
  }, [rawSlot, baseGeometry, garmentText, garment]);

  const hijabTexture = useMemo(() => {
    if (!visible || !isHijab || typeof document === 'undefined') return null;
    if (!cleanCropImgData && !cropCanvas) return null;
    try {
      return createSynthesizedHijabTexture({
        imgData: cleanCropImgData,
        canvas: cropCanvas,
        dominantColor,
      });
    } catch {
      return null;
    }
  }, [visible, isHijab, cleanCropImgData, cropCanvas, dominantColor]);

  useEffect(() => {
    return () => {
      hijabTexture?.dispose?.();
    };
  }, [hijabTexture]);

  const isTuckableTop = checkTuckableTop(rawSlot, garmentText);
  const shouldTuck = isTuckableTop && hasBottom;
  const isOpaqueSlot = ['top', 'outerwear', 'dress', 'bottom', 'shoes', 'bag', 'belt', 'necktie', 'watch', 'headwear', 'gloves'].includes(rawSlot);

  const hasLapelProfileAttr = Boolean(baseGeometry?.attributes?.aLapelProfile);
  const collarLapelConfig = useMemo(() => {
    if (!hasLapelProfileAttr || !['top', 'outerwear', 'dress'].includes(rawSlot)) {
      return resolveCollarLapelShaderConfig({ rawSlot: 'none' });
    }
    const geoUD = baseGeometry?.userData;
    return resolveCollarLapelShaderConfig({
      rawSlot,
      garmentText,
      isTailoredBlazer: typeof geoUD?.isTailoredBlazer === 'boolean' ? geoUD.isTailoredBlazer : undefined,
      isBlazerOrJacket: typeof geoUD?.hasLapelOuterwear === 'boolean' ? geoUD.hasLapelOuterwear : undefined,
      isHooded: itemIsHooded,
      hoodMode,
      isCollaredShirt: typeof geoUD?.hasStandingCollar === 'boolean' ? geoUD.hasStandingCollar : hasCollaredTop,
      collarOpen: typeof geoUD?.collarOpen === 'boolean' ? geoUD.collarOpen : (collarMode === 'open' ? true : collarMode === 'buttoned' ? false : !hasNecktie),
      collarPreset: geoUD?.collarPreset || null,
    });
  }, [hasLapelProfileAttr, rawSlot, garmentText, baseGeometry, itemIsHooded, hoodMode, hasCollaredTop, collarMode, hasNecktie]);
  const hasActiveCollarShader = collarLapelConfig.kind > 0;

  const fallbackMaterials = useMemo(() => {
    const fallbackCol = dominantColor && dominantColor !== '#ffffff' && dominantColor !== '#222226' && dominantColor !== '#18181B' ? dominantColor : '#CBD5E1';
    const isCoreClothing = ['top', 'outerwear', 'dress', 'bottom'].includes(rawSlot);
    const owBias = isOverCoat ? -9 : (hasOverCoat ? -6 : -7);
    const slotBias = rawSlot === 'outerwear' ? owBias : (rawSlot === 'belt' ? -5 : (rawSlot === 'bottom' ? -4 : (shouldTuck ? -1 : -2)));
    const totalBias = slotBias - (renderOrderOffset || 0) * 2;
    const isConflictHighlightedOuter = Boolean(
      showConflictHighlight &&
      layeringConflict &&
      rawSlot === (layeringConflict.outer_role || 'outerwear')
    );
    const conflictEmissiveProps = isConflictHighlightedOuter
      ? { emissive: new THREE.Color('#f59e0b'), emissiveIntensity: 0.22 }
      : {};
    const baseProps = {
      roughness: pbrProps.roughness,
      metalness: pbrProps.metalness,
      envMapIntensity: pbrProps.envMapIntensity,
      side: THREE.DoubleSide,
      transparent: !isCoreClothing && !isOpaqueSlot,
      alphaTest: isOpaqueSlot ? 0 : 0.02,
      depthWrite: true,
      ...(isHijab ? { flatShading: false } : {}),
      polygonOffset: true,
      polygonOffsetFactor: totalBias,
      polygonOffsetUnits: totalBias,
      ...conflictEmissiveProps,
    };
    const frontMap = (rawSlot === 'shoes'
      ? (shoeTextures?.upperTexture || filledTexture || opaqueTexture || texture)
      : rawSlot === 'headwear'
        ? ((isHijab && hijabTexture) || headwearAtlasTexture || filledTexture || opaqueTexture || texture)
        : ['top', 'outerwear', 'dress', 'bottom', 'bag', 'belt', 'necktie', 'watch', 'gloves'].includes(rawSlot)
          ? (filledTexture || opaqueTexture || texture)
          : texture) || null;
    const frontCol = rawSlot === 'shoes'
      ? ((shoeTextures?.upperTexture || opaqueTexture || texture) ? '#FFFFFF' : (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#94A3B8'))
      : rawSlot === 'bag'
        ? ((filledTexture || opaqueTexture || texture) ? '#FFFFFF' : (bagLayout?.bodyColor || dominantColor || '#3b2f2a'))
        : rawSlot === 'gloves'
          ? (frontMap ? '#FFFFFF' : (gloveLayout?.dominantHex || dominantColor || '#4b5563'))
          : (frontMap ? '#FFFFFF' : dominantColor || '#CBD5E1');

    const frontMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      color: frontCol,
      map: frontMap,
    });
    if (rawSlot === 'bag') {
      const bodyHex = bagLayout?.bodyColor || (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#3b2f2a');
      const strapHex = bagLayout?.strapColor || bodyHex;
      const sideBackMap = backTexture || null;
      const bodyMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.45, pbrProps.roughness),
        metalness: 0.05,
        color: sideBackMap ? '#FFFFFF' : bodyHex,
        map: sideBackMap,
      });
      const strapMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.50, pbrProps.roughness),
        metalness: 0.04,
        color: strapHex,
        map: null,
      });
      const hardwareMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        color: bagSpec?.hardwareTone === 'gold' ? '#d4af37' : '#d8dde6',
        metalness: 0.90,
        roughness: 0.20,
        envMapIntensity: 1.45,
        map: null,
      });
      return [frontMat, bodyMat, strapMat, hardwareMat];
    }
    if (rawSlot === 'shoes') {
      const isSandal = footwearSpec?.kind === 'sandal';
      const footbedHex = shoeLayout?.footbedColor || dominantColor || shoeLayout?.soleColor || '#7a5238';
      let soleHex = shoeLayout?.soleColor || (isSandal ? '#4a3224' : '#e2e4e8');
      if (isSandal && soleHex.toLowerCase() === footbedHex.toLowerCase()) {
        const m = soleHex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (m) {
          const dark = (hex) => Math.max(0, Math.round(parseInt(hex, 16) * 0.82)).toString(16).padStart(2, '0');
          soleHex = `#${dark(m[1])}${dark(m[2])}${dark(m[3])}`;
        }
      }
      const soleMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.58, pbrProps.roughness),
        metalness: 0.02,
        color: soleHex,
        map: null,
      });
      const liningMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: isSandal ? THREE.FrontSide : THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: isSandal ? 0.78 : 0.92,
        metalness: 0.0,
        color: isSandal ? footbedHex : (shoeLayout?.insoleColor || shoeLayout?.liningColor || '#1c1f26'),
        map: null,
      });
      const tongueMap = shoeTextures?.tongueTexture || null;
      const tongueMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.56, pbrProps.roughness),
        metalness: 0.02,
        color: tongueMap ? '#FFFFFF' : (shoeLayout?.tongueColor || '#f2f3f5'),
        map: tongueMap,
      });
      return [frontMat, soleMat, liningMat, tongueMat];
    }
    if (rawSlot === 'gloves') {
      let liningHex = '#22262e';
      const cuffCol = gloveLayout?.cuffHex || gloveLayout?.dominantHex || dominantColor;
      const m = typeof cuffCol === 'string' && cuffCol.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
      if (m) {
        const shade = (hex) => Math.max(0, Math.round(parseInt(hex, 16) * 0.52)).toString(16).padStart(2, '0');
        liningHex = `#${shade(m[1])}${shade(m[2])}${shade(m[3])}`;
      }
      const gloveLiningMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: 0.92,
        metalness: 0.0,
        color: liningHex,
        map: null,
      });
      return [frontMat, gloveLiningMat];
    }
    if (rawSlot === 'belt') {
      const hardwareColorMap = {
        gold: '#d4af37',
        rose_gold: '#cf967e',
        gunmetal: '#4b5058',
        silver: '#d8dde6',
      };
      const resolvedTone = beltSpec?.explicitTone || beltLayout?.hardwareTone || 'silver';
      const resolvedHwHex = hardwareColorMap[resolvedTone] || beltLayout?.hardwareHex || '#d8dde6';
      const effectiveBeltStrapTexture = multiViewBeltStrapTexture || beltStrapTexture;
      const strapMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        roughness: beltSpec?.isPatent ? 0.22 : (beltSpec?.isSuede ? 0.88 : 0.44),
        metalness: 0.04,
        envMapIntensity: beltSpec?.isPatent ? 1.15 : 0.85,
        color: effectiveBeltStrapTexture ? '#FFFFFF' : (beltLayout?.strapHex || fallbackCol),
        map: effectiveBeltStrapTexture || null,
      });
      const buckleHardwareMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        color: resolvedHwHex,
        metalness: 0.92,
        roughness: 0.18,
        envMapIntensity: 1.55,
        map: null,
      });
      return [strapMat, buckleHardwareMat];
    }
    if (rawSlot === 'glasses') {
      const templeHex = dominantColor && dominantColor !== '#ffffff' && dominantColor !== '#CBD5E1'
        ? dominantColor
        : '#1f2329';
      const templeMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.min(0.42, pbrProps.roughness),
        metalness: Math.max(0.14, pbrProps.metalness),
        envMapIntensity: 1.25,
        color: templeHex,
        map: null,
      });
      return [frontMat, templeMat];
    }
    const resolvedBackMap = rawSlot === 'headwear' && ((isHijab && hijabTexture) || headwearAtlasTexture)
      ? ((isHijab && hijabTexture) || headwearAtlasTexture)
      : (backTexture || null);
    const backMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      color: resolvedBackMap ? '#FFFFFF' : fallbackCol,
      map: resolvedBackMap,
    });
    const resolvedFabricTileMap = (rawSlot === 'headwear' && isHijab && hijabTexture)
      ? hijabTexture
      : (fabricTileTexture || resolvedBackMap || frontMap);
    const fabricTileMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      color: resolvedFabricTileMap ? '#FFFFFF' : fallbackCol,
      map: resolvedFabricTileMap,
    });
    const resolvedCollarMap = itemIsHooded
      ? (hoodTexture || resolvedBackMap || resolvedFabricTileMap)
      : (collarTexture || resolvedFabricTileMap);
    const collarMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      ...(itemIsHooded ? { shadowSide: THREE.BackSide } : {}),
      color: resolvedCollarMap ? '#FFFFFF' : fallbackCol,
      map: resolvedCollarMap,
    });
    if (hasActiveCollarShader) {
      attachCollarLapelShader(frontMat, collarLapelConfig);
      if (!itemIsHooded) {
        attachCollarLapelShader(collarMat, collarLapelConfig);
      }
    }
    return [frontMat, backMat, fabricTileMat, collarMat];
  }, [filledTexture, opaqueTexture, texture, headwearAtlasTexture, hijabTexture, isHijab, multiViewBeltStrapTexture, backTexture, fabricTileTexture, collarTexture, hoodTexture, itemIsHooded, backSource, dominantColor, pbrProps, rawSlot, isOpaqueSlot, shouldTuck, shoeLayout, shoeTextures, footwearSpec, bagLayout, bagSpec, gloveLayout, beltLayout, beltSpec, beltStrapTexture, renderOrderOffset, layeringConflict, showConflictHighlight, hasActiveCollarShader, isOverCoat, hasOverCoat]);

  useEffect(() => {
    if (!hasActiveCollarShader) return;
    updateCollarLapelUniforms(fallbackMaterials[0], collarLapelConfig);
    if (!itemIsHooded) {
      updateCollarLapelUniforms(fallbackMaterials[3], collarLapelConfig);
    }
  }, [fallbackMaterials, hasActiveCollarShader, collarLapelConfig, itemIsHooded]);

  useEffect(() => {
    return () => {
      fallbackMaterials.forEach((m) => m?.dispose?.());
    };
  }, [fallbackMaterials]);

  if (!visible || !garment) return null;

  const isAccessory = ['belt', 'glasses', 'watch', 'headwear', 'gloves', 'bag', 'jewelry', 'necktie', 'scarf', 'accessory'].includes(rawSlot);
  const isClothing = ['top', 'outerwear', 'dress', 'bottom'].includes(rawSlot);
  if (!textureReady && !isAccessory) return null;
  if (!isAccessory && !isClothing && !texture && !filledTexture && !opaqueTexture) return null;

  const renderOrder = resolveGarmentRenderOrder(rawSlot, garmentText, shouldTuck) + (Number.isFinite(renderOrderOffset) ? renderOrderOffset * 0.1 : 0);

  return (
    <>
      {heelGeometry && (
        <mesh geometry={heelGeometry} castShadow receiveShadow renderOrder={renderOrder}>
          <meshStandardMaterial
            color={dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#1e293b'}
            roughness={0.35}
            metalness={0.12}
          />
        </mesh>
      )}
      {hardwareGeometry && (
        <mesh geometry={hardwareGeometry} castShadow receiveShadow renderOrder={renderOrder}>
          <meshStandardMaterial
            color={footwearSpec?.hardwareTone === 'brass' ? '#a8875a' : '#d8dde6'}
            metalness={0.90}
            roughness={footwearSpec?.hardwareTone === 'brass' ? 0.24 : 0.18}
            envMapIntensity={1.45}
          />
        </mesh>
      )}
      <mesh
        geometry={geometry}
        material={geometry?.groups?.length > 1 ? fallbackMaterials : fallbackMaterials[0]}
        castShadow
        receiveShadow
        renderOrder={renderOrder}
      />
    </>
  );
}


function StandaloneGarmentMesh(props) {
  // In standalone mode (Zara 3D garment studio), the human avatar is hidden.
  // Avoid loading the 18 MB avatar GLB over the network; garments render directly from their template/cutout.
  return <GarmentMeshCore {...props} morphField={null} />;
}

function AvatarFittedGarmentMesh(props) {
  // Only download & build the 18 MB avatar morph field when the avatar is actually shown
  const { scene: avatarScene } = useGLTF(props.isMale ? MALE_GLB_URL : FEMALE_GLB_URL);
  const morphField = useMemo(() => buildAvatarMorphField(avatarScene, { isMale: Boolean(props.isMale) }), [avatarScene, props.isMale]);
  return <GarmentMeshCore {...props} morphField={morphField} />;
}

export default function GarmentMesh3D(props) {
  const isStandalone = Boolean(props.standaloneMode || !props.showAvatar);
  if (isStandalone) {
    return <StandaloneGarmentMesh {...props} />;
  }
  return <AvatarFittedGarmentMesh {...props} />;
}
