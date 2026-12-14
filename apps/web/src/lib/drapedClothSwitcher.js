import { buildUnicodeTermRegex, hasUnicodeTerm } from './unicodeMatch';
import { canonicalCategoryKey, labelForSubCategory } from './taxonomy';

export const DRAPED_CLOTH_TYPES = ['hijab', 'scarf', 'shawl'];

const RE_NON_DRAPED_EXCLUSION = buildUnicodeTermRegex([
  'shawl collar',
  'shawl-collar',
  'shawl lapel',
  'scarf print',
  'scarf-print',
  'necktie',
  'bow tie',
  'bowtie',
  'cravat',
  'baseball cap',
  'beanie',
  'fedora',
  'bucket hat',
  'cowboy',
  'sun hat',
  'visor',
  'beret',
  'kippah',
  'yarmulke',
  'bandana',
  'bandanna',
  'headband',
  'belt',
  'waist belt',
]);

const RE_HIJAB_TERMS = buildUnicodeTermRegex([
  'hijab',
  'hijabs',
  'khimar',
  'shayla',
  'sheila',
  'al-amira',
  'alamira',
  'headscarf',
  'headscarves',
  'head scarf',
  'head wrap',
  'headwrap',
  'tichel',
  'mitpachat',
  'מטפחת',
  'כיסוי ראש',
  'כיסויי ראש',
  'טיכל',
  "חיג'אב",
  'חיג׳אב',
  "חג'אב",
  'חג׳אב',
  'שיילה',
  'حجاب',
  'خمار',
  'شيلة',
  'طرحة',
  'foulard',
  'kopftuch',
  'хиджаб',
  'ヒジャブ',
  '히잡',
  'हिजाब',
]);

const RE_SHAWL_TERMS = buildUnicodeTermRegex([
  'shawl',
  'shawls',
  'pashmina',
  'stole',
  'wrap',
  'wraps',
  'שאל',
  'שלים',
  'شال',
  'шаль',
  'палантин',
  'châle',
  'chal',
  'scialle',
  'xale',
  'sjal',
  'ショール',
  'शॉल',
  '披肩',
  '숄',
]);

const RE_SCARF_TERMS = buildUnicodeTermRegex([
  'scarf',
  'scarves',
  'scarves & wraps',
  'neck scarf',
  'צעיף',
  'צעיפים',
  'وشاح',
  'шарф',
  'платок',
  'écharpe',
  'echarpe',
  'bufanda',
  'schal',
  'sciarpa',
  'cachecol',
  'sjaal',
  '围巾',
  'マフラー',
  'スカーフ',
  '스카프',
  '목도리',
  'स्कार्फ',
]);

const RE_ANY_DRAPED_CLOTH = buildUnicodeTermRegex([
  'hijab', 'hijabs', 'khimar', 'shayla', 'sheila', 'al-amira', 'alamira',
  'headscarf', 'headscarves', 'head scarf', 'head wrap', 'headwrap', 'tichel', 'mitpachat',
  'scarf', 'scarves', 'shawl', 'shawls', 'wrap', 'wraps', 'pashmina', 'stole',
  'מטפחת', 'כיסוי ראש', 'כיסויי ראש', 'טיכל', "חיג'אב", 'חיג׳אב', "חג'אב", 'חג׳אב', 'שיילה',
  'צעיף', 'צעיפים', 'שאל', 'שלים',
  'حجاب', 'خمار', 'شيلة', 'طرحة', 'وشاح', 'شال',
  'хиджаб', 'шарф', 'платок', 'шаль', 'палантин',
  'foulard', 'kopftuch', 'écharpe', 'echarpe', 'bufanda', 'schal', 'sciarpa', 'cachecol', 'châle', 'chal',
  'scialle', 'xale', 'sjaal', 'sjal',
  '围巾', '披肩', 'マフラー', 'スカーフ', 'ショール', 'ヒジャブ', '스카프', '목도리', '숄', '히잡', 'स्कार्फ', 'हिजाब', 'शॉल',
]);

const CORE_APPAREL_CATEGORIES = new Set([
  'top',
  'bottom',
  'outerwear',
  'full_body',
  'dress',
  'footwear',
  'shoes',
  'underwear',
]);

const NOUN_REPLACE_PATTERNS = [
  /head\s*scarves|headscarves|head\s*scarf|headscarf|head\s*wraps?|headwrap|al-?amira|hijabs?|khimar|shaylas?|sheilas?|tichels?|mitpachats?|pashminas?|stoles?|scarves|scarf|shawls?|wraps?/giu,
  /כיסויי?\s*ראש|חיג['’׳]?אב|חג['’׳]?אב|מטפחות|מטפחת|צעיפים|צעיף|שיילה|טיכל|שאל|שלים/gu,
  /حجاب|خمار|شيلة|طرحة|وشاح|شال/gu,
  /хиджаб|шарф|платок|шаль|палантин/giu,
  /foulard|kopftuch|écharpe|echarpe|bufanda|schal|sciarpa|cachecol|châle|chal|scialle|xale|sjaal|sjal/giu,
  /围巾|披肩|マフラー|スカーフ|ショール|ヒジャブ|스카프|목도리|숄|히잡|स्कार्फ|हिजाब|शॉल/gu,
];

