/**
 * Pure 2D/3D Garment Stage Normalizer.
 *
 * Single source of truth for resolving anatomical garment slots (with hard safety guards),
 * mid-layer vs outer-shell precedence, `group_id` multi-slot expansion & multi-view aggregation,
 * and transparent studio image URLs across `AvatarViewer2D` and `OutfitPiecePreview`.
 *
 * Zero React or store dependencies.
 */
import {
  isMultiPieceGroup,
  deriveGroupSetName,
  collectGroupItemsForGarment,
  classifyGroupPieceForSet,
} from '@dressapp/api-client';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { isOuterwearMidLayer, isSleevelessVestText } from './garmentClassifier';

const PREVIEW_PRIMARY_SLOTS = new Set([
  'headwear',
  'outerwear',
  'top',
  'dress',
  'bottom',
  'shoes',
  'bag',
  'belt',
]);

/**
 * Returns true if the garment doc describes an outer mid-layer (hoodie, sweater, cardigan, vest, etc.).
 */
export function isOuterMidLayerDoc(doc) {
  return isOuterwearMidLayer(
    `${doc?.title || ''} ${doc?.name || ''} ${doc?.sub_category || ''} ${doc?.item_type || ''}`
  );
}

/**
 * Resolves the best transparent studio image URL for an outfit piece (and optional closet record).
 */
export function resolvePieceImageUrl(piece, fallbackDoc = null) {
  if (!piece && !fallbackDoc) return null;
  const best = bestImageUrl(fallbackDoc) || bestImageUrl(piece);
  if (best) return resolveMediaUrl(best);
  const raw =
    piece?.imageUrl ||
    piece?.url ||
    piece?.image ||
    piece?.cutout_url ||
    piece?.reconstruct_image_url ||
    piece?.reconstructed_image_url ||
    piece?.clean_image_url ||
    piece?.image_data_url ||
    piece?.segmented_image_url ||
    piece?.image_url ||
    piece?.thumbnail_data_url ||
    piece?.original_image_url ||
    piece?.photo_url ||
    fallbackDoc?.clean_image_url ||
    fallbackDoc?.reconstructed_image_url ||
    fallbackDoc?.image_url ||
    fallbackDoc?.original_image_url ||
    null;
  return raw ? resolveMediaUrl(raw) : null;
}

/**
 * Resolves a garment's canonical anatomical slot with all 6 hard safety guards.
 * Returns `null` if the garment violates an anatomical slot constraint.
 */
