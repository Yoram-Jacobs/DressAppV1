/**
 * packages/api-client/src/suitcaseModel.js
 *
 * Pure, zero-dependency cross-platform Suitcase domain model shared by Web and Mobile (ADR-0014).
 * Unifies taxonomy grouping, modesty/safety separation, welcome messages, missing-item extraction,
 * 2D/3D outfit shaping, formatting helpers, canonical request payload builders, and item swaps.
 */

export {
  matchesSuitcaseItem,
  buildChecklistEntryFromClosetItem,
  buildOutfitPieceFromClosetItem,
  isItemStillUsedInOutfits,
  applySuitcaseChecklistSwap,
  applySuitcaseOutfitPieceSwap,
} from './suitcaseSwap.js';

export const CATEGORY_ORDER = [
  'top',
  'bottom',
  'dress',
  'outerwear',
  'shoes',
  'accessory',
  'other',
];

export const PURPOSE_OPTIONS = [
  'business',
  'pleasure',
  'safari',
  'camping',
  'tracking',
];

export const KNOWN_WELCOME_MESSAGES = new Set([
  'Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.',
  'שלום! אני עוזר המזוודה שלך. לאן נוסעים ומה התוכנית? תוכל להשתמש בשדות למעלה או פשוט לדבר איתי.',
  'שלום! אני עוזר המזוודה שלך. לאן אנחנו נוסעים, ומה התוכנית? באפשרותך להשתמש בשדות שלמעלה או פשוט לשוחח איתי.',
  'مرحباً! أنا مساعد حقيبة السفر الخاص بك. إلى أين نسافر وما هي الخطة؟ يمكنك استخدام المدخلات أعلاه أو التحدث معي مباشرة.',
  'مرحباً! أنا مساعد الحقيبة الخاص بك. إلى أين نسافر وما هي الخطة؟ يمكنك استخدام الحقول أعلاه أو الدردشة معي ببساطة.',
  '¡Hola! Soy su Asistente de Maleta. ¿A dónde viajamos y cuál es el plan? Puede usar las entradas de arriba o simplemente chatear conmigo.',
  '¡Hola! Soy tu asistente de equipaje. ¿A dónde viajamos y cuál es el plan? Puedes usar los campos de arriba o simplemente chatear conmigo.',
  'Bonjour ! Je suis votre assistant valise. Où voyageons-nous et quel est le programme ? Vous pouvez utiliser les champs ci-dessus ou simplement discuter avec moi.',
  'Bonjour ! Je suis votre assistant bagages. Où voyageons-nous et quel est le programme ? Vous pouvez utiliser les champs ci-dessus ou simplement discuter avec moi.',
  'Hallo! Ich bin Ihr Koffer-Assistent. Wohin reisen wir und was ist der Plan? Sie können die Eingabefelder oben nutzen oder einfach mit mir chatten.',
  'Hallo! Ich bin dein Koffer-Assistent. Wohin reisen wir und was ist geplant? Du kannst die Felder oben nutzen oder einfach mit mir chatten.',
  'Ciao! Sono il tuo Assistente Valigia. Dove stiamo viaggiando e qual è il piano? Puoi usare i campi sopra o semplicemente chattare con me.',
  'Ciao! Sono il tuo assistente valigia. Dove viaggiamo e qual è il programma? Puoi usare i campi sopra o semplicemente chattare con me.',
  'Olá! Sou o seu Assistente de Mala. Para onde vamos viajar e qual é o plano? Pode utilizar as entradas acima ou simplesmente falar comigo.',
  'Olá! Sou o seu assistente de bagagem. Para onde vamos viajar e qual é o plano? Pode usar os campos acima ou simplesmente conversar comigo.',
  'Привет! Я ваш помощник по сборам. Куда мы едем и какие планы? Вы можете использовать поля ввода выше или просто пообщаться со мной.',
  'Привет! Я ваш помощник по сбору чемодана. Куда мы едем и какой план? Вы можете использовать поля выше или просто пообщаться со мной.',
  '您好！我是您的行李箱助手。我们去哪里旅行，计划是什么？您可以使用上方的输入框或直接与我聊天。',
  '您好！我是您的行李箱助手。我们要去哪里旅行，计划是什么？您可以使用上面的输入框，或者直接和我聊天。',
  'こんにちは！私はあなたのスーツケースアシスタントです。旅行先はどこで、どのような予定ですか？上の入力欄を使用するか、直接私とチャットしてください。',
  'こんにちは！私はあなたのスーツケースアシスタントです。どこへ旅行しますか？予定は？上の入力欄を使うか、気軽にチャットしてください。',
  'नमस्ते! मैं आपका सूटकेस सहायक हूँ। हम कहाँ यात्रा कर रहे हैं, और क्या योजना है? आप ऊपर दिए गए इनपुट का उपयोग कर सकते हैं या बस मेरे साथ चैट कर सकते हैं।',
  'नमस्ते! मैं आपका सूटकेस असिस्टेंट हूँ। हम कहाँ यात्रा कर रहे हैं, और योजना क्या है? आप ऊपर दिए गए इनपुट का उपयोग कर सकते हैं या बस मुझसे चैट कर सकते हैं।',
  'Hallo! Ik ben jouw Kofferassistent. Waar gaan we heen en wat is het plan? U kunt de bovenstaande gegevens gebruiken of gewoon met mij chatten.',
  '안녕하세요! 저는 여행 가방 도우미입니다. 어디로 여행을 떠나시며 어떤 계획이 있으신가요? 위 입력란을 이용하거나 저와 편하게 대화해 보세요.',
]);