function extractText(fields, keys) {
  if (!fields || typeof fields !== 'object') return '';
  return keys
    .map((k) => fields[k])
    .filter((v) => typeof v === 'string' && v.trim())
    .join(' ')
    .trim();
}

function isHeadwearSubcategoryText(text) {
  return /(?:^|[^\p{L}\p{M}\p{N}])(?:headwear|כיסויי?\s*ראש|غطاء\s*رأس|أغطية\s*الرأس|головн|kopfbedeckung|copricapo|hoofddeksel|हेडवियर)(?=$|[^\p{L}\p{M}\p{N}])|头饰|ヘッドウェア|모자/iu.test(
    String(text || ''),
  );
}

/**
 * Returns true when an item card represents a draped-cloth accessory eligible
 * for the 1-tap Hijab / Scarf / Shawl switcher.
 */
export function isDrapedClothCandidate(fields) {
  if (!fields || typeof fields !== 'object') return false;

  const subText = extractText(fields, ['sub_category', 'subcategory']);
  const typeText = extractText(fields, ['item_type', 'itemType']);
  const titleText = extractText(fields, ['name', 'title']);
  const primaryText = [subText, typeText, titleText].filter(Boolean).join(' ');
  const identityText = [subText, typeText].filter(Boolean).join(' ');

  if (!primaryText) return false;
  if (hasUnicodeTerm(primaryText, RE_NON_DRAPED_EXCLUSION)) return false;

  const canonicalCat = canonicalCategoryKey(fields.category);
  if (CORE_APPAREL_CATEGORIES.has(canonicalCat) && !hasUnicodeTerm(identityText, RE_ANY_DRAPED_CLOTH)) {
    return false;
  }

  return hasUnicodeTerm(primaryText, RE_ANY_DRAPED_CLOTH);
}

/**
 * Resolves the active draped-cloth type ('hijab' | 'scarf' | 'shawl') giving
 * priority to structured item_type and sub_category fields over the freeform title.
 */
export function detectDrapedClothType(fields) {
  if (!fields || typeof fields !== 'object') return 'scarf';

  const typeText = extractText(fields, ['item_type', 'itemType']);
  const subText = extractText(fields, ['sub_category', 'subcategory']);
  const titleText = extractText(fields, ['name', 'title']);

  for (const text of [typeText, subText, titleText]) {
    if (!text) continue;
    if (hasUnicodeTerm(text, RE_HIJAB_TERMS) || (text === subText && isHeadwearSubcategoryText(text))) {
      return 'hijab';
    }
    if (hasUnicodeTerm(text, RE_SHAWL_TERMS) && !hasUnicodeTerm(text, RE_SCARF_TERMS)) {
      return 'shawl';
    }
    if (hasUnicodeTerm(text, RE_SCARF_TERMS)) {
      return 'scarf';
    }
    if (hasUnicodeTerm(text, RE_SHAWL_TERMS)) {
      return 'shawl';
    }
  }

  return 'scarf';
}

function replaceDrapedNoun(text, replacementLabel) {
  if (typeof text !== 'string' || !text.trim() || !replacementLabel) return text;
  let updated = text;
  let replaced = false;
  for (const re of NOUN_REPLACE_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(updated)) {
      re.lastIndex = 0;
      updated = updated.replace(re, replacementLabel);
      replaced = true;
      break;
    }
  }
  return replaced ? updated.replace(/\s{2,}/g, ' ').trim() : text;
}

/**
 * Builds the field patch when switching a card across Hijab / Scarf / Shawl.
 */
export function buildDrapedClothPatch(fields, targetType, t) {
  const safeTarget = DRAPED_CLOTH_TYPES.includes(targetType) ? targetType : 'scarf';
  const translate = typeof t === 'function' ? t : (_key, opts) => opts?.defaultValue || '';

  const fallbackLabel =
    safeTarget === 'hijab' ? 'Hijab' : safeTarget === 'shawl' ? 'Shawl' : 'Scarf';
  const itemTypeLabel =
    translate(`addItem.drapedCloth.${safeTarget}`, { defaultValue: fallbackLabel }) || fallbackLabel;

  const subKey = safeTarget === 'hijab' ? 'headwear' : 'scarves_and_wraps';
  const subFallback = safeTarget === 'hijab' ? 'Headwear' : 'Scarves & Wraps';
  const translatedSub = labelForSubCategory(subKey, translate);
  const subCategoryLabel =
    translatedSub && translatedSub !== subKey ? translatedSub : subFallback;

  const patch = {
    category: 'Accessories',
    sub_category: subCategoryLabel,
    item_type: itemTypeLabel,
  };

  if (fields && typeof fields.name === 'string' && fields.name.trim()) {
    const nextName = replaceDrapedNoun(fields.name, itemTypeLabel);
    if (nextName !== fields.name) {
      patch.name = nextName;
    }
  }
  if (fields && typeof fields.title === 'string' && fields.title.trim()) {
    const nextTitle = replaceDrapedNoun(fields.title, itemTypeLabel);
    if (nextTitle !== fields.title) {
      patch.title = nextTitle;
    }
  }

  return patch;
}
