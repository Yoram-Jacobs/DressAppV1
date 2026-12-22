import fs from 'fs';
import path from 'path';
import {
  isOuterMidLayerDoc,
  resolvePieceImageUrl,
  resolveStageGarmentSlot,
  normalizeAvatarViewerGarments,
  normalizeOutfitPiecePreviewSlots,
} from '@/lib/garmentStageNormalizer';
import { resolveGarmentLength } from '@/lib/garmentLengthProfile';
import { resolveGarmentLength as resolveGarmentLengthFromBuilder } from '@/lib/garmentBuilder3D';

describe('garmentStageNormalizer & cycle break', () => {
  test('garmentSilhouette.js does not import garmentBuilder3D.js (no circular dependency)', () => {
    const silhouettePath = path.resolve(__dirname, '../garmentSilhouette.js');
    const source = fs.readFileSync(silhouettePath, 'utf8');
    expect(source).not.toMatch(/from\s+['"]\.\/garmentBuilder3D(?:\.js)?['"]/);
    expect(source).toMatch(/from\s+['"]\.\/garmentLengthProfile(?:\.js)?['"]/);
  });

  test('resolveGarmentLength is identically exported from garmentLengthProfile and garmentBuilder3D', () => {
    expect(resolveGarmentLengthFromBuilder).toBe(resolveGarmentLength);
    const mini = resolveGarmentLength({
      garment: { title: 'Red Mini Dress' },
      slot: 'dress',
      isMale: false,
    });
    expect(mini.lengthType).toBe('mini_dress');
    expect(mini.source).toBe('keyword');
  });

  test('isOuterMidLayerDoc detects multilingual hoodies, sweaters, cardigans, and vests', () => {
    expect(isOuterMidLayerDoc({ title: 'Olive Zip Hoodie' })).toBe(true);
    expect(isOuterMidLayerDoc({ title: 'קפוצ\'ון שחור' })).toBe(true);
    expect(isOuterMidLayerDoc({ title: 'Dark Blue Argyle Sweater' })).toBe(true);
    expect(isOuterMidLayerDoc({ title: 'White Cotton T-Shirt' })).toBe(false);
  });

  test('resolveStageGarmentSlot enforces all 6 hard anatomical safety guards and accessory routing', () => {
    // Footwear cannot render on top/headwear
    expect(resolveStageGarmentSlot('top', { title: 'Black Leather Boots' })).toBeNull();
    expect(resolveStageGarmentSlot('shoes', { title: 'Black Leather Boots' })).toBe('shoes');
    // Bottoms cannot render on torso
    expect(resolveStageGarmentSlot('top', { title: 'Slim Black Trousers' })).toBeNull();
    // Tops cannot render on legs
    expect(resolveStageGarmentSlot('bottom', { title: 'White Crew-Neck T-Shirt' })).toBeNull();
    // Outerwear cannot render on head/legs
    expect(resolveStageGarmentSlot('headwear', { title: 'Navy Wool Coat' })).toBeNull();
    // Dress promoted from top
    expect(resolveStageGarmentSlot('top', { title: 'Floral Summer Dress' })).toBe('dress');
    // Accessories cannot render in clothing slots
    expect(resolveStageGarmentSlot('top', { title: 'Wool Beanie Hat' })).toBeNull();
    // Multilingual headwear / scarf routing
    expect(resolveStageGarmentSlot('accessory', { title: 'כובע צמר' })).toBe('headwear');
    expect(resolveStageGarmentSlot('accessory', { title: 'Charcoal Fuzzy Scarf' })).toBe('scarf');
    expect(resolveStageGarmentSlot('accessory', { title: 'Black Leather Belt' })).toBe('belt');
    // Swimwear sub-routing
    expect(resolveStageGarmentSlot('swimwear', { title: 'Blue Swim Trunks' })).toBe('bottom');
    expect(resolveStageGarmentSlot('swimwear', { title: 'One_Piece Swimsuit' })).toBe('dress');
    expect(resolveStageGarmentSlot('swimwear', { title: 'Bikini Top' })).toBe('top');
  });

  test('resolvePieceImageUrl prioritizes studio URLs and supports fallback fields', () => {
    expect(
      resolvePieceImageUrl({ clean_image_url: 'https://cdn/clean.png', image_url: 'https://cdn/raw.png' })
    ).toBe('https://cdn/clean.png');
    expect(resolvePieceImageUrl({ photo_url: 'https://cdn/photo.png' })).toBe('https://cdn/photo.png');
    expect(resolvePieceImageUrl(null)).toBeNull();
  });

  test('normalizeAvatarViewerGarments expands multi-category group_id sets, preserves multi-layer 3D, and prefers shell over mid-layer', () => {
    const closet = [
      { id: 'suit-j', group_id: 'g1', category: 'outerwear', title: 'Navy Blazer', clean_image_url: 'https://cdn/blazer.png' },
      { id: 'suit-p', group_id: 'g1', category: 'bottom', title: 'Navy Trousers', clean_image_url: 'https://cdn/pants.png' },
      { id: 'hood-1', category: 'outerwear', title: 'Grey Hoodie', clean_image_url: 'https://cdn/hoodie.png' },
      { id: 'coat-1', category: 'outerwear', title: 'Black Wool Coat', clean_image_url: 'https://cdn/coat.png' },
    ];

    const { garments, garmentsFor3D } = normalizeAvatarViewerGarments(
      {
        outerwear_0: { closet_item_id: 'hood-1', role: 'outerwear' },
        outerwear_1: { closet_item_id: 'suit-j', role: 'outerwear' },
        outerwear_2: { closet_item_id: 'coat-1', role: 'outerwear' },
      },
      closet
    );

    expect(garments.outerwear.id).toBe('suit-j');
    expect(garments.bottom.id).toBe('suit-p');
    // All 3 outerwear pieces stay preserved in garmentsFor3D
    const outer3DIds = Object.values(garmentsFor3D)
      .filter((x) => x.role === 'outerwear')
      .map((x) => x.id);
    expect(outer3DIds).toContain('hood-1');
    expect(outer3DIds).toContain('suit-j');
    expect(outer3DIds).toContain('coat-1');
  });

  test('normalizeAvatarViewerGarments aggregates same-slot group_id items into view_urls', () => {
    const closet = [
      { id: 'shirt-f', group_id: 'g2', category: 'top', title: 'White Shirt', clean_image_url: 'https://cdn/front.png' },
      { id: 'shirt-b', group_id: 'g2', category: 'top', title: 'White Shirt Back', clean_image_url: 'https://cdn/back.png' },
    ];
    const { garments } = normalizeAvatarViewerGarments({ top: { closet_item_id: 'shirt-f', role: 'top' } }, closet);
    expect(garments.top.url).toBe('https://cdn/front.png');
    expect(garments.top.view_urls).toEqual(['https://cdn/back.png']);
  });

  test('normalizeOutfitPiecePreviewSlots buckets primary slots and routes secondary accessories to others', () => {
    const slots = normalizeOutfitPiecePreviewSlots({
      outfitItems: {
        top: { id: 't1', role: 'top', title: 'Cotton Tee', clean_image_url: 'https://cdn/tee.png' },
        bottom: { id: 'b1', role: 'bottom', title: 'Chinos', clean_image_url: 'https://cdn/chinos.png' },
        scarf: { id: 's1', role: 'accessory', title: 'Wool Scarf', clean_image_url: 'https://cdn/scarf.png' },
      },
    });
    expect(slots.top.id).toBe('t1');
    expect(slots.top.imageUrl).toBe('https://cdn/tee.png');
    expect(slots.bottom.id).toBe('b1');
    expect(slots.others).toHaveLength(1);
    expect(slots.others[0].id).toBe('s1');
  });

  test('normalizeAvatarViewerGarments preserves caption, description, and garment_anatomy from closet items', () => {
    const closet = [
      {
        id: 'otk-1',
        category: 'Footwear',
        sub_category: 'מגפיים',
        item_type: 'מגפונים',
        title: 'מגפי עור שחורים',
        caption: 'מגפי עור גבוהים מעל הברך עם עקב גבוה.',
        description: 'Over-the-knee leather boots',
        garment_anatomy: { collar_height: 'over_the_knee' },
        clean_image_url: 'https://cdn/otk.png',
      },
    ];
    const { garments, garmentsFor3D } = normalizeAvatarViewerGarments(
      { shoes: { closet_item_id: 'otk-1', role: 'shoes', title: 'מגפי עור שחורים' } },
      closet
    );
    expect(garments.shoes.caption).toBe('מגפי עור גבוהים מעל הברך עם עקב גבוה.');
    expect(garments.shoes.description).toBe('Over-the-knee leather boots');
    expect(garments.shoes.garment_anatomy).toEqual({ collar_height: 'over_the_knee' });
    expect(garmentsFor3D.shoes.caption).toBe('מגפי עור גבוהים מעל הברך עם עקב גבוה.');
  });
});
