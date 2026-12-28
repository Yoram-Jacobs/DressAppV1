import { isMaleGender } from '@/lib/gender';

export const CANONICAL_MALE_SNAPSHOT_URL = '/models/avatar_male_canonical.png?v=canon_spread_v3';
export const CANONICAL_FEMALE_SNAPSHOT_URL = '/models/avatar_female_canonical.png?v=canon_spread_v3';

export const clamp01 = (v, max = 1.35) => Math.max(0, Math.min(max, Number(v) || 0));

export function getDefaultAvatarHair(sex = 'female') {
  const isMale = isMaleGender(sex);
  if (isMale) {
    return {
      length: 'short',
      type: 'straight',
      color: 'Dark Brown',
      style: 'Short Fashionable',
    };
  }
  return {
    length: 'medium',
    type: 'straight',
    color: 'Brunette',
    style: 'Karre',
  };
}

export function resolveHairProperties(hair = {}, isMale = false) {
  const rawLength = String(hair?.length || '').trim().toLowerCase();
  const rawType = String(hair?.type || '').trim().toLowerCase();
  const rawStyle = String(hair?.style || '').trim().toLowerCase();
  const rawColor = String(hair?.color || '').trim();
  const colorLower = rawColor.toLowerCase();

  // 1. Resolve Hair Color (Hex or multilingual color name)
  let color = isMale ? '#181412' : '#3B2316';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawColor)) {
    color = rawColor;
  } else if (colorLower) {
    const COLOR_RULES = [
      [['jet black', 'raven', 'ebony', 'black', 'שחור', 'أسود', 'negro', 'noir', 'schwarz', 'nero', 'черный', 'чёрный', '黒', '黑'], '#110E0D'],
      [['brunette'], '#3B2316'],
      [['dark brown', 'espresso', 'חום כהה', 'بني غامق', 'castaño oscuro', 'brun foncé', 'dunkelbraun', 'темно-коричневый', 'тёмно-коричневый', '深棕', 'ダークブラウン'], isMale ? '#181412' : '#28160E'],
      [['light brown', 'caramel', 'honey', 'dirty blonde', 'bronde', 'שטני', 'חום בהיר', 'קרמל', 'דבש', 'בني فاتح', 'castaño claro', 'châtain clair', 'hellbraun', 'светло-коричневый', '浅棕'], '#7A5230'],
      [['chestnut', 'chocolate', 'mahogany', 'ערמוני', 'שוקולד', 'מהגוני', 'châtain', 'kastanienbraun', 'каштановый'], '#4E2716'],
      [['brown', 'חום', 'بني', 'castaño', 'marron', 'brun', 'braun', 'bruno', 'коричневый', 'шатен', 'ブラウン', '茶', '棕'], '#3B2316'],
      [['platinum', 'icy blonde', 'silver blonde', 'פלטינה', 'בלונד פלטינה', 'platine', 'platino', 'платиновый'], '#E8DFCE'],
      [['ash blonde', 'בלונד אפרפר', 'cendré', 'пепельный'], '#C8B99E'],
      [['strawberry', 'rose gold', 'בלונד תות'], '#C98A5B'],
      [['blonde', 'blond', 'golden', 'yellow', 'בלונד', 'בלונדיני', 'זהוב', 'أشقر', 'rubio', 'biondo', 'блонд', 'блондин', 'ブロンド', '金'], '#D4AF6A'],
      [['ginger', 'copper', 'orange', 'carrot', 'ג\'ינג\'י', 'גינגי', 'נחושת', 'כתום', 'roux', 'pelirrojo', 'рыжий', 'медパ', 'медный'], '#A84620'],
      [['auburn', 'burgundy', 'wine', 'crimson', 'red', 'אדום', 'בורדו', 'أحمر', 'rojo', 'rouge', 'rot', 'rosso', 'красный', '赤', '红'], '#6E1E1A'],
      [['white', 'snow', 'לבן', 'أبيض', 'blanco', 'blanc', 'weiß', 'bianco', 'белый', '白'], '#E5E7EB'],
      [['silver', 'gray', 'grey', 'salt', 'אפור', 'כסף', 'שיבה', 'رمادي', 'فضي', 'gris', 'grau', 'grigio', 'седой', 'серый', '銀', '灰'], '#9499A1'],
      [['pink', 'rose', 'magenta', 'ורוד', 'وردي', 'rosa'], '#D66B92'],
      [['blue', 'navy', 'teal', 'turquoise', 'כחול', 'أزرق', 'azul', 'bleu', 'blau'], '#28558A'],
      [['purple', 'violet', 'lavender', 'plum', 'סגול', 'بنفسجي', 'morado', 'violet'], '#5E3A78'],
      [['green', 'emerald', 'ירוק', 'أخضر', 'verde', 'vert', 'grün'], '#245C46'],
    ];
    for (const [keywords, hex] of COLOR_RULES) {
      if (keywords.some((kw) => colorLower.includes(kw))) {
        color = hex;
        break;
      }
    }
  }

  // 2. Resolve Material Roughness & Metalness (from hair.type and hair.style)
  let roughness = isMale ? 0.48 : 0.38;
  let metalness = 0.04;
  if (/sleek|flat|glass|חלק מאוד|lisse/.test(rawStyle)) {
    roughness = 0.28;
    metalness = 0.06;
  } else if (rawType === 'wavy' || /wavy|wave|beach|גלי|ondul/.test(rawStyle)) {
    roughness = 0.40;
    metalness = 0.04;
  } else if (rawType === 'curly' || /curly|curl|ringlet|perm|מתולתל|תלתל|boucl|rizad|lockig/.test(rawStyle)) {
    roughness = 0.50;
    metalness = 0.03;
  } else if (rawType === 'coily' || /coily|coil|afro|kinky|twist|אפרו|crépu/.test(rawStyle)) {
    roughness = 0.66;
    metalness = 0.02;
  }

  // 3. Resolve 3D Hair Morph Target Weights
  const morphs = {
    hair_short: 0,
    hair_long: 0,
    hair_wavy: 0,
    hair_curly: 0,
    hair_coily: 0,
    hair_updo: 0,
    hair_volume: 0,
  };

  if (isMale) {
    if (rawLength === 'short') {
      if (/buzz|crew|fade|military|skin|קצוץ|מארינס|דירוג|גלח|rasé|rapado/.test(rawStyle)) {
        morphs.hair_short = /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0;
      }
    } else if (rawLength === 'medium') {
      morphs.hair_long = 0.55;
      morphs.hair_volume = 0.30;
    } else if (rawLength === 'long') {
      morphs.hair_long = 1.0;
      morphs.hair_volume = 0.35;
    }
  } else {
    if (rawLength === 'short') {
      morphs.hair_short = 1.0;
    } else if (rawLength === 'long') {
      morphs.hair_long = 1.0;
    } else if (rawLength === 'medium') {
      morphs.hair_short = 0;
      morphs.hair_long = 0;
    }
  }

  if (isMale) {
    if (/buzz|crew|fade|military|skin|קצוץ|מארינס|דירוג|גלח|rasé|rapado/.test(rawStyle)) {
      morphs.hair_short = Math.max(morphs.hair_short, /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0);
      morphs.hair_long = 0;
    } else if (/long|flowing|surfer|shoulder|ארוך|גולש/.test(rawStyle) && !rawLength) {
      morphs.hair_long = 1.0;
      morphs.hair_short = 0;
    }
  } else {
    if (/pixie|buzz|crew|crop|boyish|קצוץ|קצר|פיקסי|מארינס|garçonne|rapado/.test(rawStyle)) {
      morphs.hair_short = Math.max(morphs.hair_short, /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0);
      morphs.hair_long = 0;
    } else if (/karre|carré|carre|bob|קארה|בוב/.test(rawStyle)) {
      if (!rawLength) {
        morphs.hair_short = 0;
        morphs.hair_long = 0;
      }
      if (/long bob|lob|קארה ארוך/.test(rawStyle)) {
        morphs.hair_long = Math.max(morphs.hair_long, 0.45);
      }
    } else if (/long|flowing|waist|mermaid|shoulder|ארוך|גולש/.test(rawStyle) && !rawLength) {
      morphs.hair_long = 1.0;
      morphs.hair_short = 0;
    }
  }

  if (rawType === 'wavy' || (!rawType && /wavy|wave|beach|גלי|ondul/.test(rawStyle))) {
    morphs.hair_wavy = 1.0;
  } else if (rawType === 'curly' || (!rawType && /curly|curl|ringlet|perm|מתולתל|תלתל|boucl|rizad/.test(rawStyle))) {
    morphs.hair_curly = 1.0;
  } else if (rawType === 'coily' || (!rawType && /coily|coil|afro|kinky|twist|אפרו|crépu/.test(rawStyle))) {
    morphs.hair_coily = 1.0;
  }

  const isPonytailStyle =
    /ponytail|pony|קוקו|coleta|queue[\s-]de[\s-]cheval|pferdeschwanz|coda di cavallo|paardenstaart|rabo de cavalo|хвост|马尾|ポニーテール|पोनीटेल|ذيل حصان/.test(rawStyle);
  const isBraidStyle =
    /braid|plait|צמה|trenza|tresse|flecht|treccia|vlecht|trança|коса|辫|編み込み|चोटी|ضفيرة/.test(rawStyle);
  const isBunStyle =
    /bun|updo|chignon|topknot|tied|גולגול|אסוף|moño|كعكة|пучок|お団子|发髻/.test(rawStyle);

  if (isPonytailStyle || isBraidStyle || isBunStyle) {
    morphs.hair_updo = 1.0;
    morphs.hair_long = 0;
  }
  if (/layer|volume|voluminous|blowout|pompadour|quiff|bouffant|שכבות|מדורג|נפח|פומפדור|בלורית|פן|dégradé|capas/.test(rawStyle)) {
    morphs.hair_volume = Math.max(morphs.hair_volume, 0.85);
  }

  let lengthBucket = 'medium';
  if (rawLength === 'short' || /short|קצר|corto|court|kurz|cort|短|ショート/.test(rawLength)) {
    lengthBucket = 'short';
  } else if (rawLength === 'long' || /long|ארוך|largo|lang|lungo|длин|长|ロング/.test(rawLength)) {
    lengthBucket = 'long';
  } else if (morphs.hair_short > 0.5) {
    lengthBucket = 'short';
  } else if (morphs.hair_long >= 0.9 || /long|flowing|waist|mermaid|ארוך|גולש/.test(rawStyle)) {
    lengthBucket = 'long';
  }

  let textureType = 'straight';
  if (morphs.hair_coily > 0) textureType = 'coily';
  else if (morphs.hair_curly > 0) textureType = 'curly';
  else if (morphs.hair_wavy > 0) textureType = 'wavy';

  let styleAddon = 'none';
  if (isPonytailStyle) {
    styleAddon = 'ponytail';
  } else if (isBraidStyle) {
    styleAddon = 'braid';
  } else if (isBunStyle) {
    styleAddon = 'bun';
  } else if (isMale && lengthBucket === 'long') {
    styleAddon = 'long_back';
  }

  return {
    color,
    roughness,
    metalness,
    morphs,
    styleAddon,
    lengthBucket,
    textureType,
  };
}

