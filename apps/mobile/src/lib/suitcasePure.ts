/**
 * apps/mobile/src/lib/suitcasePure.ts
 *
 * Zero-dependency pure Suitcase domain functions shared by suitcaseStore, suitcaseHelpers,
 * and executable directly by Node unit tests without React Native / Expo bindings.
 */

export const CATEGORY_ORDER = [
  'top',
  'bottom',
  'dress',
  'outerwear',
  'shoes',
  'accessory',
  'other',
] as const;

export const PURPOSE_OPTIONS = [
  'business',
  'pleasure',
  'safari',
  'camping',
  'tracking',
] as const;

export const KNOWN_WELCOME_MESSAGES = new Set<string>([
  // Exact canonical packages/i18n/locales/*.json suitcase.welcomeChat values (all 13 languages)
  'Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.',
  'שלום! אני עוזר המזוודה שלך. לאן נוסעים ומה התוכנית? תוכל להשתמש בשדות למעלה או פשוט לדבר איתי.',
  'مرحباً! أنا مساعد حقيبة السفر الخاص بك. إلى أين نسافر وما هي الخطة؟ يمكنك استخدام المدخلات أعلاه أو التحدث معي مباشرة.',
  '¡Hola! Soy su Asistente de Maleta. ¿A dónde viajamos y cuál es el plan? Puede usar las entradas de arriba o simplemente chatear conmigo.',
  'Bonjour ! Je suis votre assistant valise. Où voyageons-nous et quel est le programme ? Vous pouvez utiliser les champs ci-dessus ou simplement discuter avec moi.',
  'Hallo! Ich bin Ihr Koffer-Assistent. Wohin reisen wir und was ist der Plan? Sie können die Eingabefelder oben nutzen oder einfach mit mir chatten.',
  'Ciao! Sono il tuo Assistente Valigia. Dove stiamo viaggiando e qual è il piano? Puoi usare i campi sopra o semplicemente chattare con me.',
  'Olá! Sou o seu Assistente de Mala. Para onde vamos viajar e qual é o plano? Pode utilizar as entradas acima ou simplesmente falar comigo.',
  'Привет! Я ваш помощник по сборам. Куда мы едем и какие планы? Вы можете использовать поля ввода выше или просто пообщаться со мной.',
  '您好！我是您的行李箱助手。我们去哪里旅行，计划是什么？您可以使用上方的输入框或直接与我聊天。',
  'こんにちは！私はあなたのスーツケースアシスタントです。旅行先はどこで、どのような予定ですか？上の入力欄を使用するか、直接私とチャットしてください。',
  'नमस्ते! मैं आपका सूटकेस सहायक हूँ। हम कहाँ यात्रा कर रहे हैं, और क्या योजना है? आप ऊपर दिए गए इनपुट का उपयोग कर सकते हैं या बस मेरे साथ चैट कर सकते हैं।',
  'Hallo! Ik ben jouw Kofferassistent. Waar gaan we heen en wat is het plan? U kunt de bovenstaande gegevens gebruiken of gewoon met mij chatten.',
  // Legacy mobile welcome strings (kept so already-cached chats auto-translate cleanly)
  'שלום! אני עוזר המזוודה שלך. לאן אנחנו נוסעים, ומה התוכנית? באפשרותך להשתמש בשדות שלמעלה או פשוט לשוחח איתי.',
  'مرحباً! أنا مساعد الحقيبة الخاص بك. إلى أين نسافر وما هي الخطة؟ يمكنك استخدام الحقول أعلاه أو الدردشة معي ببساطة.',
  'Привет! Я ваш помощник по сбору чемодана. Куда мы едем и какой план? Вы можете использовать поля выше или просто пообщаться со мной.',
  '¡Hola! Soy tu asistente de equipaje. ¿A dónde viajamos y cuál es el plan? Puedes usar los campos de arriba o simplemente chatear conmigo.',
  'Bonjour ! Je suis votre assistant bagages. Où voyageons-nous et quel est le programme ? Vous pouvez utiliser les champs ci-dessus ou simplement discuter avec moi.',
  'Hallo! Ich bin dein Koffer-Assistent. Wohin reisen wir und was ist geplant? Du kannst die Felder oben nutzen oder einfach mit mir chatten.',
  'Ciao! Sono il tuo assistente valigia. Dove viaggiamo e qual è il programma? Puoi usare i campi sopra o semplicemente chattare con me.',
  'Olá! Sou o seu assistente de bagagem. Para onde vamos viajar e qual é o plano? Pode usar os campos acima ou simplesmente conversar comigo.',
  'नमस्ते! मैं आपका सूटकेस असिस्टेंट हूँ। हम कहाँ यात्रा कर रहे हैं, और योजना क्या है? आप ऊपर दिए गए इनपुट का उपयोग कर सकते हैं या बस मुझसे चैट कर सकते हैं।',
  '您好！我是您的行李箱助手。我们要去哪里旅行，计划是什么？您可以使用上面的输入框，或者直接和我聊天。',
  'こんにちは！私はあなたのスーツケースアシスタントです。どこへ旅行しますか？予定は？上の入力欄を使うか、気軽にチャットしてください。',
  '안녕하세요! 저는 여행 가방 도우미입니다. 어디로 여행을 떠나시며 어떤 계획이 있으신가요? 위 입력란을 이용하거나 저와 편하게 대화해 보세요.',
]);

