import {
  AVAILABLE_TEMPLATES,
  CANONICAL_TEMPLATE_MAP,
  getTemplateGlbUrl,
  resolveGarmentArchetype,
  resolveGarmentTemplate,
} from '../garmentTemplates';

describe('Canonical 3D Garment & Accessory Parametric Router', () => {
  it('retires all static Blender GLB URLs so every slot routes cleanly to parametric 3D builders', () => {
    expect(AVAILABLE_TEMPLATES.length).toBeGreaterThanOrEqual(19);
    expect(CANONICAL_TEMPLATE_MAP.tshirt).toBe('top_tshirt');
    expect(getTemplateGlbUrl('trench_coat')).toBeNull();
    expect(getTemplateGlbUrl('tshirt', true)).toBeNull();
    expect(getTemplateGlbUrl('pants', false)).toBeNull();

    const fs = require('fs');
    const path = require('path');
    expect(fs.existsSync(path.resolve(__dirname, '../../../public/models/templates'))).toBe(false);
  });

  it('resolves archetypes in metadata while returning null from resolveGarmentTemplate across all clothing, footwear, and accessories', () => {
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Classic Trench Coat' })).toBe('trench_coat');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Wool Cardigan' })).toBe('cardigan');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Tailored Blazer Suit' })).toBe('jacket_blazer');
    expect(resolveGarmentArchetype({ rawSlot: 'outerwear', garmentText: 'Silk Kaftan Dress' })).toBe('kaftan');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'חולצת קורסט קטיפה בורדו' })).toBe('corset');
    expect(resolveGarmentArchetype({ rawSlot: 'top', garmentText: 'Fleece Pullover Hoodie' })).toBe('hoodie');
    expect(resolveGarmentArchetype({ rawSlot: 'headwear', garmentText: 'Straw Fedora Sun Hat' })).toBe('accessory_hat');

    for (const [rawSlot, garmentText] of [
      ['top', 'חולצת קורסט קטיפה בורדו'],
      ['top', 'Graphic Tee T-Shirt'],
      ['outerwear', 'Classic Trench Coat'],
      ['dress', 'שמלת מידי סטרפלס מכווצת בגוון בז בהיר'],
      ['bottom', 'חצאית מקסי קטיפה בורדו'],
      ['shoes', 'Sneakers'],
      ['bag', 'Leather Tote Handbag'],
      ['headwear', 'Baseball Cap'],
      ['belt', 'Classic Leather Belt'],
      ['watch', 'שעון יד עור חום'],
      ['glasses', 'Aviator Sunglasses'],
    ]) {
      expect(resolveGarmentTemplate({ rawSlot, garmentText })).toBeNull();
    }
  });
});
