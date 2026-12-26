/**
 * Shared anthropometric linked-measurements helper for Web and Mobile.
 *
 * Propagates realistic, damped, single-pass proportional updates when a user
 * finishes editing a single body measurement (e.g. Chest/Bust <-> Shoulders,
 * Waist <-> Hips, Inseam <-> Outseam, Foot Length -> Shoe Size, Height ->
 * Sleeve/Inseam/Outseam) so editing one field keeps related dimensions in sync
 * without feedback loops.
 */

const CM_PER_IN = 2.54;

const BOUNDS_CM = {
  height: [130, 220],
  shoulders: [28, 60],
  chest: [65, 145],
  waist: [52, 140],
  hip: [70, 155],
  sleeve: [44, 80],
  inseam: [52, 108],
  outseam: [75, 138],
  foot_length: [19, 34],
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function toCm(raw, unit) {
  const n = parseFloat(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return unit === 'in' ? n * CM_PER_IN : n;
}

function fromCm(cm, unit) {
  const val = unit === 'in' ? cm / CM_PER_IN : cm;
  return Math.round(val * 10) / 10;
}

function clampFieldCm(field, val) {
  const b = BOUNDS_CM[field];
  return b ? clamp(val, b[0], b[1]) : Math.round(val * 10) / 10;
}

/**
 * Derive standard garment/shoe sizes from metric (cm) measurements.
 * @param {{ chestCm?: number|null, waistCm?: number|null, hipCm?: number|null, footCm?: number|null }} dims
 * @param {'male'|'female'|string} sex
 * @returns {Record<string, string>}
 */
export function deriveStandardSizes({ chestCm, waistCm, footCm }, sex = 'female') {
  const isMale = String(sex || '').toLowerCase() === 'male';
  const sizes = {};

  if (Number.isFinite(chestCm) && chestCm > 0) {
    let shirtSize = 'XL';
    if (chestCm < 82) shirtSize = 'XXS';
    else if (chestCm < 88) shirtSize = 'XS';
    else if (chestCm < 94) shirtSize = 'S';
    else if (chestCm < 102) shirtSize = 'M';
    else if (chestCm < 110) shirtSize = 'L';
    else if (chestCm < 118) shirtSize = 'XL';
    else if (chestCm < 126) shirtSize = '2XL';
    else shirtSize = '3XL';
    sizes.shirt_size = shirtSize;
    if (!isMale) {
      const usMap = { XXS: '0', XS: '2', S: '4', M: '6–8', L: '10–12', XL: '14', '2XL': '16', '3XL': '18' };
      sizes.dress_size = `${usMap[shirtSize] || '6'} / ${shirtSize}`;
    }
  }

  if (Number.isFinite(waistCm) && waistCm > 0) {
    if (isMale) {
      const wIn = Math.round(waistCm / CM_PER_IN);
      sizes.pants_size = String(clamp(wIn, 26, 46));
    } else {
      const wIn = Math.round(waistCm / CM_PER_IN);
      sizes.pants_size = String(clamp(wIn, 22, 42));
    }
  }

  if (Number.isFinite(footCm) && footCm > 0) {
    const us = Math.round(((footCm - (isMale ? 18.5 : 17.5)) * 1.2 + 5) * 2) / 2;
    sizes.shoe_size = `US ${clamp(us, 4, 15)}`;
  }

  return sizes;
}

/**
 * Compute linked proportional adjustments after a single field changes.
 * Runs a single pass (no recursive feedback loops) and returns a patch in `unit`.
 *
 * @param {object} args
 * @param {string} args.field - Changed field ('chest'|'shoulders'|'waist'|'hip'|'inseam'|'outseam'|'height'|'foot_length')
 * @param {number|string} args.prevValue - Value before edit (in `unit`)
 * @param {number|string} args.newValue - Committed value after edit (in `unit`)
 * @param {Record<string, number|string|undefined>} args.current - Current measurement map (in `unit`)
 * @param {'male'|'female'|string} [args.sex='female']
 * @param {'cm'|'in'} [args.unit='cm']
 * @returns {{ patch: Record<string, number|string>, updatedFields: string[] }}
 */
export function propagateLinkedMeasurements({
  field,
  prevValue,
  newValue,
  current = {},
  sex = 'female',
  unit = 'cm',
}) {
  const patch = {};
  const updatedFields = [];

  const nextCm = toCm(newValue, unit);
  const prevCm = toCm(prevValue, unit);
  if (!nextCm || !prevCm || Math.abs(nextCm - prevCm) < 0.2) {
    return { patch, updatedFields };
  }

  const relDelta = (nextCm - prevCm) / prevCm;
  const absDelta = nextCm - prevCm;

  const setScaled = (target, elasticity) => {
    const curCm = toCm(current[target], unit);
    if (!curCm) return;
    const raw = curCm * (1 + relDelta * elasticity);
    const clamped = clampFieldCm(target, raw);
    const converted = fromCm(clamped, unit);
    if (Math.abs(converted - Number(current[target])) >= 0.1) {
      patch[target] = converted;
      updatedFields.push(target);
    }
  };

  const setDelta = (target, factor = 1) => {
    const curCm = toCm(current[target], unit);
    if (!curCm) return;
    const clamped = clampFieldCm(target, curCm + absDelta * factor);
    const converted = fromCm(clamped, unit);
    if (Math.abs(converted - Number(current[target])) >= 0.1) {
      patch[target] = converted;
      updatedFields.push(target);
    }
  };

  let nextChestCm = toCm(current.chest, unit);
  let nextWaistCm = toCm(current.waist, unit);
  let nextFootCm = toCm(current.foot_length, unit);

  switch (field) {
    case 'chest':
      nextChestCm = nextCm;
      // Soft damped coupling: torso girth moves faster than shoulder bone width
      setScaled('shoulders', 0.38);
      break;
    case 'shoulders':
      setScaled('chest', 0.65);
      if (patch.chest !== undefined) nextChestCm = toCm(patch.chest, unit);
      break;
    case 'waist':
      nextWaistCm = nextCm;
      setScaled('hip', 0.55);
      setScaled('chest', 0.35);
      if (patch.chest !== undefined) nextChestCm = toCm(patch.chest, unit);
      break;
    case 'hip':
      setScaled('waist', 0.55);
      if (patch.waist !== undefined) nextWaistCm = toCm(patch.waist, unit);
      break;
    case 'inseam':
      // 1:1 delta preserves rise between crotch and waist
      setDelta('outseam', 1.0);
      break;
    case 'outseam':
      setDelta('inseam', 1.0);
      break;
    case 'height':
      setScaled('sleeve', 0.9);
      setScaled('inseam', 0.95);
      setScaled('outseam', 0.95);
      break;
    case 'foot_length':
      nextFootCm = nextCm;
      break;
    default:
      break;
  }

  // Keep garment/shoe size labels synced with the changed dimension(s)
  const sizeInput = {};
  if (field === 'chest' || patch.chest !== undefined) sizeInput.chestCm = nextChestCm;
  if (field === 'waist' || patch.waist !== undefined) sizeInput.waistCm = nextWaistCm;
  if (field === 'foot_length') sizeInput.footCm = nextFootCm;

  if (Object.keys(sizeInput).length > 0) {
    const derived = deriveStandardSizes(sizeInput, sex);
    Object.entries(derived).forEach(([k, v]) => {
      if (v && String(current[k] || '') !== String(v)) {
        patch[k] = v;
        updatedFields.push(k);
      }
    });
  }

  return { patch, updatedFields };
}