export function computeMorphInfluences({
  height,
  shoulders,
  chest,
  waist,
  hip,
  armLength,
  inseam,
  isMale,
  shapeParams = {},
  hair = {},
}) {
  const baseH = isMale ? 178 : 168;
  const baseSh = isMale ? 44 : 38;
  const baseCh = isMale ? 98 : 88;
  const baseW = isMale ? 82 : 68;
  const baseHip = isMale ? 96 : 94;
  const baseArm = isMale ? 64 : 58;
  const baseIns = isMale ? 82 : 76;

  const hasNum = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;

  const hasH = hasNum(height);
  const hasSh = hasNum(shoulders);
  const hasCh = hasNum(chest);
  const hasW = hasNum(waist);
  const hasHip = hasNum(hip);
  const hasArm = hasNum(armLength);
  const hasIns = hasNum(inseam);

  const dH = hasH ? Number(height) - baseH : 0;
  const dSh = hasSh ? Number(shoulders) - baseSh : 0;
  const dCh = hasCh ? Number(chest) - baseCh : 0;
  const dW = hasW ? Number(waist) - baseW : 0;
  const dHip = hasHip ? Number(hip) - baseHip : 0;
  const dArm = hasArm ? Number(armLength) - baseArm : 0;
  const dIns = hasIns ? Number(inseam) - baseIns : 0;

  const girthTerms = [];
  if (hasCh) girthTerms.push(dCh / 24);
  if (hasW) girthTerms.push(dW / 22);
  if (hasHip) girthTerms.push(dHip / 24);
  const hasGirth = girthTerms.length > 0;
  const massDelta = hasGirth ? girthTerms.reduce((a, b) => a + b, 0) / girthTerms.length : 0;
  const hairProps = resolveHairProperties(hair, isMale);

  return {
    tall: clamp01(hasH ? (dH > 0 ? dH / 32 : 0) : (shapeParams.tall || 0)),
    short: clamp01(hasH ? (dH < 0 ? -dH / 32 : 0) : (shapeParams.short || 0)),
    heavy: clamp01(hasGirth ? (massDelta > 0 ? massDelta * 0.85 : 0) : (shapeParams.heavy || 0)),
    thin: clamp01(hasGirth ? (massDelta < 0 ? -massDelta * 0.85 : 0) : (shapeParams.thin || 0)),
    busty: clamp01(hasCh ? (dCh > 0 ? dCh / 22 : 0) : (shapeParams.busty || 0)),
    waist_thick: clamp01(hasW ? (dW > 0 ? dW / 24 : 0) : (shapeParams.waist_thick || 0)),
    waist_thin: clamp01(hasW ? (dW < 0 ? -dW / 18 : 0) : (shapeParams.waist_thin || 0)),
    hips_wide: clamp01(hasHip ? (dHip > 0 ? dHip / 24 : 0) : (shapeParams.hips_wide || 0)),
    hips_narrow: clamp01(hasHip ? (dHip < 0 ? -dHip / 20 : 0) : (shapeParams.hips_narrow || 0)),
    shoulders_wide: clamp01(hasSh ? (dSh > 0 ? dSh / 10 : 0) : (shapeParams.shoulders_wide || 0)),
    shoulders_narrow: clamp01(hasSh ? (dSh < 0 ? -dSh / 10 : 0) : (shapeParams.shoulders_narrow || 0)),
    arms_long: clamp01(hasArm ? (dArm > 0 ? dArm / 14 : 0) : (shapeParams.arms_long || 0)),
    arms_short: clamp01(hasArm ? (dArm < 0 ? -dArm / 14 : 0) : (shapeParams.arms_short || 0)),
    legs_long: clamp01(hasIns ? (dIns > 0 ? dIns / 16 : 0) : (shapeParams.legs_long || 0)),
    legs_short: clamp01(hasIns ? (dIns < 0 ? -dIns / 16 : 0) : (shapeParams.legs_short || 0)),
    ...hairProps.morphs,
  };
}

