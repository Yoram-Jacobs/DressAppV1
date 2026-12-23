import { SUBCATEGORY_OPTIONS } from '../taxonomy';
import {
  resolveGarmentSlot,
  resolveGarmentMetadataText,
  detectGarmentArchetypeSubtype,
  detectSleeveStyle,
  resolveEffectiveSleeveFactor,
} from '../garmentClassifier';
import {
  resolveShellFit,
  createAnatomicalAccessoryGeometry,
} from '../anatomicalGarmentGeometry';
import { extractApparelSilhouetteProfile } from '../garmentLengthProfile';
import {
  createRealisticTopGeometry,
  createRealisticBottomGeometry,
  createRealisticDressGeometry,
  createRealisticJumpsuitGeometry,
  createRealisticSwimwearGeometry,
  createRealisticCapeGeometry,
  createRealisticSocksGeometry,
} from '../garmentBuilder3D';
import {
  resolveNormalizedFootwearSpec,
  createRealisticFootwearGeometry,
} from '../footwearFitting';

const JUMPSUIT_SUBTYPES = new Set(['jumpsuit', 'romper', 'overalls']);
const CAPE_SUBTYPES = new Set(['cape', 'poncho', 'shawl']);
const SWIMWEAR_SUBTYPES = new Set(['swimsuit', 'bikini', 'bodysuit']);
const SOCKS_SUBTYPES = new Set(['socks', 'tights']);

function makeFlatLayShortSleevePoloMask(nx = 64, ny = 64) {
  const runsByRow = [];
  for (let j = 0; j < ny; j++) {
    const v = j / (ny - 1);
    if (v < 0.04 || v > 0.96) {
      runsByRow.push([]);
      continue;
    }
    if (v < 0.11) {
      runsByRow.push([[Math.round(0.38 * nx), Math.round(0.62 * nx)]]);
    } else if (v < 0.44) {
      const t = (v - 0.11) / 0.33;
      const wingOut = Math.round((0.12 + 0.28 * Math.min(1, t * 1.1)) * nx);
      if (t > 0.55) {
        const trunkL = Math.round(0.26 * nx);
        const trunkR = Math.round(0.74 * nx);
        const slvL0 = Math.max(2, trunkL - wingOut);
        const slvL1 = trunkL - 3;
        const slvR0 = trunkR + 3;
        const slvR1 = Math.min(nx - 3, trunkR + wingOut);
        runsByRow.push([[slvL0, slvL1], [trunkL, trunkR], [slvR0, slvR1]]);
      } else {
        const l = Math.max(2, Math.round(0.26 * nx) - wingOut);
        const r = Math.min(nx - 3, Math.round(0.74 * nx) + wingOut);
        runsByRow.push([[l, r]]);
      }
    } else {
      runsByRow.push([[Math.round(0.26 * nx), Math.round(0.74 * nx)]]);
    }
  }
  return { nx, ny, runsByRow };
}

function assertValidGeometry(geo, label) {
  expect(geo, `${label} geometry should not be null`).toBeTruthy();
  const pos = geo.attributes?.position;
  expect(pos && pos.count >= 3, `${label} geometry should have vertices`).toBe(true);
  let minY = Infinity;
  let maxY = -Infinity;
  let maxAbsX = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      throw new Error(`${label} contains NaN/Infinity vertex at index ${i}`);
    }
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (Math.abs(x) > maxAbsX) maxAbsX = Math.abs(x);
  }
  return { count: pos.count, minY, maxY, maxAbsX };
}

