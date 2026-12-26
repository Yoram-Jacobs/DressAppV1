import {
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  labelForSubCategory,
} from '@dressapp/api-client';
import { resolveStageGarmentSlot } from '../garmentStageNormalizer';
import {
  FITTED_AVATAR_SLOTS,
  getTopTopography,
  getBottomTopography,
} from '../avatarViewer2DMath';
import { getGarmentAnatomicalEnvelope } from '../closetGarmentFitter';
import { classifyHeadwear2D } from '../headwearFitter2D';
import {
  createRealisticGarterGeometry,
  createRealisticSocksGeometry,
  createRealisticTopGeometry,
  createRealisticBottomGeometry,
  createRealisticHeadwearGeometry,
} from '../garmentBuilder3D';
import { getDefaultAvatarAnatomy } from '../../components/DynamicAvatar';

describe("Missing women's apparel: taxonomy, 2D routing & 3D rendering", () => {
  test('taxonomy classifies intimates, garters, legwear, bottoms, footwear & women hats distinctly', () => {
    expect(canonicalSubCategoryKey('Bralette')).toBe('bralettes');
    expect(canonicalSubCategoryKey('Crop Top')).toBe('crop_tops');
    expect(canonicalSubCategoryKey('Corset')).toBe('corsets_and_bustiers');
    expect(canonicalSubCategoryKey('Camisole')).toBe('camisoles');
    expect(canonicalSubCategoryKey('Tube Top')).toBe('tube_tops');
    expect(canonicalSubCategoryKey('Bodysuit')).toBe('bodysuits');
    expect(canonicalSubCategoryKey('Garter Belt')).toBe('garter_belts');
    expect(canonicalSubCategoryKey('Thigh Garter')).toBe('garter_belts');
    expect(canonicalSubCategoryKey('Stockings')).toBe('stockings');
    expect(canonicalSubCategoryKey('Fishnet Tights')).toBe('fishnet_tights');
    expect(canonicalSubCategoryKey('Leg Warmers')).toBe('leg_warmers');
    expect(canonicalSubCategoryKey('Skort')).toBe('skorts');
    expect(canonicalSubCategoryKey('Culottes')).toBe('culottes');
    expect(canonicalSubCategoryKey('Palazzo Pants')).toBe('palazzo_pants');
    expect(canonicalSubCategoryKey('Biker Shorts')).toBe('biker_shorts');
    expect(canonicalSubCategoryKey('Fascinator')).toBe('fascinators');
    expect(canonicalSubCategoryKey('Pillbox Hat')).toBe('pillbox_hats');
    expect(canonicalSubCategoryKey('Cloche Hat')).toBe('cloche_hats');
    expect(canonicalSubCategoryKey('Boater Hat')).toBe('boater_hats');
    expect(canonicalSubCategoryKey('Sun Hat')).toBe('sun_hats');
    expect(canonicalSubCategoryKey('Sun Visor')).toBe('visors');
    expect(canonicalSubCategoryKey('Bucket Hat')).toBe('bucket_hats');
    expect(canonicalSubCategoryKey('Ballet Flats')).toBe('ballet_flats');
    expect(canonicalSubCategoryKey('Mary Janes')).toBe('mary_janes');
    expect(canonicalSubCategoryKey('Mules')).toBe('mules');
    expect(canonicalSubCategoryKey('Slingbacks')).toBe('slingbacks');
    expect(canonicalSubCategoryKey('Wedges')).toBe('wedges');
    expect(canonicalSubCategoryKey('Espadrilles')).toBe('espadrilles');

    expect(canonicalCategoryForSubCategory('Bralette')).toBe('Base Layer');
    expect(canonicalCategoryForSubCategory('Crop Top')).toBe('Base Layer');
    expect(canonicalCategoryForSubCategory('Garter Belt')).toBe('Accessories');
    expect(canonicalCategoryForSubCategory('Lingerie')).toBe('Underwear');
    expect(canonicalCategoryForSubCategory('Skort')).toBe('Bottom');
    expect(canonicalCategoryForSubCategory('Fascinator')).toBe('Accessories');
    expect(canonicalCategoryForSubCategory('Ballet Flats')).toBe('Footwear');

    const mockT = (k, opts) => opts?.defaultValue || k;
    expect(labelForSubCategory('garter_belts', mockT)).toBe('Garter Belts');
    expect(labelForSubCategory('fascinators', mockT)).toBe('Fascinators');
    expect(labelForSubCategory('bralettes', mockT)).toBe('Bralettes');
  });

  test('2D stage routing distinguishes garter belts, legwear & women hats without collisions', () => {
    expect(FITTED_AVATAR_SLOTS.has('garter')).toBe(true);
    expect(FITTED_AVATAR_SLOTS.has('socks')).toBe(true);

    expect(resolveStageGarmentSlot('accessory', { name: 'Black Lace Garter Belt', category: 'Accessories' })).toBe('garter');
    expect(resolveStageGarmentSlot('belt', { name: 'Bridal Garter Belt', category: 'Accessories' })).toBe('garter');
    expect(resolveStageGarmentSlot('accessory', { name: 'Sheer Thigh-High Stockings', category: 'Accessories' })).toBe('socks');
    expect(resolveStageGarmentSlot('accessory', { name: 'Ribbed Leg Warmers', category: 'Accessories' })).toBe('socks');
    expect(resolveStageGarmentSlot('accessory', { name: 'Feather Fascinator', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: '1920s Cloche Hat', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: 'Wool Pillbox Hat', category: 'Accessories' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { name: 'Floppy Straw Sun Hat', category: 'Accessories' })).toBe('headwear');

    expect(getTopTopography({ name: 'Lace Bralette' }).classes).toContain('h-[18%]');
    expect(getBottomTopography({ name: 'Pleated Skort' }).classes).toContain('h-[20%]');
    expect(getBottomTopography({ name: 'Wide Palazzo Pants' }).classes).toContain('h-[55%]');
  });

  test('2D anatomical envelopes cover bralette, crop top, garter belt, thigh garter, stockings & leg warmers', () => {
    const g = getDefaultAvatarAnatomy('female');

    const braletteEnv = getGarmentAnatomicalEnvelope({ title: 'Black Lace Bralette' }, 'top', 'female');
    const cropEnv = getGarmentAnatomicalEnvelope({ title: 'White Crop Top' }, 'top', 'female');
    const garterBeltEnv = getGarmentAnatomicalEnvelope({ title: 'Black Garter Belt' }, 'garter', 'female');
    const thighGarterEnv = getGarmentAnatomicalEnvelope({ title: 'Bridal Thigh Garter' }, 'garter', 'female');
    const stockingsEnv = getGarmentAnatomicalEnvelope({ title: 'Sheer Stockings' }, 'socks', 'female');
    const warmersEnv = getGarmentAnatomicalEnvelope({ title: 'Knit Leg Warmers' }, 'socks', 'female');

    expect(braletteEnv.yBot0).toBeLessThan(cropEnv.yBot0);
    expect(cropEnv.yBot0).toBeLessThan(g.yWaist);
    expect(garterBeltEnv.yTop0).toBeLessThan(thighGarterEnv.yTop0);
    expect(stockingsEnv.yTop0).toBeLessThan(warmersEnv.yTop0);
    expect(warmersEnv.yBot0).toBeLessThan(stockingsEnv.yBot0);
  });

  test('classifyHeadwear2D accurately separates all 7 women hat styles', () => {
    expect(classifyHeadwear2D('Burgundy Feather Fascinator')).toBe('fascinator');
    expect(classifyHeadwear2D('Black Wool Pillbox Hat')).toBe('pillbox');
    expect(classifyHeadwear2D('1920s Felt Cloche Hat')).toBe('cloche');
    expect(classifyHeadwear2D('Straw Boater Hat')).toBe('boater');
    expect(classifyHeadwear2D('Floppy Wide-Brim Sun Hat')).toBe('sun_hat');
    expect(classifyHeadwear2D('White Tennis Sun Visor')).toBe('visor');
    expect(classifyHeadwear2D('Canvas Bucket Hat')).toBe('bucket');
  });

  test('3D createRealisticGarterGeometry & createRealisticSocksGeometry build distinct valid meshes', () => {
    const garterBelt = createRealisticGarterGeometry({
      isMale: false,
      garmentText: 'Black Lace Garter Belt with 4 straps',
    });
    expect(garterBelt.userData.archetype).toBe('garter_belt');
    expect(garterBelt.attributes.position.count).toBeGreaterThan(200);
    expect(garterBelt.boundingBox.max.y).toBeGreaterThan(0.98);
    expect(garterBelt.boundingBox.min.y).toBeLessThan(0.75);

    const thighGarter = createRealisticGarterGeometry({
      isMale: false,
      garmentText: 'White Bridal Thigh Garter',
    });
    expect(thighGarter.userData.archetype).toBe('thigh_garter');
    expect(thighGarter.boundingBox.max.y).toBeLessThan(0.76);
    expect(thighGarter.boundingBox.min.y).toBeGreaterThan(0.65);

    const stockings = createRealisticSocksGeometry({
      isMale: false,
      subtype: 'stockings',
      garmentText: 'Black Thigh-High Stockings',
    });
    const legWarmers = createRealisticSocksGeometry({
      isMale: false,
      subtype: 'leg_warmers',
      garmentText: 'Ribbed Knit Leg Warmers',
    });
    expect(stockings.userData.subtype).toBe('stockings');
    expect(stockings.boundingBox.max.y).toBeGreaterThan(0.68);
    expect(legWarmers.userData.subtype).toBe('leg_warmers');
    expect(legWarmers.boundingBox.min.y).toBeGreaterThan(0.06); // open-foot tube!
  });

  test('3D tops & bottoms build cropped bralette/crop top and wide palazzo/culottes', () => {
    const bralette = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'Black Lace Bralette',
      hasSleeves: false,
      sleeveFactor: 0,
    });
    const cropTop = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'White Cotton Crop Top',
    });
    const tee = createRealisticTopGeometry({
      isMale: false,
      garmentText: 'Classic T-Shirt',
    });
    expect(bralette.userData.yBottom).toBeGreaterThan(cropTop.userData.yBottom);
    expect(cropTop.userData.yBottom).toBeGreaterThan(tee.userData.yBottom);

    const palazzo = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      garmentText: 'Wide Palazzo Pants',
      yHem: 0.08,
    });
    const biker = createRealisticBottomGeometry({
      isMale: false,
      isSkirt: false,
      isShorts: true,
      garmentText: 'Black Biker Shorts',
      yHem: 0.62,
    });
    expect(palazzo.userData.silhouetteShape).toBe('wide');
    expect(biker.userData.silhouetteShape).toBe('slim');
  });

  test('3D createRealisticHeadwearGeometry builds distinct geometry for all 7 women hat styles', () => {
    const sunHat = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Floppy Wide-Brim Straw Sun Hat' });
    const pillbox = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Red Wool Pillbox Hat' });
    const fascinator = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Burgundy Feather Fascinator' });
    const cloche = createRealisticHeadwearGeometry({ isMale: false, garmentText: '1920s Felt Cloche Hat' });
    const boater = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Classic Straw Boater Hat' });
    const visor = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'White Tennis Sun Visor' });
    const bucket = createRealisticHeadwearGeometry({ isMale: false, garmentText: 'Cotton Bucket Hat' });

    expect(sunHat.userData.hatKind).toBe('sun_hat');
    expect(pillbox.userData.hatKind).toBe('pillbox');
    expect(fascinator.userData.hatKind).toBe('fascinator');
    expect(cloche.userData.hatKind).toBe('cloche');
    expect(boater.userData.hatKind).toBe('boater');
    expect(visor.userData.hatKind).toBe('visor');
    expect(bucket.userData.hatKind).toBe('bucket');

    const width = (geo) => geo.boundingBox.max.x - geo.boundingBox.min.x;
    expect(width(sunHat)).toBeGreaterThan(width(boater));
    expect(width(boater)).toBeGreaterThan(width(bucket));
    expect(width(bucket)).toBeGreaterThan(width(pillbox));
    // Fascinator perches asymmetrically on the right crown (+X)
    expect(fascinator.boundingBox.max.x).toBeGreaterThan(Math.abs(fascinator.boundingBox.min.x));
    // Open-top visor is low-height (no crown dome covering hair)
    expect(visor.boundingBox.max.y - visor.boundingBox.min.y).toBeLessThan(0.08);
  });
});
