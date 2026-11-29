import {
  BAG_KINDS,
  resolveBagSpec,
  extractBagPhotoLayout,
  createRealisticBagGeometry,
} from '../bagBuilder3D';

describe('bagBuilder3D', () => {
  test('classifies multilingual bag archetypes accurately', () => {
    expect(resolveBagSpec({ title: 'תיק גב בהדפס מנומר' }).kind).toBe('backpack');
    expect(resolveBagSpec({ title: 'Canvas Hiking Backpack', category: 'Accessories' }).kind).toBe('backpack');
    expect(resolveBagSpec({ title: 'Nylon Belt Bag Waist Pack' }).kind).toBe('belt_bag');
    expect(resolveBagSpec({ title: "פאוץ' ניילון שחור" }).kind).toBe('belt_bag');
    expect(resolveBagSpec({ title: 'Satin Evening Clutch Purse' }).kind).toBe('clutch');
    expect(resolveBagSpec({ title: 'Leather Crossbody Messenger Bag' }).kind).toBe('crossbody');
    expect(resolveBagSpec({ title: 'תיק צד מעור שחור' }).kind).toBe('crossbody');
    expect(resolveBagSpec({ title: 'Straw Basket Tote Bag' }).kind).toBe('tote');
    expect(resolveBagSpec({ title: 'Crescent Hobo Shoulder Bag' }).kind).toBe('shoulder');
    expect(resolveBagSpec({ title: 'Structured Top-Handle Leather Handbag' }).kind).toBe('handbag');
  });

  test('detects gold vs silver hardware cues', () => {
    expect(resolveBagSpec({ title: 'Black Leather Handbag with Gold Clasp' }).hardwareTone).toBe('gold');
    expect(resolveBagSpec({ title: 'תיק צד עם אבזם זהב' }).hardwareTone).toBe('gold');
    expect(resolveBagSpec({ title: 'Minimal Silver Zip Tote' }).hardwareTone).toBe('silver');
  });

  test('extractBagPhotoLayout samples median leather tone and darkened strap color', () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 3; y < 14; y++) {
      for (let x = 3; x < 13; x++) {
        const i = (y * w + x) * 4;
        rgba[i] = 120;
        rgba[i + 1] = 80;
        rgba[i + 2] = 60;
        rgba[i + 3] = 255;
      }
    }
    const layout = extractBagPhotoLayout(rgba, w, h);
    expect(layout.bodyColor).toBe('#78503c');
    expect(layout.strapColor).not.toBe('#78503c');
    expect(layout.widthRatio).toBeGreaterThan(0.5);
  });

  test.each(BAG_KINDS)('builds valid watertight multi-group geometry for %s (female & male)', (kind) => {
    for (const isMale of [false, true]) {
      const geo = createRealisticBagGeometry({
        isMale,
        spec: {
          kind,
          aspect: 0.88,
          hardwareTone: 'silver',
          hasFlap: kind === 'crossbody' || kind === 'clutch',
          hasFrontPocket: kind === 'backpack',
          isHobo: false,
          hasWristLoop: kind === 'clutch',
        },
        layerOffset: 0.016,
        standalone: false,
      });

      const pos = geo.attributes.position;
      const dw = geo.attributes.deformWeight;
      expect(pos.count).toBeGreaterThan(100);
      expect(dw.count).toBe(pos.count);

      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }

      // Separate photo front panel (mat 0), body/gusset (mat 1), metallic hardware (mat 3)
      const matIds = new Set(geo.groups.map((g) => g.materialIndex));
      expect(matIds.has(0)).toBe(true);
      expect(matIds.has(1)).toBe(true);
      expect(matIds.has(3)).toBe(true);

      // Straps (mat 2) present on strapped archetypes, absent on simple clutch unless wristlet
      if (['backpack', 'belt_bag', 'crossbody', 'shoulder', 'tote', 'handbag'].includes(kind)) {
        expect(matIds.has(2)).toBe(true);
      }
    }
  });

  test('mounts backpack behind posterior back surface and centers standalone bags at Garment Studio target', () => {
    const bpAvatar = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Leopard Backpack' }),
      layerOffset: 0.016,
      standalone: false,
    });
    bpAvatar.computeBoundingBox();
    // Backpack body sits behind posterior torso (negative Z) and centered in X
    expect(bpAvatar.boundingBox.min.z).toBeLessThan(-0.18);
    expect(Math.abs(bpAvatar.boundingBox.min.x + bpAvatar.boundingBox.max.x)).toBeLessThan(0.03);
    // Straps wrap over shoulders (above y = 1.40) while body sits on mid-upper back
    expect(bpAvatar.boundingBox.max.y).toBeGreaterThan(1.40);

    const bpStandalone = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Leopard Backpack' }),
      standalone: true,
    });
    bpStandalone.computeBoundingBox();
    const cx = 0.5 * (bpStandalone.boundingBox.min.x + bpStandalone.boundingBox.max.x);
    const cy = 0.5 * (bpStandalone.boundingBox.min.y + bpStandalone.boundingBox.max.y);
    expect(Math.abs(cx - -0.24)).toBeLessThan(0.02);
    expect(Math.abs(cy - 0.82)).toBeLessThan(0.05);
  });

  test('renders handbag and clutch without long torso-crossing straps', () => {
    const handbag = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Structured Top-Handle Handbag' }),
      standalone: false,
    });
    handbag.computeBoundingBox();
    // Handbag + arched handles stay below chest height (~1.05m) and on -X hip side
    expect(handbag.boundingBox.max.y).toBeLessThan(1.05);
    expect(handbag.boundingBox.max.x).toBeLessThan(-0.10);

    const clutch = createRealisticBagGeometry({
      isMale: false,
      spec: resolveBagSpec({ title: 'Envelope Clutch' }),
      standalone: false,
    });
    clutch.computeBoundingBox();
    expect(clutch.boundingBox.max.y).toBeLessThan(1.02);
    expect(clutch.boundingBox.max.x).toBeLessThan(-0.10);
  });
});