describe('3D Try-On Short-Sleeve Polo & Full Taxonomy Integrity', () => {
  test('Classic Black Polo Shirt stays short-sleeve even with a wide flat-lay short-sleeve mask', () => {
    const shellMask = makeFlatLayShortSleevePoloMask(64, 64);
    const garment = {
      title: 'Classic Black Polo Shirt',
      category: 'Base Layer',
      sub_category: 'Polo',
      role: 'base_layer',
    };
    const garmentText = resolveGarmentMetadataText(garment);
    const rawSlot = resolveGarmentSlot(garment);
    expect(rawSlot).toBe('top');

    for (const aspect of [0.85, 1.0, 1.15, 1.3]) {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot, aspect, garment });
      expect(sleeveStyle.type).toBe('short');
      expect(sleeveStyle.factor).toBeLessThanOrEqual(0.52);
      expect(sleeveStyle.source).toBe('explicit');

      const profile = extractApparelSilhouetteProfile({
        shellMask,
        aspect,
        rawSlot,
        isSkirt: false,
        garment,
        garmentText,
      });
      const effFactor = resolveEffectiveSleeveFactor({
        sleeveStyle,
        sleeveFromMask: profile?.sleeveFromMask,
      });
      expect(effFactor).toBe(0.5);

      const geo = createRealisticTopGeometry({
        isMale: true,
        isOuterwear: false,
        hasSleeves: true,
        sleeveFactor: effFactor,
        garmentText,
        garment,
        shellMask,
        aspect,
        silhouetteProfile: profile,
      });
      const stats = assertValidGeometry(geo, `Polo aspect=${aspect}`);
      expect(stats.maxAbsX).toBeLessThan(0.39);
      // Even if a caller accidentally passes an inflated sleeveFactor=1.0, builder caps explicit polo
      const guardedGeo = createRealisticTopGeometry({
        isMale: true,
        isOuterwear: false,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garmentText,
        garment,
        shellMask,
        aspect,
        silhouetteProfile: profile,
      });
      const guardedStats = assertValidGeometry(guardedGeo, `Polo guarded aspect=${aspect}`);
      expect(guardedStats.maxAbsX).toBeLessThan(0.39);
      // Compare against explicit long-sleeve polo: short sleeves must be significantly narrower than wrist-length (>= 0.45m)
      const longGeo = createRealisticTopGeometry({
        isMale: true,
        isOuterwear: false,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garmentText: 'Long Sleeve Black Polo Shirt Polo Base Layer',
        garment: { title: 'Long Sleeve Black Polo Shirt', category: 'Base Layer', sub_category: 'Polo' },
        shellMask,
        aspect,
        silhouetteProfile: profile,
      });
      const longStats = assertValidGeometry(longGeo, `Long polo aspect=${aspect}`);
      expect(stats.maxAbsX).toBeLessThan(longStats.maxAbsX - 0.08);
      expect(guardedStats.maxAbsX).toBeLessThan(longStats.maxAbsX - 0.08);
    }
  });

  test('Long-sleeve polo respects explicit long-sleeve declaration', () => {
    const garment = {
      title: 'Long Sleeve Black Polo Shirt',
      category: 'Base Layer',
      sub_category: 'Polo',
    };
    const garmentText = resolveGarmentMetadataText(garment);
    const sleeve = detectSleeveStyle({ garmentText, rawSlot: 'top', aspect: 1.0, garment });
    expect(sleeve.type).toBe('long');
    expect(sleeve.factor).toBe(1.0);
    expect(resolveEffectiveSleeveFactor({ sleeveStyle: sleeve })).toBe(1.0);
  });

  test('Every category and subcategory routes to the expected 3D slot, archetype, sleeves, bounds, and valid geometry', () => {
    const expectedSlots = {
      'Base Layer': () => 'top',
      'Mid Layer': () => 'outerwear',
      'Outer Layer / Shell': () => 'outerwear',
      Top: () => 'top',
      Outerwear: () => 'outerwear',
      Bottom: () => 'bottom',
      'Full Body': () => 'dress',
      Footwear: () => 'shoes',
      Accessories: (sub) => {
        if (['Hat', 'Kippah', 'Keffiyeh', 'Turban', 'Hijab', 'Mitpachat', 'Shtreimel', 'Tarboush'].includes(sub)) return 'headwear';
        if (['Bag', 'Wallet'].includes(sub)) return 'bag';
        if (sub === 'Belt') return 'belt';
        if (['Scarf', 'Tie'].includes(sub)) return 'necktie';
        if (sub === 'Sunglasses') return 'glasses';
        if (sub === 'Watch') return 'watch';
        if (sub === 'Gloves') return 'gloves';
        return 'accessory';
      },
    };

    const expectedFootwearKinds = {
      Sneakers: 'sneaker',
      Boots: 'boot',
      Loafers: 'loafer',
      Sandals: 'sandal',
      Heels: 'heel',
      Flats: 'flat',
      Oxfords: 'loafer',
      Slippers: 'flat',
      Espadrilles: 'loafer',
    };

    for (const [cat, subs] of Object.entries(SUBCATEGORY_OPTIONS)) {
      for (const sub of subs) {
        const label = `${cat} -> ${sub}`;
        const garment = { title: `Classic ${sub}`, category: cat, sub_category: sub };
        const garmentText = resolveGarmentMetadataText(garment);
        const rawSlot = resolveGarmentSlot(garment);
        const arch = detectGarmentArchetypeSubtype({ garmentText, rawSlot, garment });
        const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot, aspect: 1.0, garment });

        expect(rawSlot, `${label} slot`).toBe(expectedSlots[cat](sub));

        // Full Body must NEVER be hijacked into bodysuit swimwear
        if (cat === 'Full Body') {
          expect(arch, `${label} must not be bodysuit`).not.toBe('bodysuit');
          if (sub === 'Overall') expect(arch, label).toBe('overalls');
          if (sub === 'Jumpsuit' || sub === 'Suit') expect(arch, label).toBe('jumpsuit');
          if (sub === 'Romper') expect(arch, label).toBe('romper');
        }

        // Accessories -> Jewelry must route to necklace archetype (not belt fallback)
        if (cat === 'Accessories' && sub === 'Jewelry') {
          expect(arch, label).toBe('necklace');
        }

        // Expected sleeve checks
        if (sub === 'Tank Top' || sub === 'Vest') {
          expect(sleeveStyle.type, `${label} sleeve`).toBe('sleeveless');
          expect(sleeveStyle.factor, `${label} factor`).toBe(0);
        }
        if (sub === 'Polo' || sub === 'T-Shirt') {
          expect(sleeveStyle.type, `${label} sleeve`).toBe('short');
          expect(sleeveStyle.factor, `${label} factor`).toBeLessThanOrEqual(0.52);
        }
        if (['Knitwear', 'Sweater', 'Hoodie', 'Cardigan', 'Jacket', 'Coat', 'Blazer', 'Trench', 'Parka', 'Windbreaker', 'Puffer', 'Bomber'].includes(sub)) {
          expect(sleeveStyle.type, `${label} sleeve`).toBe('long');
          expect(sleeveStyle.factor, `${label} factor`).toBe(1.0);
        }
        if (cat === 'Full Body' && sub === 'Suit') {
          expect(sleeveStyle.type, `${label} sleeve`).toBe('long');
        }

        // Footwear kind checks
        if (cat === 'Footwear') {
          const fwSpec = resolveNormalizedFootwearSpec(garment, { garmentText });
          expect(fwSpec.kind, `${label} footwear kind`).toBe(expectedFootwearKinds[sub]);
        }

        // Verify both male and female geometry builds without errors/NaNs and within valid Y-bounds
        for (const isMale of [true, false]) {
          const genderLabel = `${label} (${isMale ? 'M' : 'F'})`;
          const shellFit = resolveShellFit({
            rawSlot,
            garmentText,
            isMale,
            hasOuterwear: false,
            hasBottom: false,
            garment,
            aspect: 1.0,
            shellMask: null,
          });

          if (cat === 'Top' || cat === 'Base Layer') {
            if (sub === 'Crop Top') {
              expect(shellFit.yBottom, genderLabel).toBeGreaterThan(isMale ? 1.08 : 1.05);
            } else if (sub === 'T-Shirt' || sub === 'Polo') {
              expect(shellFit.yBottom, genderLabel).toBeGreaterThanOrEqual(isMale ? 0.90 : 0.86);
              expect(shellFit.yBottom, genderLabel).toBeLessThanOrEqual(isMale ? 1.02 : 0.98);
            }
          }
          if (cat === 'Bottom') {
            if (['Dhoti', 'Salwar', 'Jeans', 'Trousers', 'Pants', 'Leggings', 'Sweatpants', 'Cargo Pants'].includes(sub)) {
              expect(shellFit.yBottom, `${genderLabel} full length`).toBeLessThanOrEqual(0.15);
            } else if (sub === 'Shorts') {
              expect(shellFit.yBottom, `${genderLabel} shorts`).toBeGreaterThan(0.45);
            } else if (sub === 'Skirt') {
              expect(shellFit.isSkirt, `${genderLabel} skirt`).toBe(true);
            }
          }

          let geo = null;
          if (SOCKS_SUBTYPES.has(arch) && ['accessory', 'bottom'].includes(rawSlot)) {
            geo = createRealisticSocksGeometry({ isMale, subtype: arch, garmentText, garment });
          } else if (CAPE_SUBTYPES.has(arch) && ['outerwear', 'necktie', 'accessory', 'top', 'dress'].includes(rawSlot)) {
            geo = createRealisticCapeGeometry({ isMale, subtype: arch, yTop: shellFit?.yTop, yBottom: shellFit?.yBottom, garmentText, garment });
          } else if (JUMPSUIT_SUBTYPES.has(arch) && ['dress', 'outerwear', 'bottom', 'accessory'].includes(rawSlot)) {
            geo = createRealisticJumpsuitGeometry({ isMale, subtype: arch, hasSleeves: sleeveStyle.factor > 0.05 && arch !== 'overalls', sleeveFactor: sleeveStyle.factor, garmentText, garment });
          } else if (SWIMWEAR_SUBTYPES.has(arch) && rawSlot === 'dress') {
            geo = createRealisticSwimwearGeometry({ isMale, subtype: arch, hasSleeves: sleeveStyle.factor >= 0.45 && arch !== 'bikini', sleeveFactor: sleeveStyle.factor, garmentText, garment });
          } else if (rawSlot === 'top' || rawSlot === 'outerwear') {
            geo = createRealisticTopGeometry({
              isMale,
              isOuterwear: rawSlot === 'outerwear',
              hasSleeves: sleeveStyle.type !== 'sleeveless',
              sleeveFactor: resolveEffectiveSleeveFactor({ sleeveStyle }),
              yTop: shellFit?.yTop,
              yBottom: shellFit?.yBottom,
              garmentText,
              garment,
            });
          } else if (rawSlot === 'dress') {
            geo = createRealisticDressGeometry({
              isMale,
              hasSleeves: sleeveStyle.factor >= 0.45,
              sleeveFactor: resolveEffectiveSleeveFactor({ sleeveStyle }),
              yTop: shellFit?.yTop,
              yBottom: shellFit?.yBottom,
              garmentText,
              garment,
            });
          } else if (rawSlot === 'bottom') {
            geo = createRealisticBottomGeometry({
              isMale,
              isSkirt: Boolean(shellFit?.isSkirt),
              yTop: shellFit?.yTop,
              yBottom: shellFit?.yBottom,
              garmentText,
              garment,
            });
          } else if (rawSlot === 'shoes') {
            const footwearSpec = resolveNormalizedFootwearSpec(garment, { garmentText });
            geo = createRealisticFootwearGeometry({ isMale, footwearSpec, garmentText, garment });
          } else {
            geo = createAnatomicalAccessoryGeometry(rawSlot, {
              isMale,
              garmentText,
              garment,
              subtype: arch === 'necklace' ? 'necklace' : undefined,
            });
          }

          const stats = assertValidGeometry(geo, genderLabel);
          if (rawSlot === 'headwear') {
            expect(stats.maxY, `${genderLabel} headwear maxY`).toBeGreaterThanOrEqual(isMale ? 1.65 : 1.55);
          }
          if (rawSlot === 'shoes') {
            expect(stats.maxY, `${genderLabel} footwear maxY`).toBeLessThanOrEqual(0.65);
          }
        }
      }
    }
  });
});