export function getFullAvatarAnatomy({
  height = 170,
  shoulders = 40,
  chest = 90,
  waist = 72,
  hip = 96,
  armLength = 60,
  inseam = 78,
  footLength = 24.5,
  gender = 'female'
} = {}) {
  const numH = Math.max(130, Math.min(215, Number(height) || 170));
  const numSh = Math.max(28, Math.min(58, Number(shoulders) || 40));
  const numCh = Math.max(65, Math.min(138, Number(chest) || 90));
  const numW = Math.max(54, Math.min(128, Number(waist) || 72));
  const numHip = Math.max(68, Math.min(148, Number(hip) || 96));
  const numArm = Math.max(42, Math.min(85, Number(armLength) || 60));
  const numIns = Math.max(52, Math.min(100, Number(inseam) || 78));
  const isMale = isMaleGender(gender);
  const _numFoot = Math.max(19, Math.min(33, Number(footLength) || (isMale ? 27.0 : 24.5)));
  void _numFoot;

  const X0 = 100;
  const viewBoxHeight = 450;
  const totalBodySvgHeight = 360 * (numH / 170.0);
  const yHeadTop = (viewBoxHeight - totalBodySvgHeight) / 2 + 10;
  const yFeet = yHeadTop + totalBodySvgHeight;

  const headHeight = totalBodySvgHeight * 0.130;
  const yChin = yHeadTop + headHeight;
  const neckHeight = totalBodySvgHeight * (isMale ? 0.044 : 0.046);
  const yShoulders = yChin + neckHeight;

  const inseamCalib = isMale ? (0.480 / (82.0 / 178.0)) : (0.4845 / (76.0 / 168.0));
  const inseamSvg = totalBodySvgHeight * (numIns / numH) * inseamCalib;
  const yAnkles = yFeet - totalBodySvgHeight * 0.052;
  const yCrotch = yFeet - inseamSvg;

  const torsoHeight = yCrotch - yShoulders;
  const yChest = yShoulders + torsoHeight * (isMale ? 0.34 : 0.30);
  const yWaist = yShoulders + torsoHeight * (isMale ? 0.55 : 0.51);
  const yHip = yShoulders + torsoHeight * 0.88;
  const yKnees = yCrotch + inseamSvg * 0.44;

  const armCalib = isMale ? (0.381 / (64.0 / 178.0)) : (0.399 / (58.0 / 168.0));
  const armSvg = totalBodySvgHeight * (numArm / numH) * armCalib;
  const yElbow = yShoulders + armSvg * 0.475;
  const yWrist = yShoulders + armSvg * 0.81;
  const yHandTip = yShoulders + armSvg;

  const morph = computeMorphInfluences({
    height: numH,
    shoulders: numSh,
    chest: numCh,
    waist: numW,
    hip: numHip,
    armLength: numArm,
    inseam: numIns,
    isMale,
  });

  const DIVISOR = 2.65;
  const wShoulders = isMale ? (numSh * 1.00) : (numSh * 0.99);
  const wChest = isMale
    ? Math.max(18.0, 0.1624 * numCh - 0.0057 * numW + 12.2882)
    : Math.max(16.0, 0.1619 * numCh + 0.0122 * numW + 10.5522);
  const wWaist = isMale
    ? Math.max(17.0, (numW / DIVISOR) * 0.985)
    : Math.max(15.0, (numW / DIVISOR) * 0.99);
  const wHip = isMale
    ? Math.max(20.0, 0.2949 * numHip - 0.0011 * numW + 4.6120)
    : Math.max(20.0, 0.3485 * numHip - 0.0164 * numW + 1.2047);
  const shScale = numSh / (isMale ? 44.0 : 38.0);
  const wNeck = (isMale ? 12.5 : 10.2) * Math.max(0.85, Math.min(1.22, shScale));

  const wOuterKnee = isMale
    ? (41.60 + 1.30 * morph.heavy - 1.25 * morph.thin + 1.20 * morph.hips_wide)
    : (40.81 + 1.00 * morph.heavy - 1.74 * morph.thin + 2.54 * morph.hips_wide - 1.59 * morph.hips_narrow);
  const wInnerKnee = isMale ? 15.8 : 16.5;
  const wOuterAnkle = isMale
    ? (38.20 + 0.42 * morph.heavy + 0.50 * morph.hips_wide)
    : (41.80 + 2.55 * morph.hips_wide - 1.59 * morph.hips_narrow);
  const wInnerAnkle = isMale ? 22.2 : 28.2;

  const wFootTip = isMale
    ? (42.50 + 0.35 * morph.heavy + 0.50 * morph.hips_wide)
    : (45.80 + 2.50 * morph.hips_wide - 1.55 * morph.hips_narrow);
  const wFootHeel = isMale ? 20.0 : 26.2;

  const wElbowOut = wShoulders + (isMale ? 13.4 : 11.6) + 2.5 * morph.heavy;
  const wElbowIn = wShoulders - (isMale ? 7.8 : 7.4);
  const wWristOut = wShoulders + (isMale ? 17.2 : 18.4) + 2.0 * morph.heavy;
  const wWristIn = wShoulders + (isMale ? 6.2 : 9.6);

  const shoulderYPercent = (yShoulders / viewBoxHeight) * 100;
  const shoulderWidthPercent = ((wShoulders * 4) / viewBoxHeight) * 100;

  return {
    X0,
    viewBoxHeight,
    isMale,
    yHeadTop,
    yChin,
    yShoulders,
    yChest,
    yWaist,
    yHip,
    yCrotch,
    yKnees,
    yAnkles,
    yFeet,
    yElbow,
    yWrist,
    yHandTip,
    wNeck,
    wShoulders,
    wChest,
    wWaist,
    wHip,
    wOuterKnee,
    wInnerKnee,
    wOuterAnkle,
    wInnerAnkle,
    wFootTip,
    wFootHeel,
    wElbowOut,
    wElbowIn,
    wWristOut,
    wWristIn,
    shoulderYPercent,
    shoulderWidthPercent
  };
}