const MODESTY_KEYWORDS = [
  'modesty', 'modest', 'cover', 'shoulder', 'knee', 'cleavage', 'chest',
  'dress code', 'sacred', 'holy', 'mosque', 'temple', 'church', 'shrine',
  'religious', 'sleeve', 'scarf', 'hijab', 'abaya', 'swimwear', 'swimsuit',
  'shorts', 'revealing', 'attire', 'צניעות', 'צנוע', 'כיסוי', 'ברכיים',
  'כתפיים', 'מחשוף', 'חזה', 'שמלה', 'חצאית', 'מסגד', 'מסגדים', 'מקדש',
  'כנסייה', 'אתרי קודש', 'קוד לבוש', 'שרוולים', 'בגד ים', 'בגדי ים',
  'כיסוי ראש', 'רעלה', "חיג'אב", 'עבאיה', 'גלביה', 'לבוש מכבד',
];

const SAFETY_KEYWORDS = [
  'safety', 'security', 'warning', 'caution', 'pickpocket', 'pickpocketing',
  'theft', 'thief', 'thieves', 'steal', 'valuables', 'wallet', 'alley',
  'alleys', 'unlit', 'dark', 'nighttime', 'evening', 'scam', 'danger',
  'dangerous', 'crime', 'police', 'בטיחות', 'ביטחון', 'אזהרה', 'אזהרות',
  'כיוס', 'כייס', 'כייסים', 'גניבה', 'גנבים', 'חפצי ערך', 'ארנק', 'סמטאות',
  'סמטה', 'חשוך', 'חשוכות', 'מוארות', 'שעות הערב', 'לילה', 'תרמית',
  'הונאה', 'סכנה', 'אזור מסוכן', 'זהירות', 'שמירה', 'שוד', 'משטרה',
];