export function resolveStageGarmentSlot(roleName, itemObj, dbItem = null) {
  let s = String(roleName || '').toLowerCase().trim();
  if (s === 'upper' || s === 'shirt') s = 'top';
  if (s === 'pants' || s === 'trousers' || s === 'skirt' || s === 'lower') s = 'bottom';
  if (s === 'shoe' || s === 'footwear') s = 'shoes';
  if (s === 'full_body' || s === 'one_piece' || s === 'dresses') s = 'dress';
  if (s === 'jacket' || s === 'coat' || s === 'mid_layer' || s === 'outer_layer' || s === 'outer_shell' || s === 'outerwear_shell') s = 'outerwear';

  const category = dbItem?.category || itemObj?.category;
  const subCat = String(itemObj?.sub_category || dbItem?.sub_category || '').toLowerCase();
  const itemType = String(itemObj?.item_type || dbItem?.item_type || '').toLowerCase();
  const name = String(itemObj?.name || itemObj?.title || dbItem?.name || dbItem?.title || '').toLowerCase();
  const allText = `${name} ${subCat} ${itemType} ${category || ''}`.toLowerCase();

  const isOnePieceSwim = allText.includes('one_piece') || allText.includes('שלם') || allText.includes('monokini') || allText.includes('bodysuit') || allText.includes('слитн');
  const isSwimBottom = allText.includes('trunk') || allText.includes('מכנסי ים') || allText.includes('מכנסי_ים') || allText.includes('плавк') || (allText.includes('bikini') && !allText.includes('top') && !allText.includes('חזיי'));
  const isSwimTop = (allText.includes('bikini') && (allText.includes('top') || allText.includes('חזיי'))) || allText.includes('rash_guard') || allText.includes('חולצת_גלישה');

  if (category) {
    const cat = String(category).toLowerCase().trim().replace(/\s+/g, '_');
    // Only map category to slot if role is unspecified or generic
    if (!roleName || roleName === 'item' || roleName === 'garment' || roleName === 'clothing') {
      if (cat === 'top' || cat === 'tops') s = 'top';
      else if (cat === 'bottom' || cat === 'bottoms') s = 'bottom';
      else if (cat === 'footwear' || cat === 'shoes') s = 'shoes';
      else if (cat === 'accessories' || cat === 'accessory') s = 'accessory';
      else if (cat === 'headwear' || cat === 'hat') s = 'headwear';
      else if (cat === 'outerwear' || cat === 'jacket') s = 'outerwear';
      else if (cat === 'dress' || cat === 'dresses' || cat === 'full_body') s = 'dress';
      else if (cat === 'swimwear' || cat === 'swim') {
        if (isOnePieceSwim) s = 'dress';
        else if (isSwimTop) s = 'top';
        else s = 'bottom';
      } else s = cat;
    }
  }
  if (s === 'full_body') s = 'dress';
  if (s === 'swimwear' || s === 'swim') {
    if (isOnePieceSwim) s = 'dress';
    else if (isSwimTop) s = 'top';
    else s = 'bottom';
  }
  if (s === 'hat' || s === 'cap') s = 'headwear';
  if (s === 'accessories') s = 'accessory';
  if (s === 'footwear') s = 'shoes';
  if (s === 'belt' || s === 'belts') s = 'belt';
  if (s === 'glasses' || s === 'sunglasses' || s === 'eyewear') s = 'glasses';
  if (s === 'earrings' || s === 'earring') s = 'earrings';
  if (s === 'scarf' || s === 'scarves' || s === 'neckwear' || s === 'tie' || s === 'necklace' || s === 'necklaces') s = 'scarf';
  if (s === 'watch' || s === 'watches') s = 'watch';
  if (s === 'gloves' || s === 'glove' || s === 'mittens') s = 'gloves';
  if (s === 'bag' || s === 'bags') s = 'bag';

  const isHat =
    /\b(hats?|caps?|beanies?|berets?|fedoras?|visors?|sun\s*visors?|flat\s+caps?|bonnets?|bucket\s+hats?|helmets?|turbans?|kippahs?|yarmulkes?|yamulkas?|keffiyehs?|kaffias?|shemaghs?|ghutras?|agals?|hijabs?|niqabs?|tarbooshes?|fezes?|fez|shtreimels?|sombreros?|panamas?|fascinators?|pillbox(?:es)?|cloches?|boaters?|floppy\s*hats?|sun\s*hats?|sunhats?|straw\s*hats?|beach\s*hats?|wide[-\s]?brim\s*hats?|headbands?|hairbands?|hair\s*bands?|sweatbands?|bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|head\s*wraps?|headwraps?|head\s*scar(?:f|ves)|headscar(?:f|ves)|hair\s*scar(?:f|ves)|mitpachat)\b/i.test(allText) ||
    /(?:כובע|קובע|ברט|מצחייה|קסקט|טורבן|כיפה|כיפות|יארמולקה|כפייה|כאפייה|שמאג|עגאל|עקאל|חיג['’]אב|חג['’]אב|תרבוש|שטריימל|סומבררו|כומתה|פדורה|פסינייטור|פילבוקס|קלוש|בואטר|כובע\s*שמש|כובע\s*קש|מטפחת|סודרא|קשת|סרט\s*ראש|סרט\s*זיעה|בנדנה|בנדנות|כיסוי\s*ראש|قبعة|طاقية|كوفية|شماغ|عقال|عمامة|طربوش|حجاب|نقاب|باندانا|با?ندانا|бандана|头巾|发带|バンダナ|ヘアバンド|반다나|헤어밴드)/i.test(allText);
  const isExplicitNeckBandana = /\b(neckerchiefs?|neck\s*bandanas?|neck\s*scar(?:f|ves))\b/i.test(allText);

  // Check garter belt / thigh garter BEFORE generic belt so it routes to its own anatomical slot
  const isGarter =
    /\b(garters?|garter\s*belts?|suspender\s*belts?|thigh\s*garters?|bridal\s*garters?)\b/i.test(allText) ||
    /(?:ביריות|חגורת\s*ביריות|בירית|пояс\s*для\s*чулок|подвязк|porte-jarretelles|strumpfband|liguero|giarrettiera|ガーター|가터|吊袜带)/i.test(allText);

  const isLegwear =
    /\b(stockings?|thigh[-\s]?highs?|tights?|pantyhose|fishnets?|leg\s*warmers?|stay[-\s]?ups?|hold[-\s]?ups?|socks?)\b/i.test(allText) ||
    /(?:גרביונ|גרבי\s*ירך|גרביים|גרב|חותלות|чулк|колготк|гетр|носки|ストッキング|タイツ|レッグウォーマー|스타킹|타이츠|레그워머)/i.test(allText);

  const isBelt =
    !isGarter &&
    (/\b(belts?|waistbands?|sashes?|cummerbunds?)\b/i.test(allText) ||
      /(?:חגורה|חגור|חגורות|אבזם|אבזמי|חזאם|حزام|أحزمة|ceintures?|gürtel|cinture?|cinturón|cintos?|ремень|ремни|пояс|腰带|皮带|ベルト)/i.test(allText));

  const isGlasses =
    /\b(glasses|sunglasses|spectacles|eyewear|shades|goggles)\b/i.test(allText) ||
    /(?:משקפיים|משקפי|משקפי שמש|משקפי_שמש|משקפי ראייה|نظارات|نظارة|نظارات شمسية)/i.test(allText);

  const isEarrings =
    /\b(earrings?|ear\s*studs?|ear\s*cuffs?|hoops?)\b/i.test(allText) ||
    /(?:עגילים|עגיל|עגילי|أقراط|حلق|boucles?\s+d['’]oreilles?|ohrringe?|orecchini|pendientes|brincos?|серьги|серьга|耳环|耳圈|ピアス|झुमके)/i.test(allText);

  const isScarf =
    /\b(scarves|scarf|foulards?|wraps?|shawls?|pashminas?|stoles?|neckties?|bow\s*ties?|ascots?|cravats?|necklaces?|chokers?|pendants?)\b/i.test(allText) ||
    /(?:צעיף|צעיפים|עניבה|עניבות|פפיון|של|עליונית צעיף|שרשרת|שרשראות|קולר|תליון|ושاح|ربطة\s*عنق|كرافات|قلادة|عقد|طوق|écharpes?|cravates?|schal|krawatte|sciarpa|bufanda|corbata|cachecol|шарф|галстук|колье|ожерелье|围巾|领带|项链|スカーフ|ネクタイ)/i.test(allText) ||
    /\bties?\b(?!\s*dye)/i.test(allText);

  const isWatch =
    /\b(watch(?:es)?|timepieces?|smartwatch(?:es)?|wristwatches?|bracelets?|bangles?|wristbands?|cuffs?)\b/i.test(allText) ||
    /(?:שעון|שעונים|שעון\s*יד|צמיד|צמידים|סמארטוואטש|ساعة|ساعات|ساعة\s*يد|سوار|أساور|montres?|bracelets?|uhr(?:en)?|armband|orologi?o?|reloj(?:es)?|relógio|часы|браслет|手表|腕表|手镯|手链|腕時計|ブレスレット)/i.test(allText);

  const isGloves =
    /\b(gloves?|mittens?|gauntlets?)\b/i.test(allText) ||
    /(?:כפפות|כפפה|כפפות עור|قفازات|قفاز|gants?|handschuhe?|guanti|guantes?|luvas?|перчатки|варежки|手套|手袋)/i.test(allText);

  const isBag =
    /\b(bags?|backpacks?|totes?|clutches?|purses?|satchels?|briefcases?|duffels?|cross-?body|shoulder\s*bags?)\b/i.test(allText) ||
    /(?:תיק|תיקים|ארנק|ארנקים|תרמיל|תרמילים|ילקוט|حقيبة|حقائب|شنطة|شنط|sacs?|taschen?|borse?|bolsos?|bolsas?|сумка|сумки|рюкзак|包|背包|手提包|バッグ|リュック)/i.test(allText);

  if (isHat && !isExplicitNeckBandana && (s === 'accessory' || s === 'accessories' || s === 'scarf' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'headwear';
  if (isGarter && (s === 'accessory' || s === 'accessories' || s === 'belt' || s === 'underwear' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'garter';
  if (isLegwear && !isGarter && (s === 'accessory' || s === 'accessories' || s === 'underwear' || s === 'socks' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'socks';
  if (isBelt && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'belt';
  if (isGlasses && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'glasses';
  if (isEarrings && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'earrings';
  if (isScarf && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'scarf';
  if (isWatch && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'watch';
  if (isGloves && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'gloves';
  if (isBag && (s === 'accessory' || s === 'accessories' || !s || s === 'item' || s === 'garment' || s === 'other')) s = 'bag';

  // Category / Intrinsic role detectors
  const isShoesByName =
    /\b(shoes?|sneakers?|boots?|sandals?|heels?|kitten\s*heels?|platform\s*heels?|wedges?|slingbacks?|ballet\s*flats?|mary\s*janes?|espadrilles?|loafers?|slippers?|slides?|mules?|oxford\s+shoes?|oxfords|oxford(?!\s+(shirts?|cloth|cotton|button))|clogs?)\b/i.test(allText) ||
    /(?:נעליים|נעלי|סניקרס|מגפיים|מגפי|מגפונים|סנדלים|עקבים|כפכפים|מוקסינים|נעלי\s*בובה|נעלי\s*בלט|מרי\s*ג['’]?יין|מיולס|אספדריל|حذاء|أحذية|صندل|بوت)/i.test(allText);
  const isBottomByName =
    (/\b(pants?|cargo(?!\s+pocket)|trousers?|jeans?|shorts\b|short\s+pants\b|biker\s*shorts?|bike\s*shorts?|shorts?(?![\s-_]*(?:sleeves?|sleeved|arm|curt[ao]s?))|skirts?|skorts?|sweatpants|joggers?|slacks?|chinos?|leggings?|bermuda|culottes?|palazzo|sarongs?|pareos?|trunks?|briefs?)\b/i.test(allText) ||
      /(?:מכנסיים|מכנס|מכנסי|ג'ינס|שורטס|חצאית|חצאיות|חצאית\s*מכנס|פלאצו|קולוט|סרונג|טייץ|טייטס|טרנינג|בוקסר|תחתונים|בגד ים|מכנסי ים|ביקיני|בןטלון|بنطال|سروال|شورت|تنورة|جينز)/i.test(allText) ||
      isSwimBottom) &&
    !/\b(?:short[-_\s]*sleeves?|shortsleeve|חולצה|חולצת|shirt|tee|t-shirt|kurta\s+set|jalabiya|business\s+suit)\b/i.test(allText);
  const isTopByName =
    /\b(shirts?|t-shirts?|tees?|blouses?|sweaters?|hoodies?|sweatshirts?|crop\s*tops?|bralettes?|corsets?|bustiers?|tube\s*tops?|bandeaus?|peplum\s*tops?|halter\s*tops?|wrap\s*tops?|off[-\s]?shoulder\s*tops?|tank(?:\s+tops?)?|polos?|pullovers?|turtlenecks?|camisoles?|rash_guards?|kurtas?(?!\s+set)|kurtis?|tunics?|guayaberas?|tops?)\b/i.test(allText) ||
    /(?:חולצה|חולצת|חולצות|גופייה|גופיה|גופיות|ברלט|מחוך|בוסטייה|קמיסול|בנדו|סוודר|סוודרים|קפוצ'ון|סווטשירט|פולו|מכופתרת|סריג|סריגים|טוניקה|קורטה|חולצת גלישה|قميص|بلوزة|كنزة|هودي|تونيك)/i.test(allText) ||
    isSwimTop;
  const isOuterwearByName =
    /\b(jackets?|coats?|blazers?|parkas?|trench(?:coats?)?|overcoats?|windbreakers?|puffers?|anoraks?|vests?|waistcoats?|boleros?|shrugs?|kimono\s*cardigans?|achkans?|sherwanis?|bandhgalas?)\b/i.test(allText) ||
    /(?:ז'קט|ג'קט|מעיל|מעילים|בלייזר|וסט|מקטורן|עליונית|סטרה|עליוניות|בולרו|עליונית\s*קצרה|جاكيت|معطف|بليزر)/i.test(allText);
  const isDressByName =
    /\b(dresses|dress(?!\s+(pants|trousers|shirts?|shoes?|boots?|code|socks|belt|suit))|gowns?|jumpsuits?|playsuits?|pinafores?|bodysuits?|rompers?|dungarees?|overalls?|one_piece|swimsuit|abayas?|kaftans?|caftans?|galabiyas?|jalabiyas?|sarees?|saris?|thobes?|kanduras?|dishdashas?|kurta\s+sets?|business\s+suits?|three[-_\s]*piece\s+suits?)\b/i.test(allText) ||
    /(?:שמלה|שמלת|שמלות|אוברול|סרבל|בגד ים שלם|בגד_ים_שלם|גלבייה|עבאיה|כפתן|סארי|ת'וב|فستان|فساتين|جمبسوت|عباية|قفطان|جلابية|ثوب)/i.test(allText) ||
    isOnePieceSwim;
  const isAccessoryByName = isHat || isBelt || isGlasses || isBag || isWatch || isEarrings || isScarf || isGloves;

  // --- Hard Anatomical Safety Guards (All 5 Categories) ---
  // 1. Footwear Safety Guard
  if (isShoesByName && s !== 'shoes') return null;
  if (s === 'shoes' && !isShoesByName && (isTopByName || isBottomByName || isOuterwearByName || isDressByName || isAccessoryByName)) {
    return null;
  }

  // 2. Bottom Safety Guard
  if (isBottomByName && !isTopByName && s !== 'bottom') return null;
  if (s === 'bottom' && !isBottomByName && (isTopByName || isShoesByName || isOuterwearByName || isDressByName || isAccessoryByName)) {
    return null;
  }

  // 3. Top Safety Guard
  if (isTopByName && !isBottomByName && !isShoesByName) {
    if (s === 'bottom' || s === 'shoes' || s === 'headwear' || s === 'glasses' || s === 'belt' || s === 'bag' || s === 'accessory' || s === 'earrings' || s === 'scarf' || s === 'watch' || s === 'gloves') {
      return null;
    }
  }

  // 4. Outerwear Safety Guard
  if (isOuterwearByName && !isShoesByName && !isBottomByName) {
    if (s === 'bottom' || s === 'shoes' || s === 'headwear' || s === 'glasses' || s === 'belt' || s === 'bag' || s === 'accessory' || s === 'earrings' || s === 'scarf' || s === 'watch' || s === 'gloves') {
      return null;
    }
  }

  // 5. Full Body / Dress Safety Guard
  if (isDressByName) {
    if (s === 'bottom' || s === 'shoes' || s === 'headwear' || s === 'glasses' || s === 'belt' || s === 'bag' || s === 'accessory' || s === 'earrings' || s === 'scarf' || s === 'watch' || s === 'gloves') {
      return null;
    }
    if (s === 'top' && !isTopByName) {
      s = 'dress';
    }
  }

  // 6. Accessories Safety Guard
  if (isAccessoryByName && !isTopByName && !isBottomByName && !isOuterwearByName && !isDressByName && !isShoesByName) {
    if (s === 'top' || s === 'bottom' || s === 'shoes' || s === 'outerwear' || s === 'dress') {
      return null;
    }
  }

  // Heal misclassified base-layer tops stored as role='outerwear' (e.g. from older caption-based drafts)
  if (s === 'outerwear' && isTopByName && !isOuterwearByName && !isOuterMidLayerDoc({ ...(dbItem || {}), ...(itemObj || {}) })) {
    s = 'top';
  }

  return s;
}

/**
 * Normalizes outfit items into 2D (`garments`, 1 per slot) and 3D (`garmentsFor3D`, multi-layer) maps,
 * expanding multi-category `group_id` sets and aggregating same-slot multi-view URLs.
 */
export function normalizeAvatarViewerGarments(outfitItems, allClosetItems = []) {
  const res = {};
  const res3d = {};
  const closetList = Array.isArray(allClosetItems) ? allClosetItems.filter(Boolean) : [];

  const rawItems = Array.isArray(outfitItems)
    ? outfitItems.map((item, idx) => [`item_${idx}`, item])
    : Object.entries(outfitItems || {});

  rawItems.forEach(([roleKey, item], rawIdx) => {
    if (!item) return;
    const itemId = item.closet_item_id || item.id || item._id;
    const closetItem = closetList.find((it) => it && (it.id === itemId || it._id === itemId));
    const effectiveRole = item.role || (roleKey && roleKey.includes('_') ? roleKey.split('_')[0] : roleKey);

    const slot = resolveStageGarmentSlot(effectiveRole, item, closetItem);
    if (!slot) return;
    const isExplicitMidLayer =
      (effectiveRole === 'mid_layer' || String(roleKey || '').toLowerCase() === 'mid_layer') &&
      slot === 'outerwear';
    const slot2d = isExplicitMidLayer ? 'mid_layer' : slot;

    const groupId = item.group_id || closetItem?.group_id || null;
    let groupSameSlotUrls = [];
    if (groupId || Array.isArray(item.group_members) || Array.isArray(closetItem?.group_members) || Array.isArray(item.group_items)) {
      const groupItems = collectGroupItemsForGarment(
        { ...(closetItem || {}), ...item },
        closetList
      );

      if (isMultiPieceGroup(groupItems)) {
        const setName = item.group_name || closetItem?.group_name || deriveGroupSetName(groupItems);
        const bySlot = {};
        const hostDoc = closetItem ? { ...closetItem, ...item } : item;
        groupItems.forEach((gItem) => {
          const rawSlot = resolveStageGarmentSlot(gItem.category, gItem, gItem);
          if (!rawSlot) return;
          const gTxt = `${gItem.title || ''} ${gItem.name || ''} ${gItem.sub_category || ''} ${gItem.item_type || ''}`;
          const isVest = isSleevelessVestText(gTxt);
          const hasNonVestOuter = groupItems.some((other) => {
            if (!other || (other.id || other._id) === (gItem.id || gItem._id)) return false;
            const oSlot = resolveStageGarmentSlot(other.category, other, other);
            const oTxt = `${other.title || ''} ${other.name || ''} ${other.sub_category || ''} ${other.item_type || ''}`;
            return oSlot === 'outerwear' && !isSleevelessVestText(oTxt);
          });
          // Route formal vest in a suit/layered set to 'mid_layer' so BOTH vest (z-25) and jacket (z-30) render in 2D
          const cls = (gItem.id || gItem._id) !== (hostDoc.id || hostDoc._id)
            ? classifyGroupPieceForSet(hostDoc, gItem)
            : null;
          const gSlot2d = (rawSlot === 'outerwear' && isVest && hasNonVestOuter) || cls?.role === 'mid_layer'
            ? 'mid_layer'
            : rawSlot;
          if (!bySlot[gSlot2d]) bySlot[gSlot2d] = [];
          bySlot[gSlot2d].push(gItem);
        });
        Object.entries(bySlot).forEach(([gSlot2d, slotGroupItems], gIdx) => {
          const gItem = slotGroupItems[0];
          const gSlot3d = gSlot2d === 'mid_layer' ? 'outerwear' : gSlot2d;
          const gUrl = resolvePieceImageUrl(gItem);
          const extraUrls = slotGroupItems
            .slice(1)
            .map((m) => resolvePieceImageUrl(m))
            .filter((u) => u && u !== gUrl);
          const builtGroupEntry = {
            url: gUrl,
            placeholder: resolveMediaUrl(gItem.placeholder_data_url || null),
            id: gItem.id || gItem._id,
            group_id: groupId,
            group_name: setName,
            is_group_set: true,
            view_urls: extraUrls,
            role: gSlot2d === 'mid_layer' ? 'mid_layer' : gSlot3d,
            category: gItem.category || '',
            sub_category: gItem.sub_category || '',
            subcategory: gItem.subcategory || '',
            item_type: gItem.item_type || '',
            item_name: gItem.item_name || '',
            title: gItem.title || gItem.name || '',
            name: gItem.name || gItem.title || '',
            caption: gItem.caption || '',
            description: gItem.description || '',
            garment_anatomy: gItem.garment_anatomy || null,
            color: gItem.color || '',
            hex_color: gItem.hex_color || '',
            colors: gItem.colors || null,
            pattern: gItem.pattern || '',
            material: gItem.material || '',
            avatar_fit: gItem.avatar_fit || null,
          };
          if (!res[gSlot2d] || (gSlot2d === 'outerwear' && isOuterMidLayerDoc(res[gSlot2d]) && !isOuterMidLayerDoc(builtGroupEntry))) {
            res[gSlot2d] = builtGroupEntry;
          }
          const key3d = !res3d[gSlot3d] ? gSlot3d : `${gSlot3d}_${rawIdx}_${gIdx}`;
          res3d[key3d] = builtGroupEntry;
        });
        return;
      }
      if (groupItems.length > 1) {
        groupSameSlotUrls = groupItems
          .filter((m) => (m.id || m._id) !== (closetItem?.id || closetItem?._id || itemId))
          .map((m) => resolvePieceImageUrl(m))
          .filter(Boolean);
      }
    }

    const garmentUrl = resolvePieceImageUrl(item, closetItem);
    const combinedViewUrls = Array.from(
      new Set(
        [
          ...(Array.isArray(item.view_urls) ? item.view_urls.map(resolveMediaUrl) : []),
          ...(Array.isArray(closetItem?.view_urls) ? closetItem.view_urls.map(resolveMediaUrl) : []),
          ...groupSameSlotUrls,
        ].filter((u) => u && u !== garmentUrl)
      )
    );

    const builtEntry = {
      url: garmentUrl,
      placeholder: resolveMediaUrl(item.placeholder_data_url || item.placeholder || closetItem?.placeholder_data_url || null),
      id: item.closet_item_id || item.id || closetItem?.id || closetItem?._id || null,
      group_id: groupId,
      view_urls: combinedViewUrls,
      role: slot,
      category: item.category || closetItem?.category || '',
      sub_category: item.sub_category || closetItem?.sub_category || '',
      subcategory: item.subcategory || closetItem?.subcategory || '',
      item_type: item.item_type || closetItem?.item_type || '',
      item_name: item.item_name || closetItem?.item_name || '',
      title: item.title || closetItem?.title || '',
      name: item.name || item.title || closetItem?.name || closetItem?.title || '',
      caption: item.caption || closetItem?.caption || '',
      description: item.description || closetItem?.description || '',
      garment_anatomy: item.garment_anatomy || closetItem?.garment_anatomy || null,
      fit: item.fit || closetItem?.fit || '',
      cut: item.cut || closetItem?.cut || '',
      silhouette: item.silhouette || closetItem?.silhouette || '',
      sleeve_length: item.sleeve_length || closetItem?.sleeve_length || '',
      dress_code: item.dress_code || closetItem?.dress_code || '',
      color: item.color || closetItem?.color || '',
      hex_color: item.hex_color || closetItem?.hex_color || '',
      colors: item.colors || closetItem?.colors || null,
      pattern: item.pattern || closetItem?.pattern || '',
      material: item.material || closetItem?.material || '',
      avatar_fit: item.avatar_fit || closetItem?.avatar_fit || null,
    };
    if (slot2d === 'outerwear' && res.outerwear) {
      const existingIsMid = isOuterMidLayerDoc(res.outerwear);
      const nextIsMid = isOuterMidLayerDoc(builtEntry);
      if (existingIsMid && !nextIsMid) {
        if (!res.mid_layer) res.mid_layer = res.outerwear;
        res.outerwear = builtEntry;
      } else if (!existingIsMid && nextIsMid && !res.mid_layer) {
        res.mid_layer = builtEntry;
      }
    } else if (!res[slot2d]) {
      res[slot2d] = builtEntry;
    }
    const key3d = !res3d[slot] ? slot : `${slot}_${rawIdx}`;
    res3d[key3d] = builtEntry;
  });

  return { garments: res, garmentsFor3D: res3d };
}

/**
 * Categorizes outfit pieces into the compact card slot layout used by `OutfitPiecePreview`.
 */
export function normalizeOutfitPiecePreviewSlots({
  outfit = null,
  outfitItems = null,
  allClosetItems = [],
} = {}) {
  const rawList = [];
  const closetList = Array.isArray(allClosetItems) ? allClosetItems.filter(Boolean) : [];

  if (outfitItems && typeof outfitItems === 'object') {
    Object.entries(outfitItems).forEach(([key, val]) => {
      if (val) rawList.push({ piece: val, roleHint: key.split('_')[0] });
    });
  } else if (outfit) {
    const garments =
      Array.isArray(outfit.garments) && outfit.garments.length > 0
        ? outfit.garments
        : Array.isArray(outfit.items)
          ? outfit.items
          : [];
    garments.forEach((g) => {
      if (g) rawList.push({ piece: g, roleHint: g.role || g.category });
    });
  }

  const categorized = {
    headwear: null,
    outerwear: null,
    top: null,
    dress: null,
    bottom: null,
    shoes: null,
    bag: null,
    belt: null,
    others: [],
  };

  rawList.forEach(({ piece, roleHint }) => {
    const itemId = piece?.closet_item_id || piece?.id || piece?._id;
    const dbItem = itemId ? closetList.find((it) => it && (it.id === itemId || it._id === itemId)) : null;
    const resolvedSlot = resolveStageGarmentSlot(piece?.role || roleHint, piece, dbItem);
    const slot = resolvedSlot && PREVIEW_PRIMARY_SLOTS.has(resolvedSlot) ? resolvedSlot : 'accessory';
    const url = resolvePieceImageUrl(piece, dbItem);
    if (!url) return;

    const itemData = {
      ...(dbItem || {}),
      ...piece,
      url,
      imageUrl: url,
    };

    if (PREVIEW_PRIMARY_SLOTS.has(slot)) {
      if (!categorized[slot]) categorized[slot] = itemData;
    } else {
      categorized.others.push(itemData);
    }
  });

  return categorized;
}
