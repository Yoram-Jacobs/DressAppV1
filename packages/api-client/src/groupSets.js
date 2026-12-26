/**
 * packages/api-client/src/groupSets.js
 *
 * Shared pure helpers for detecting, naming, and expanding multi-piece closet
 * item groups/sets (e.g. 3-piece suit: blazer + vest + pants; tracksuit:
 * sweatshirt/hoodie + sweatpants/joggers) across Web, Mobile, and 2D/3D embeds.
 *
 * Zero React, React Native, or DOM dependencies.
 */

const RE_VEST = /(?:^|[^\p{L}\p{N}])(?:vests?|waistcoats?|gilets?|suit\s*vests?|dress\s*vests?|sweater\s*vests?|ווסט(?:ים)?|וסט(?:ים)?|אפוד(?:ה|ות)|صديري|جيليه|chaleco|weste|gilet|colete|жилет)(?=$|[^\p{L}\p{N}])|马甲|背心|ベスト|조끼/iu;
const RE_JACKET_BLAZER = /(?:^|[^\p{L}\p{N}])(?:blazers?|suit\s*jackets?|sport\s*coats?|tuxedos?|dinner\s*jackets?|jackets?|coats?|sakko|giacca|veste|chaqueta|americana|בלייזר|מקטורן|ז['’׳]?קט|ג['’׳]?קט|מעיל|بليزر|جاكيت|سترة|пиджак|жакет|куртка)(?=$|[^\p{L}\p{N}])|西装|夹克|ジャケット|ブレザー|재킷|블레이저/iu;
const RE_PANTS_TROUSERS = /(?:^|[^\p{L}\p{N}])(?:pants?|trousers?|slacks?|chinos?|dress\s*pants?|suit\s*pants?|מכנסיים|מכנסי|מכנס|بنطال|سروال|pantalón|pantalon|hose|pantaloni|calça|брюки|штаны)(?=$|[^\p{L}\p{N}])|裤|パンツ|바지/iu;
const RE_SKIRT = /(?:^|[^\p{L}\p{N}])(?:skirts?|חצאית|חצאיות|تنورة|falda|jupe|rock|gonna|saia|юбка)(?=$|[^\p{L}\p{N}])|裙|スカート|치마/iu;
const RE_SWEAT_TOP = /(?:^|[^\p{L}\p{N}])(?:sweatshirts?|hoodies?|track\s*jackets?|track\s*tops?|zip[-_\s]*ups?|pullovers?|סווטשירט|סווטשרט|קפוצ['’׳]?ון|טראק\s*ז['’׳]?קט|טרנינג|سويت\s*شيرت|هودي|sudadera|kapuzenpullover|felpa|moletom|толстовка|худи)(?=$|[^\p{L}\p{N}])|卫衣|パーカー|후드|맨투맨/iu;
const RE_SWEAT_BOTTOM = /(?:^|[^\p{L}\p{N}])(?:sweatpants?|joggers?|track\s*pants?|jogging\s*pants?|מכנסי\s*טרנינג|טרנינג|ג['’׳]?וגר|גוגר|שרוולון|بنطال\s*رياضي|سروال\s*رياضي|pantalón\s*deportivo|jogginghose|спортивные\s*штаны|джоггеры)(?=$|[^\p{L}\p{N}])|运动裤|スウェットパンツ|조거|트레이닝/iu;
const RE_TRACK_WORD = /(?:^|[^\p{L}\p{N}])(?:tracksuits?|sweatsuits?|jogging\s*suits?|טרנינג)(?=$|[^\p{L}\p{N}])/iu;
const RE_SHIRT_TOP = /(?:^|[^\p{L}\p{N}])(?:shirts?|t[-_\s]*shirts?|tees?|blouses?|polos?|tops?|חולצ[הת]|טי[-_\s]*שירט|פולו|قميص|بلوزة)(?=$|[^\p{L}\p{N}])/iu;
const RE_SHORTS = /(?:^|[^\p{L}\p{N}])(?:shorts?|שורטס|מכנסיים\s*קצרים|מכנס\s*קצר|شورت|bermuda|шорты)(?=$|[^\p{L}\p{N}])/iu;
const RE_SHOES = /(?:^|[^\p{L}\p{N}])(?:shoes?|sneakers?|boots?|loafers?|oxfords?|heels?|sandals?|footwear|נעליים|נעלי|סניקרס|מגפיים|מגפונים|אוקספורד|סנדלים|حذاء|أحذية)(?=$|[^\p{L}\p{N}])/iu;

const RE_DRESS_CODE_WORDS = [
  ['business', /(?:^|[^\p{L}\p{N}])(?:business|office|corporate|workwear|עסקים|עסקי|משרד|מחויט)(?=$|[^\p{L}\p{N}])/iu],
  ['formal', /(?:^|[^\p{L}\p{N}])(?:formal|tuxedo|black[-_\s]*tie|evening|ceremony|wedding|רשמי|אלגנט|טוקסידו|ערב|חתונה)(?=$|[^\p{L}\p{N}])/iu],
  ['casual', /(?:^|[^\p{L}\p{N}])(?:casual|relaxed|everyday|קז['’׳]?ואל|יומיומי)(?=$|[^\p{L}\p{N}])/iu],
  ['sport', /(?:^|[^\p{L}\p{N}])(?:sport|athletic|gym|workout|activewear|fitness|ספורט|אימון|חדר\s*כושר)(?=$|[^\p{L}\p{N}])/iu],
];

const COLOR_NORMALIZE_MAP = {
  black: 'Black',
  charcoal: 'Charcoal',
  'charcoal gray': 'Charcoal Gray',
  'charcoal grey': 'Charcoal Gray',
  gray: 'Gray',
  grey: 'Gray',
  white: 'White',
  ivory: 'Ivory',
  cream: 'Cream',
  beige: 'Beige',
  tan: 'Tan',
  camel: 'Camel',
  brown: 'Brown',
  navy: 'Navy',
  'navy blue': 'Navy',
  blue: 'Blue',
  'light blue': 'Light Blue',
  red: 'Red',
  burgundy: 'Burgundy',
  maroon: 'Maroon',
  green: 'Green',
  olive: 'Olive',
  pink: 'Pink',
  purple: 'Purple',
  yellow: 'Yellow',
  orange: 'Orange',
  khaki: 'Khaki',
  silver: 'Silver',
  gold: 'Gold',
  שחור: 'Black',
  אפור: 'Gray',
  לבן: 'White',
  בז: 'Beige',
  כחול: 'Blue',
  נייבי: 'Navy',
  חום: 'Brown',
  אדום: 'Red',
  בורדו: 'Burgundy',
  ירוק: 'Green',
  זית: 'Olive',
};

function itemText(it) {
  if (!it || typeof it !== 'object') return '';
  return [
    it.title,
    it.name,
    it.sub_category,
    it.subcategory,
    it.item_type,
    it.itemType,
    it.category,
    it.caption,
    it.description,
  ]
    .filter(Boolean)
    .join(' ');
}

function normalizedCategory(it) {
  return String(it?.category || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function isVestItem(it) {
  const txt = itemText(it);
  return RE_VEST.test(txt) && !/(?:sweater\s*vest\s*dress)/i.test(txt);
}

function isJacketOrBlazerItem(it) {
  if (isVestItem(it)) return false;
  const txt = itemText(it);
  return RE_JACKET_BLAZER.test(txt) && !RE_SWEAT_TOP.test(txt);
}

function isPantsItem(it) {
  const txt = itemText(it);
  const cat = normalizedCategory(it);
  if (cat === 'bottom' || cat === 'bottoms') {
    return !RE_SKIRT.test(txt);
  }
  return (RE_PANTS_TROUSERS.test(txt) || RE_SWEAT_BOTTOM.test(txt)) && !isJacketOrBlazerItem(it);
}

function isSkirtItem(it) {
  const txt = itemText(it);
  return RE_SKIRT.test(txt);
}

function isSweatTopItem(it) {
  const txt = itemText(it);
  return RE_SWEAT_TOP.test(txt) && !RE_SWEAT_BOTTOM.test(txt);
}

function isSweatBottomItem(it) {
  const txt = itemText(it);
  return RE_SWEAT_BOTTOM.test(txt);
}

function extractColorWord(it) {
  if (!it || typeof it !== 'object') return '';
  const candidates = [];
  if (typeof it.color === 'string' && it.color.trim()) candidates.push(it.color.trim());
  if (Array.isArray(it.colors) && it.colors.length > 0) {
    const first = it.colors[0];
    if (typeof first === 'string' && first.trim()) candidates.push(first.trim());
    else if (first && typeof first.name === 'string' && first.name.trim()) candidates.push(first.name.trim());
  }
  for (const raw of candidates) {
    const key = raw.toLowerCase().trim();
    if (COLOR_NORMALIZE_MAP[key]) return COLOR_NORMALIZE_MAP[key];
    // Handle multi-word English colors safely (ignore non-Latin untranslated blobs unless mapped)
    if (/^[a-z][a-z\s-]{1,22}$/i.test(raw)) {
      return raw
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
    }
  }
  // Fallback scan title/name for basic English color adjectives
  const title = String(it.title || it.name || '').toLowerCase();
  const colorMatch = title.match(/\b(black|white|navy|charcoal|gray|grey|beige|cream|ivory|brown|tan|camel|burgundy|olive|green|blue|red|pink|khaki)\b/i);
  if (colorMatch) {
    const k = colorMatch[1].toLowerCase();
    return COLOR_NORMALIZE_MAP[k] || k.charAt(0).toUpperCase() + k.slice(1);
  }
  return '';
}

function titleCase(str) {
  return String(str || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function pickDominantColor(items) {
  // Prefer jacket/blazer/host color first so e.g. Black blazer + Charcoal pants + Black vest -> "Black"
  const sorted = [...items].sort((a, b) => {
    const score = (x) =>
      (isJacketOrBlazerItem(x) ? 4 : 0) +
      (x?.group_role === 'host' ? 2 : 0) +
      (isVestItem(x) || isSweatTopItem(x) ? 1 : 0);
    return score(b) - score(a);
  });
  for (const it of sorted) {
    const c = extractColorWord(it);
    if (c) return c;
  }
  return '';
}

function pickStyleWord(items) {
  const counts = {};
  for (const it of items) {
    const hay = `${it?.dress_code || ''} ${itemText(it)}`.toLowerCase();
    for (const [label, re] of RE_DRESS_CODE_WORDS) {
      if (re.test(hay)) {
        counts[label] = (counts[label] || 0) + 1;
      }
    }
  }
  if (counts.business) return 'Business';
  if (counts.formal) return 'Formal';
  if (counts.sport) return 'Sport';
  return '';
}

function resolveSimplePieceRole(it) {
  if (!it || typeof it !== 'object') return '';
  const txt = itemText(it);
  const cat = normalizedCategory(it);
  if (cat === 'footwear' || cat === 'shoes' || RE_SHOES.test(txt)) return 'shoes';
  if (isVestItem(it)) return 'mid_layer';
  if (cat === 'bottom' || cat === 'bottoms' || isPantsItem(it) || isSkirtItem(it) || RE_SHORTS.test(txt)) {
    return 'bottom';
  }
  if (isJacketOrBlazerItem(it)) return 'outerwear';
  if (cat === 'outerwear' || cat === 'outer_layer' || cat === 'outer_layer_/_shell') {
    return isVestItem(it) ? 'mid_layer' : 'outerwear';
  }
  if (cat === 'mid_layer') return 'mid_layer';
  if (cat === 'top' || cat === 'tops' || cat === 'base_layer' || RE_SHIRT_TOP.test(txt) || isSweatTopItem(it)) {
    return 'top';
  }
  return cat || 'other';
}

/**
 * Returns true when the given group of closet items represents a multi-piece
 * outfit/garment set (distinct categories OR distinct layered outerwear such as
 * a blazer + formal vest) rather than multiple camera angles of one garment.
 *
 * @param {any[]} groupItems
 * @returns {boolean}
 */
export function isMultiPieceGroup(groupItems) {
  const valid = (Array.isArray(groupItems) ? groupItems : []).filter(Boolean);
  if (valid.length <= 1) return false;
  const cats = new Set(valid.map(normalizedCategory).filter(Boolean));
  if (cats.size > 1) return true;
  const roles = new Set(valid.map(resolveSimplePieceRole).filter(Boolean));
  if (roles.size > 1) return true;
  return false;
}

/**
 * Derives a meaningful human-readable set name for a multi-piece closet group
 * (e.g. "Black Business Three-Piece Suit" or "Tracksuit").
 * Returns `null` when the group is just multiple angles of a single garment.
 *
 * @param {any[]} groupItems
 * @returns {string | null}
 */
export function deriveGroupSetName(groupItems) {
  const valid = (Array.isArray(groupItems) ? groupItems : []).filter(Boolean);
  if (!isMultiPieceGroup(valid)) return null;

  const hasJacket = valid.some(isJacketOrBlazerItem);
  const hasVest = valid.some(isVestItem);
  const hasPants = valid.some(isPantsItem);
  const hasSkirt = valid.some(isSkirtItem);
  const hasSweatTop = valid.some(isSweatTopItem);
  const hasSweatBottom = valid.some(isSweatBottomItem);
  const hasTrackWord = valid.some((it) => RE_TRACK_WORD.test(itemText(it)));
  const color = pickDominantColor(valid);
  const style = pickStyleWord(valid);

  // 1. Tracksuit / sweatsuit (sweatshirt/hoodie/track jacket + sweatpants/joggers/track pants)
  if ((hasSweatTop && hasSweatBottom) || (hasTrackWord && hasPants)) {
    return titleCase([color, 'Tracksuit'].filter(Boolean).join(' '));
  }

  // 2. Three-piece suit (jacket/blazer + vest/waistcoat + pants/trousers)
  if (hasJacket && hasVest && hasPants) {
    const suitStyle = style === 'Sport' ? '' : style;
    return titleCase([color, suitStyle, 'Three-Piece Suit'].filter(Boolean).join(' '));
  }

  // 3. Two-piece suit (jacket/blazer + pants/trousers)
  if (hasJacket && hasPants) {
    const suitStyle = style === 'Sport' ? '' : style;
    return titleCase([color, suitStyle, 'Two-Piece Suit'].filter(Boolean).join(' '));
  }

  // 4. Skirt suit (jacket/blazer + skirt)
  if (hasJacket && hasSkirt) {
    const suitStyle = style === 'Sport' ? '' : style;
    return titleCase([color, suitStyle, 'Skirt Suit'].filter(Boolean).join(' '));
  }

  // 5. Layered jacket + vest set
  if (hasJacket && hasVest) {
    return titleCase([color, style, 'Jacket & Vest Set'].filter(Boolean).join(' '));
  }

  // 6. Generic N-piece matching set
  return titleCase([color, style, `${valid.length}-Piece Set`].filter(Boolean).join(' '));
}

/**
 * Collects all unique closet items belonging to the same `group_id` as `item`,
 * merging inline `group_members`, `group_items`, `closetMatch.group_members`,
 * and sibling records from `allClosetItems`.
 *
 * @param {any} item
 * @param {any[]} [allClosetItems]
 * @returns {any[]}
 */
export function collectGroupItemsForGarment(item, allClosetItems = []) {
  if (!item || typeof item !== 'object') return [];
  const closetList = Array.isArray(allClosetItems) ? allClosetItems.filter(Boolean) : [];
  const itemId = item.closet_item_id || item.id || item._id;
  const closetMatch = itemId
    ? closetList.find((it) => (it.id || it._id) === itemId)
    : null;
  const effectiveGroupId = item.group_id || closetMatch?.group_id || null;

  const byKey = new Map();
  const add = (doc) => {
    if (!doc || typeof doc !== 'object') return;
    const id = doc.closet_item_id || doc.id || doc._id;
    const key = id ? `id:${id}` : `url:${doc.clean_image_url || doc.image_url || doc.url || doc.title || byKey.size}`;
    if (!byKey.has(key)) {
      byKey.set(key, doc);
    } else {
      // Merge richer fields when both summary and full record exist
      const prev = byKey.get(key);
      byKey.set(key, { ...prev, ...doc });
    }
  };

  add(closetMatch ? { ...closetMatch, ...item } : item);
  if (Array.isArray(item.group_members)) item.group_members.forEach(add);
  if (Array.isArray(item.group_items)) item.group_items.forEach(add);
  if (Array.isArray(closetMatch?.group_members)) closetMatch.group_members.forEach(add);
  if (Array.isArray(closetMatch?.group_items)) closetMatch.group_items.forEach(add);
  if (effectiveGroupId) {
    closetList.forEach((sib) => {
      const sibId = sib.id || sib._id;
      if (sib.group_id === effectiveGroupId || (sibId && sibId === effectiveGroupId)) {
        add(sib);
      }
    });
  }
  return Array.from(byKey.values());
}

/**
 * Classifies a group member relative to the host garment for 2D/3D expansion.
 * Ensures a formal vest grouped with a blazer/jacket is routed to `'mid_layer'`,
 * never silently collapsed into `'outerwear'` or `'top'`.
 *
 * @param {any} hostItem
 * @param {any} memberItem
 * @returns {{ kind: 'set_piece' | 'view', role: string }}
 */
export function classifyGroupPieceForSet(hostItem, memberItem) {
  const hostRole = resolveSimplePieceRole(hostItem);
  const memberRole = resolveSimplePieceRole(memberItem);
  if (!memberItem || typeof memberItem === 'string') {
    return { kind: 'view', role: hostRole || 'top' };
  }
  if (memberRole && hostRole && memberRole !== hostRole) {
    return { kind: 'set_piece', role: memberRole };
  }
  if (isVestItem(memberItem) && isJacketOrBlazerItem(hostItem)) {
    return { kind: 'set_piece', role: 'mid_layer' };
  }
  if (isJacketOrBlazerItem(memberItem) && isVestItem(hostItem)) {
    return { kind: 'set_piece', role: 'outerwear' };
  }
  return { kind: 'view', role: hostRole || 'top' };
}

/**
 * Expands any multi-piece closet group sets inside an outfit list into their
 * individual garments (keeping each garment's real title/image/category while
 * attaching `group_name`, `is_group_set`, and `group_piece_count`), ordered
 * cleanly inside-out (Base Layer -> Mid Layer -> Outer Layer -> Bottom -> Shoes).
 *
 * @param {any[]} rawItems
 * @param {any[]} [allClosetItems]
 * @returns {any[]}
 */
export function expandGroupSetPieces(rawItems, allClosetItems = []) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];
  const closetList = Array.isArray(allClosetItems) ? allClosetItems.filter(Boolean) : [];
  const seenIds = new Set();

  // Record IDs explicitly present in rawItems so we don't duplicate pieces
  rawItems.forEach((it) => {
    const id = it?.closet_item_id || it?.id || it?._id;
    if (id) seenIds.add(String(id));
  });

  const expanded = [];
  rawItems.forEach((raw) => {
    if (!raw || typeof raw !== 'object') return;
    const itemId = raw.closet_item_id || raw.id || raw._id;
    const closetMatch = itemId
      ? closetList.find((it) => (it.id || it._id) === itemId)
      : null;
    const hostDoc = closetMatch ? { ...closetMatch, ...raw } : raw;
    const groupDocs = collectGroupItemsForGarment(hostDoc, closetList);
    const isSet = isMultiPieceGroup(groupDocs);

    if (!isSet) {
      expanded.push(raw);
      return;
    }

    const derivedName = hostDoc.group_name || deriveGroupSetName(groupDocs);
    const setMembersMeta = {
      group_id: hostDoc.group_id || closetMatch?.group_id || itemId || null,
      group_name: derivedName,
      is_group_set: true,
      group_piece_count: groupDocs.length,
    };

    const hostRole = resolveSimplePieceRole(hostDoc);
    expanded.push({
      ...raw,
      ...setMembersMeta,
      role: raw.role && !['item', 'garment', 'clothing'].includes(String(raw.role).toLowerCase())
        ? (isVestItem(hostDoc) ? 'mid_layer' : raw.role)
        : (hostRole || raw.role || 'top'),
    });

    groupDocs.forEach((member) => {
      const mId = member?.closet_item_id || member?.id || member?._id;
      if (mId && seenIds.has(String(mId))) return;
      const cls = classifyGroupPieceForSet(hostDoc, member);
      if (cls.kind !== 'set_piece') return;
      if (mId) seenIds.add(String(mId));
      expanded.push({
        ...member,
        ...setMembersMeta,
        id: mId,
        closet_item_id: mId,
        role: cls.role,
        _expandedFromGroup: true,
      });
    });
  });

  return expanded;
}