export function getDefaultAvatarAnatomy(sex = 'female') {
  const isMale = isMaleGender(sex);
  if (isMale) {
    return getFullAvatarAnatomy({
      height: 178,
      shoulders: 44,
      chest: 98,
      waist: 82,
      hip: 96,
      armLength: 64,
      inseam: 82,
      footLength: 27.0,
      gender: 'male'
    });
  }
  return getFullAvatarAnatomy({
    height: 168,
    shoulders: 38,
    chest: 88,
    waist: 68,
    hip: 94,
    armLength: 58,
    inseam: 76,
    footLength: 24.5,
    gender: 'female'
  });
}

export function warpDefaultAvatarPoint(x0, y0, defaultAnatomy, liveAnatomy) {
  if (!defaultAnatomy || !liveAnatomy) {
    return { x: x0, y: y0, scaleX: 1, scaleY: 1 };
  }

  const Y0 = [
    0,
    defaultAnatomy.yChin,
    defaultAnatomy.yShoulders,
    defaultAnatomy.yChest,
    defaultAnatomy.yWaist,
    defaultAnatomy.yHip,
    defaultAnatomy.yCrotch,
    defaultAnatomy.yKnees,
    defaultAnatomy.yAnkles,
    defaultAnatomy.yFeet,
    450
  ];
  const YL = [
    0,
    liveAnatomy.yChin,
    liveAnatomy.yShoulders,
    liveAnatomy.yChest,
    liveAnatomy.yWaist,
    liveAnatomy.yHip,
    liveAnatomy.yCrotch,
    liveAnatomy.yKnees,
    liveAnatomy.yAnkles,
    liveAnatomy.yFeet,
    450
  ];

  const W0 = [
    defaultAnatomy.wNeck,
    defaultAnatomy.wNeck,
    defaultAnatomy.wShoulders,
    defaultAnatomy.wChest,
    defaultAnatomy.wWaist,
    defaultAnatomy.wHip,
    defaultAnatomy.wHip,
    defaultAnatomy.wOuterKnee,
    defaultAnatomy.wOuterAnkle,
    defaultAnatomy.wFootTip,
    defaultAnatomy.wFootTip
  ];
  const WL = [
    liveAnatomy.wNeck,
    liveAnatomy.wNeck,
    liveAnatomy.wShoulders,
    liveAnatomy.wChest,
    liveAnatomy.wWaist,
    liveAnatomy.wHip,
    liveAnatomy.wHip,
    liveAnatomy.wOuterKnee,
    liveAnatomy.wOuterAnkle,
    liveAnatomy.wFootTip,
    liveAnatomy.wFootTip
  ];

  const clampedY = Math.max(0, Math.min(450, Number(y0) || 0));
  let seg = 0;
  for (let i = 0; i < Y0.length - 1; i++) {
    if (clampedY >= Y0[i] && clampedY <= Y0[i + 1]) {
      seg = i;
      break;
    }
  }

  const span0 = Math.max(0.001, Y0[seg + 1] - Y0[seg]);
  const spanL = YL[seg + 1] - YL[seg];
  const t = Math.max(0, Math.min(1, (clampedY - Y0[seg]) / span0));

  const yLive = YL[seg] + t * spanL;
  const scaleY = spanL / span0;

  const r0 = WL[seg] / Math.max(1, W0[seg]);
  const r1 = WL[seg + 1] / Math.max(1, W0[seg + 1]);
  const scaleX = Math.max(0.68, Math.min(1.48, r0 + t * (r1 - r0)));

  const center0 = Number.isFinite(defaultAnatomy.X0) ? defaultAnatomy.X0 : 100;
  const centerLive =
    typeof liveAnatomy.centerXAtY === 'function'
      ? liveAnatomy.centerXAtY(yLive)
      : Number.isFinite(liveAnatomy.X0)
      ? liveAnatomy.X0
      : 100;
  const xLive = centerLive + (Number(x0) - center0) * scaleX;
  return { x: xLive, y: yLive, scaleX, scaleY, centerX: centerLive };
}

export function getAvatarGeometry({
  height = 170,
  shoulders = 40,
  gender = 'female'
} = {}) {
  const full = getFullAvatarAnatomy({ height, shoulders, gender });
  return {
    yShoulders: full.yShoulders,
    wShoulders: full.wShoulders,
    shoulderYPercent: full.shoulderYPercent,
    shoulderWidthPercent: full.shoulderWidthPercent,
    isMale: full.isMale
  };
}