const MODESTY_KEYWORDS_RE =
  /\b(modest(?:y)?|dress\s*code|holy\s*(?:place|site|city)?|vatican|basilica|church|mosque|synagogue|temple|shrine|knees?|shoulders?|sleeves?|covered|covering|headscarf|hijab|abaya|chador|scarf|shorts|sleeveless|tank\s*top|beachwear|swimwear|religious|sacred|conservative|attire|etiquette)\b|צניעות|קוד\s*לבוש|מקום\s*קדוש|מקומות\s*קדושים|ותיקן|כנסייה|מסגד|בית\s*כנסת|כתפיים|ברכיים|שרוולים|כיסוי\s*ראש|חשוף|شريعة|حشمة|محتشم|مقدس|كنيسة|مسجد|الكتفين|الركبتين|الحجاب|عباءة|فستان|عباية/i;
const SAFETY_KEYWORDS_RE =
  /\b(danger(?:ous)?|safe(?:ty)?|security|advisory|travel\s*warning|alert|state\s*department|risk|conflict|kidnap|terrorism|violence|crime|restricted|sanction|detention|protest|evacuat|iran|afghanistan|syria|yemen|somalia|north\s*korea|belarus|russia|venezuela|libya|sudan|mali|burkina|niger|haiti|ukraine|gaza|israel|border|embassy|emergency|avoid\s*all\s*travel|level\s*[34])\b|אזהרת\s*מסע|ביטחון|בטיחות|סכנה|מסוכן|חירום|טרור|חטיפה|עימות|אזור\s*סכנה|איראן|خطر|أمان|سلامة|تحذير|إرهاب|اختطاف|نزاع|أمن|طوارئ|إيران/i;

export const cleanPrefix = (str: string): string =>
  str
    .replace(
      /^(?:Cultural|Modesty|Safety|Danger|Security)\s*(?:Guidelines|Notes|Alerts|Warning|&?\s*Safety|&?\s*Security|&?\s*Dress\s*Code|Modesty)?\s*[:：\-]\s*/i,
      ''
    )
    .trim();

export const deduplicateSentences = (text: string): string => {
  if (!text) return '';
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const s of sentences) {
    const norm = s.toLowerCase().replace(/[^a-z0-9\u0590-\u05FF\u0600-\u06FF]/g, '');
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      unique.push(s.trim());
    }
  }
  return unique.join(' ');
};

export function separateModestyAndSafety(
  rawCultural?: string | null,
  rawDanger?: string | null,
  fallbackNotes?: string | null
): { cultural: string; danger: string } {
  const culturalSents: string[] = [];
  const dangerSents: string[] = [];

  const splitChunks = (txt?: string | null): string[] => {
    if (!txt || typeof txt !== 'string') return [];
    const cleaned = cleanPrefix(txt);
    return cleaned
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => cleanPrefix(s.trim()))
      .filter((s) => s && !/^none\.?$|^n\/a\.?$|^null$/i.test(s));
  };

  for (const chunk of splitChunks(rawCultural)) {
    if (SAFETY_KEYWORDS_RE.test(chunk) && !MODESTY_KEYWORDS_RE.test(chunk)) {
      dangerSents.push(chunk);
    } else {
      culturalSents.push(chunk);
    }
  }

  for (const chunk of splitChunks(rawDanger)) {
    if (MODESTY_KEYWORDS_RE.test(chunk) && !SAFETY_KEYWORDS_RE.test(chunk)) {
      culturalSents.push(chunk);
    } else {
      dangerSents.push(chunk);
    }
  }

  if (culturalSents.length === 0 && dangerSents.length === 0 && fallbackNotes) {
    for (const chunk of splitChunks(fallbackNotes)) {
      if (SAFETY_KEYWORDS_RE.test(chunk) && !MODESTY_KEYWORDS_RE.test(chunk)) {
        dangerSents.push(chunk);
      } else if (MODESTY_KEYWORDS_RE.test(chunk)) {
        culturalSents.push(chunk);
      } else {
        dangerSents.push(chunk);
      }
    }
  }

  return {
    cultural: deduplicateSentences(culturalSents.join(' ')),
    danger: deduplicateSentences(dangerSents.join(' ')),
  };
}

export function normalizeDateString(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.includes('T') ? raw.split('T')[0] : raw.trim().slice(0, 10);
}

export function isValidIsoDate(val?: string | null): boolean {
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

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(startIso: string, days: number): string {
  const base = isValidIsoDate(startIso) ? normalizeDateString(startIso) : todayIsoDate();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.max(0, days)));
  return dt.toISOString().split('T')[0];
}

export function computeTripDays(departure?: string | null, returnDate?: string | null): number | null {
  if (!isValidIsoDate(departure) || !isValidIsoDate(returnDate)) return null;
  const [dy, dm, dd] = normalizeDateString(departure).split('-').map(Number);
  const [ry, rm, rd] = normalizeDateString(returnDate).split('-').map(Number);
  const diff = Math.round(
    (Date.UTC(ry, rm - 1, rd) - Date.UTC(dy, dm - 1, dd)) / (1000 * 60 * 60 * 24)
  );
  return diff >= 0 ? Math.max(1, diff) : null;
}

export function getGroupedCategory(category?: string | null): (typeof CATEGORY_ORDER)[number] {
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

export function findClosetMatch(item: any, closetItems: any[]): any | null {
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

export function extractMissingItemsPure(data?: any): Array<{
  role?: string;
  description: string;
  reason_needed?: string;
}> {
  if (!data) return [];
  const items: Array<{ role?: string; description: string; reason_needed?: string }> = [];
  const seen = new Set<string>();

  const isValidMissing = (desc: string) => {
    if (!desc || typeof desc !== 'string') return false;
    const clean = desc.trim();
    if (!clean || clean === 'Missing item' || clean === 'Missing garment' || clean === 'Missing') {
      return false;
    }
    return true;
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
      for (const piece of outfit.items || []) {
        if (piece.status === 'missing') {
          const desc = (piece.name || piece.title || '')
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
      if (p.is_missing) {
        const desc = (p.title || p.name || '')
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