const PREFIX_CLEAN_RE =
  /^(?:הנחיות\s*צניעות(?:\s*וקוד\s*לבוש)?|אזהרות\s*בטיחות(?:\s*וביטחון)?|cultural\s*guidelines|modesty\s*(?:&|and)?\s*dress\s*code|safety\s*(?:&|and)?\s*security|modesty\s*notes|safety\s*notes|[\*\-\#\>\s\:\•])+\s*:\s*/i;

const PLACEHOLDER_RE = /^(?:none|n\/a|null)\.?$/i;

export function cleanPrefix(text) {
  let s = (text || '').trim();
  while (true) {
    const m = s.match(PREFIX_CLEAN_RE);
    if (m) {
      s = s.slice(m[0].length).trim();
    } else {
      break;
    }
  }
  return s.replace(/^[\*\-\#\>\s\:\•]+/, '').trim();
}

export function deduplicateSentences(text) {
  if (!text) return '';
  const lines = String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const cleaned = [];
  const seen = new Set();

  for (const line of lines) {
    const lineClean = cleanPrefix(line);
    if (!lineClean) continue;
    const parts = lineClean
      .split(/(?<=[.!?。])\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const candidates = parts.length > 0 ? parts : [lineClean];

    for (const part of candidates) {
      const s = cleanPrefix(part);
      if (!s) continue;
      const norm = s
        .replace(/[^\w\u0590-\u05FF\u0600-\u06FF\u4e00-\u9fff]/g, '')
        .toLowerCase()
        .trim();
      if (!norm || norm.length < 3) continue;
      if (!seen.has(norm)) {
        seen.add(norm);
        cleaned.push(s);
      }
    }
  }
  return cleaned.join(' ');
}

export function separateModestyAndSafety(cultural, danger, fallbackNotes) {
  const candidates = [];
  for (const src of [cultural, danger, fallbackNotes]) {
    if (src && typeof src === 'string') {
      const lines = src
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        const lineClean = cleanPrefix(line);
        if (!lineClean) continue;
        const parts = lineClean
          .split(/(?<=[.!?。])\s+/)
          .map((p) => p.trim())
          .filter(Boolean);
        candidates.push(...(parts.length > 0 ? parts : [lineClean]));
      }
    }
  }

  const modestySentences = [];
  const safetySentences = [];
  const seenModesty = new Set();
  const seenSafety = new Set();

  for (const c of candidates) {
    const s = cleanPrefix(c);
    if (!s || PLACEHOLDER_RE.test(s)) continue;
    const sLow = s.toLowerCase();
    const norm = s
      .replace(/[^\w\u0590-\u05FF\u0600-\u06FF\u4e00-\u9fff]/g, '')
      .toLowerCase()
      .trim();
    if (!norm || norm.length < 3) continue;

    const isModesty = MODESTY_KEYWORDS.some((k) => sLow.includes(k));
    const isSafety = SAFETY_KEYWORDS.some((k) => sLow.includes(k));

    if (isModesty && !isSafety) {
      if (!seenModesty.has(norm)) {
        seenModesty.add(norm);
        modestySentences.push(s);
      }
    } else if (isSafety && !isModesty) {
      if (!seenSafety.has(norm)) {
        seenSafety.add(norm);
        safetySentences.push(s);
      }
    } else if (isModesty && isSafety) {
      const modestyHits = MODESTY_KEYWORDS.reduce((acc, k) => acc + (sLow.includes(k) ? 1 : 0), 0);
      const safetyHits = SAFETY_KEYWORDS.reduce((acc, k) => acc + (sLow.includes(k) ? 1 : 0), 0);
      if (modestyHits >= safetyHits) {
        if (!seenModesty.has(norm)) {
          seenModesty.add(norm);
          modestySentences.push(s);
        }
      } else if (!seenSafety.has(norm)) {
        seenSafety.add(norm);
        safetySentences.push(s);
      }
    } else if (cultural && cultural.includes(s) && !seenModesty.has(norm)) {
      seenModesty.add(norm);
      modestySentences.push(s);
    } else if (danger && danger.includes(s) && !seenSafety.has(norm)) {
      seenSafety.add(norm);
      safetySentences.push(s);
    }
  }

  return {
    cultural: deduplicateSentences(modestySentences.join(' ')),
    danger: deduplicateSentences(safetySentences.join(' ')),
  };
}

export function normalizeDateString(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.includes('T') ? raw.split('T')[0] : raw.trim().slice(0, 10);
}

export function isValidIsoDate(val) {
  if (!val || typeof val !== 'string') return false;
  const clean = normalizeDateString(val);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(startIso, days) {
  const base = isValidIsoDate(startIso) ? normalizeDateString(startIso) : todayIsoDate();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.max(0, days)));
  return dt.toISOString().split('T')[0];
}

export function computeTripDays(departure, returnDate) {
  if (!isValidIsoDate(departure) || !isValidIsoDate(returnDate)) return null;
  const [dy, dm, dd] = normalizeDateString(departure).split('-').map(Number);
  const [ry, rm, rd] = normalizeDateString(returnDate).split('-').map(Number);
  const diff = Math.round(
    (Date.UTC(ry, rm - 1, rd) - Date.UTC(dy, dm - 1, dd)) / (1000 * 60 * 60 * 24)
  );
  return diff >= 0 ? Math.max(1, diff) : null;
}

export function getGroupedCategory(category) {
  const c = (category || '').toLowerCase().trim();
  if (
    c === 'base_layer' ||
    c === 'base layer' ||
    c.includes('base layer') ||
    c === 'mid_layer' ||
    c === 'mid layer' ||
    c.includes('mid layer') ||
    c === 'top' ||
    c === 'tops' ||
    c.includes('shirt') ||
    c.includes('blouse') ||
    c.includes('sweater')
  ) {
    return 'top';
  }
  if (
    c === 'bottom' ||
    c === 'bottoms' ||
    c.includes('pant') ||
    c.includes('jeans') ||
    c.includes('skirt') ||
    c.includes('shorts')
  ) {
    return 'bottom';
  }
  if (
    c === 'full_body' ||
    c === 'full body' ||
    c.includes('full body') ||
    c === 'dress' ||
    c === 'dresses' ||
    c === 'jumpsuit' ||
    c === 'suit'
  ) {
    return 'dress';
  }
  if (
    c === 'outer_layer' ||
    c === 'outer layer' ||
    c === 'outer layer / shell' ||
    c.includes('outer layer') ||
    c === 'outerwear' ||
    c === 'jacket' ||
    c === 'coat' ||
    c === 'blazer'
  ) {
    return 'outerwear';
  }
  if (
    c === 'footwear' ||
    c === 'shoes' ||
    c === 'shoe' ||
    c.includes('sneaker') ||
    c.includes('boot') ||
    c.includes('sandal')
  ) {
    return 'shoes';
  }
  if (
    c === 'accessory' ||
    c === 'accessories' ||
    c === 'headwear' ||
    c.includes('hat') ||
    c.includes('bag') ||
    c.includes('belt') ||
    c.includes('watch')
  ) {
    return 'accessory';
  }
  return 'other';
}

export function groupPackingListByCategory(packingList = []) {
  const groups = {};
  for (const cat of CATEGORY_ORDER) {
    groups[cat] = [];
  }
  for (const item of Array.isArray(packingList) ? packingList : []) {
    if (!item) continue;
    const cat = getGroupedCategory(item.category || item.role);
    groups[cat].push(item);
  }
  return groups;
}

export function findClosetMatch(item, closetItems = []) {
  if (!item || !Array.isArray(closetItems) || closetItems.length === 0) return null;
  const id = item.closet_item_id || item.id;
  if (id) {
    const byId = closetItems.find(
      (c) => c && (String(c.id) === String(id) || String(c._id) === String(id))
    );
    if (byId) return byId;
  }

  const rawTitle = (item.title || item.name || item.description || '').toLowerCase().trim();
  if (!rawTitle) return null;

  const cleanTitle = rawTitle
    .replace(
      /^(missing item:|missing garment:|missing:|פריט חסר:|عنصر مفقود:|חסר:|ללא\s*|נדרש:\s*)\s*/i,
      ''
    )
    .trim();
  if (!cleanTitle || cleanTitle === 'missing item' || cleanTitle === 'missing garment') return null;

  let match = closetItems.find(
    (c) =>
      c &&
      ((c.title || '').toLowerCase().trim() === cleanTitle ||
        (c.name || '').toLowerCase().trim() === cleanTitle)
  );
  if (match) return match;

  if (cleanTitle.length >= 4) {
    match = closetItems.find((c) => {
      if (!c) return false;
      const tLower = (c.title || c.name || '').toLowerCase().trim();
      return tLower && (tLower.includes(cleanTitle) || cleanTitle.includes(tLower));
    });
  }
  return match || null;
}

export function extractMissingItems(data) {
  if (!data) return [];
  const items = [];
  const seen = new Set();

  const isValidMissing = (desc) => {
    if (!desc || typeof desc !== 'string') return false;
    const clean = desc.trim();
    return Boolean(
      clean && clean !== 'Missing item' && clean !== 'Missing garment' && clean !== 'Missing'
    );
  };

  if (Array.isArray(data.missing_items)) {
    for (const m of data.missing_items) {
      if (m && isValidMissing(m.description)) {
        const key = m.description.toLowerCase().trim();
        if (!seen.has(key)) {
          seen.add(key);
          items.push(m);
        }
      }
    }
  }

  if (items.length === 0 && Array.isArray(data.outfits)) {
    for (const outfit of data.outfits) {
      for (const piece of outfit?.items || []) {
        if (piece?.status === 'missing') {
          const desc = (piece.description || piece.name || piece.title || '')
            .replace(/^Missing(?:\s+item|\s+garment)?:\s*/i, '')
            .trim();
          if (desc) {
            const key = desc.toLowerCase();
            if (!seen.has(key)) {
              seen.add(key);
              items.push({
                role: piece.role || 'Garment',
                description: desc,
                reason_needed: outfit.outfit_name
                  ? `Required for ${outfit.outfit_name}`
                  : 'Required for trip outfit',
              });
            }
          }
        }
      }
    }
  }

  if (items.length === 0 && Array.isArray(data.packing_list)) {
    for (const p of data.packing_list) {
      if (p?.is_missing) {
        const desc = (p.title || p.name || p.description || '')
          .replace(/^Missing(?:\s+item|\s+garment)?:\s*/i, '')
          .trim();
        if (desc) {
          const key = desc.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            items.push({
              role: p.category || 'Garment',
              description: desc,
              reason_needed: p.recommendation_source || '',
            });
          }
        }
      }
    }
  }

  return items;
}

export function buildSuitcaseOutfitItemsMap(
  outfit,
  closetItems = [],
  { findMatch = findClosetMatch, excludeRoles = [] } = {}
) {
  if (!outfit || !Array.isArray(outfit.items)) return {};
  const excluded = new Set(excludeRoles || []);
  const res = {};
  outfit.items.filter(Boolean).forEach((item, idx) => {
    const role = item.role || item.category || 'item';
    if (excluded.has(role)) return;
    const match = typeof findMatch === 'function' ? findMatch(item, closetItems) : null;
    if (!match) return;
    const key = `${role}_${idx}`;
    const resolvedId = match.id || item.closet_item_id || item.id;
    res[key] = {
      ...match,
      id: resolvedId,
      closet_item_id: resolvedId,
      role: item.role || match.role || match.category,
      category: match.category || item.category,
      name: match.name || match.title || item.name || item.title || item.description,
      title: match.title || match.name || item.title || item.name || item.description,
    };
  });
  return res;
}

export function buildSuitcase3DOutfit(
  outfit,
  closetItems = [],
  { findMatch = findClosetMatch, bestImage, fallbackTitle = 'Suitcase Outfit' } = {}
) {
  const outfitItems = buildSuitcaseOutfitItemsMap(outfit, closetItems, { findMatch });
  const pickImg =
    typeof bestImage === 'function'
      ? bestImage
      : (it) =>
          it?.reconstructed_image_url ||
          it?.clean_image_url ||
          it?.image_url ||
          it?.thumbnail_data_url ||
          '';

  const garments = Object.values(outfitItems)
    .map((item) => {
      const imageUrl = pickImg(item) || '';
      if (!imageUrl) return null;
      return {
        id: item.id,
        closet_item_id: item.closet_item_id || item.id,
        role: item.role || item.category || 'item',
        category: item.category || item.role,
        title: item.title || item.name || 'Garment',
        image_url: imageUrl,
        clean_image_url: item.clean_image_url || imageUrl,
        reconstructed_image_url: item.reconstructed_image_url || null,
      };
    })
    .filter(Boolean);

  return {
    outfit: {
      id: outfit?.id || `suitcase-${outfit?.date || 'look'}-${outfit?.outfit_name || 'outfit'}`,
      name: outfit?.outfit_name || outfit?.name || fallbackTitle,
      description: outfit?.reasoning || outfit?.description || '',
      garments,
    },
    outfitItems,
    hasVisualItems: garments.length > 0,
  };
}

export function formatRecommendationSource(source, t) {
  if (!source || typeof source !== 'string') return '';
  const trimmed = source.trim();
  const tr = typeof t === 'function' ? t : (_k, opts) => opts?.defaultValue || '';
  if (trimmed === 'Marketplace Suggestion') {
    return tr('suitcase.marketplaceSuggestion', { defaultValue: 'Marketplace Suggestion' });
  }
  if (trimmed.startsWith('Marketplace Suggestion:')) {
    const rest = trimmed.replace('Marketplace Suggestion:', '').trim();
    return `${tr('suitcase.marketplaceSuggestion', { defaultValue: 'Marketplace Suggestion' })}: ${rest}`;
  }
  if (trimmed.startsWith('Local Store:')) {
    const rest = trimmed.replace('Local Store:', '').trim();
    return `${tr('suitcase.localStore', { defaultValue: 'Local Store' })}: ${rest}`;
  }
  if (trimmed === 'Local Shopping Advice') {
    return tr('suitcase.localShoppingAdvice', { defaultValue: 'Local Shopping Advice' });
  }
  return trimmed;
}

export function formatTimeToWear(time, t) {
  if (!time || typeof time !== 'string') return '';
  const norm = time.toLowerCase().trim().replace(/\s+/g, '_');
  const translated = typeof t === 'function' ? t(`suitcase.time_${norm}`, { defaultValue: '' }) : '';
  return translated || time;
}

export function normalizePackingChecklistItem(rawItem) {
  const isMissing = Boolean(rawItem?.is_missing || rawItem?.status === 'missing');
  return {
    ...rawItem,
    id: String(rawItem?.id || rawItem?.closet_item_id || rawItem?.title || Math.random()),
    title: rawItem?.title || rawItem?.name || '',
    category: rawItem?.category || rawItem?.role || 'other',
    checked: Boolean(rawItem?.checked ?? rawItem?.is_packed ?? rawItem?.packed),
    is_missing: isMissing,
    recommendation_source: rawItem?.recommendation_source || null,
    recommendation_url: rawItem?.recommendation_url || null,
    thumbnail_data_url: rawItem?.thumbnail_data_url || null,
    reconstructed_image_url: rawItem?.reconstructed_image_url || null,
    clean_image_url: rawItem?.clean_image_url || null,
    segmented_image_url: rawItem?.segmented_image_url || null,
    original_image_url: rawItem?.original_image_url || null,
  };
}

/**
 * Canonical request payload builder for POST /api/v1/suitcase/chat.
 * Matches backend Pydantic SuitcaseChatIn flat schema (fixes Mobile active_context nesting bug).
 * @param {Record<string, any>} [opts]
 */
export function buildSuitcaseChatPayload(opts = {}) {
  const {
    destinations,
    purpose,
    preferred_style,
    preferredStyle,
    departure_time,
    departureTime,
    return_time,
    returnTime,
    notes,
    message,
    query,
    language,
  } = opts;
  const payload = {
    destinations: destinations || null,
    purpose: purpose || null,
    preferred_style: preferred_style ?? preferredStyle ?? null,
    departure_time: departure_time ?? departureTime ?? null,
    return_time: return_time ?? returnTime ?? null,
    notes: notes || null,
    message: message ?? query ?? '',
  };
  if (language) payload.language = language;
  return payload;
}

/**
 * Canonical request payload builder for POST /api/v1/suitcase/pack.
 * Preserves current_outfits and current_packing_list for incremental refinement.
 * @param {Record<string, any>} [opts]
 */
export function buildSuitcasePackPayload(opts = {}) {
  const {
    destinations,
    purpose = 'vacation',
    preferred_style,
    preferredStyle = 'casual chic',
    departure_time,
    departureTime,
    return_time,
    returnTime,
    duration_days,
    durationDays,
    notes,
    current_outfits,
    currentOutfits,
    current_packing_list,
    currentPackingList,
    language,
  } = opts;
  const payload = {
    destinations: destinations || '',
    purpose: purpose || 'vacation',
    preferred_style: preferred_style ?? preferredStyle ?? 'casual chic',
    departure_time: departure_time ?? departureTime ?? null,
    return_time: return_time ?? returnTime ?? null,
    notes: notes || null,
  };
  const dur = duration_days ?? durationDays;
  if (dur != null) payload.duration_days = dur;
  const outfits = current_outfits ?? currentOutfits;
  if (Array.isArray(outfits) && outfits.length > 0) payload.current_outfits = outfits;
  const packingList = current_packing_list ?? currentPackingList;
  if (Array.isArray(packingList) && packingList.length > 0) payload.current_packing_list = packingList;
  if (language) payload.language = language;
  return payload;
}
