import {
  isMultiPieceGroup,
  deriveGroupSetName,
  expandGroupSetPieces,
  compactEmbedClosetItems,
  compactEmbedGarment,
} from '@dressapp/api-client';
import { normalizeAvatarViewerGarments } from '@/lib/garmentStageNormalizer';

describe('Multi-piece closet group sets (naming, expansion, 2D/3D routing)', () => {
  const blazerHost = {
    id: 'blazer-1',
    group_id: 'blazer-1',
    group_role: 'host',
    title: "Men's Black Business Blazer",
    name: 'Blazer',
    category: 'Outerwear',
    sub_category: 'Blazer',
    item_type: 'Business Blazer',
    color: 'Black',
    dress_code: 'business',
    clean_image_url: 'https://cdn/blazer.png',
  };
  const formalVest = {
    id: 'vest-1',
    group_id: 'blazer-1',
    group_role: 'member',
    title: 'Black V-neck Formal Vest',
    name: 'Vest',
    category: 'Outerwear',
    sub_category: 'Vest',
    item_type: 'Formal Vest',
    color: 'Black',
    dress_code: 'formal',
    clean_image_url: 'https://cdn/vest.png',
  };
  const dressPants = {
    id: 'pants-1',
    group_id: 'blazer-1',
    group_role: 'member',
    title: "Men's Charcoal Gray Dress Pants",
    name: 'Dress Pants',
    category: 'Bottom',
    sub_category: 'Pants',
    item_type: 'Dress pants',
    color: 'Charcoal Gray',
    dress_code: 'business',
    clean_image_url: 'https://cdn/pants.png',
  };

  test('deriveGroupSetName names 3-piece suit, 2-piece suit, tracksuit, and returns null for POV angles', () => {
    expect(isMultiPieceGroup([blazerHost, formalVest, dressPants])).toBe(true);
    expect(deriveGroupSetName([blazerHost, formalVest, dressPants])).toBe('Black Business Three-Piece Suit');

    expect(deriveGroupSetName([blazerHost, dressPants])).toBe('Black Business Two-Piece Suit');

    const sweatshirt = {
      id: 'sw-1',
      group_id: 'sw-1',
      group_role: 'host',
      title: 'Sweatshirt',
      category: 'Top',
      sub_category: 'Sweatshirt',
    };
    const sweatpants = {
      id: 'sp-1',
      group_id: 'sw-1',
      group_role: 'member',
      title: 'Sweatpants',
      category: 'Bottom',
      sub_category: 'Sweatpants',
    };
    expect(deriveGroupSetName([sweatshirt, sweatpants])).toBe('Tracksuit');

    const tankF = { id: 't-f', group_id: 't-f', title: 'Orange Tank Top', category: 'Top', sub_category: 'Tank Top' };
    const tankB = { id: 't-b', group_id: 't-f', title: 'Orange Tank Top Back', category: 'Top', sub_category: 'Tank Top' };
    expect(isMultiPieceGroup([tankF, tankB])).toBe(false);
    expect(deriveGroupSetName([tankF, tankB])).toBeNull();
  });

  test('expandGroupSetPieces expands blazer + vest + pants alongside shirt & shoes with vest as mid_layer', () => {
    const shirt = { id: 'shirt-1', title: 'Tailored Shirts', category: 'Top', role: 'top', clean_image_url: 'https://cdn/shirt.png' };
    const shoes = { id: 'shoe-1', title: 'Shoes', category: 'Footwear', role: 'shoes', clean_image_url: 'https://cdn/shoe.png' };
    const expanded = expandGroupSetPieces(
      [shirt, { ...blazerHost, role: 'outerwear' }, shoes],
      [shirt, blazerHost, formalVest, dressPants, shoes]
    );

    expect(expanded.map((x) => x.id)).toEqual(['shirt-1', 'blazer-1', 'vest-1', 'pants-1', 'shoe-1']);
    const vestPiece = expanded.find((x) => x.id === 'vest-1');
    const pantsPiece = expanded.find((x) => x.id === 'pants-1');
    const blazerPiece = expanded.find((x) => x.id === 'blazer-1');
    expect(vestPiece.role).toBe('mid_layer');
    expect(pantsPiece.role).toBe('bottom');
    expect(blazerPiece.role).toBe('outerwear');
    expect(vestPiece.group_name).toBe('Black Business Three-Piece Suit');
    expect(pantsPiece.group_name).toBe('Black Business Three-Piece Suit');
    expect(blazerPiece.group_name).toBe('Black Business Three-Piece Suit');
    expect(vestPiece.is_group_set).toBe(true);
  });

  test('compactEmbedClosetItems preserves group siblings past maxItems and compactEmbedGarment keeps group_members', () => {
    const filler = Array.from({ length: 130 }, (_, i) => ({
      id: `filler-${i}`,
      title: `Item ${i}`,
      clean_image_url: `https://cdn/${i}.png`,
    }));
    const list = [...filler, blazerHost, formalVest, dressPants];
    const compacted = compactEmbedClosetItems(list, 120, ['blazer-1']);
    const ids = compacted.map((x) => x.id);
    expect(ids).toContain('blazer-1');
    expect(ids).toContain('vest-1');
    expect(ids).toContain('pants-1');

    const withMembers = compactEmbedGarment({
      ...blazerHost,
      thumbnail_data_url: 'data:image/png;base64,AAA',
      group_members: [{ ...formalVest, thumbnail_data_url: 'data:image/png;base64,BBB' }],
    });
    expect(withMembers.thumbnail_data_url).toBeUndefined();
    expect(withMembers.group_members).toHaveLength(1);
    expect(withMembers.group_members[0].thumbnail_data_url).toBeUndefined();
    expect(withMembers.group_members[0].id).toBe('vest-1');
  });

  test('normalizeAvatarViewerGarments expands inline group_members and routes vest to mid_layer, blazer to outerwear, pants to bottom', () => {
    const hostWithInlineMembers = {
      ...blazerHost,
      group_members: [formalVest, dressPants],
    };
    const { garments, garmentsFor3D } = normalizeAvatarViewerGarments(
      {
        outerwear: hostWithInlineMembers,
        top: { id: 'shirt-1', role: 'top', title: 'Tailored Shirt', clean_image_url: 'https://cdn/shirt.png' },
      },
      [] // Even with empty/truncated closetList, inline group_members MUST expand!
    );

    expect(garments.outerwear.id).toBe('blazer-1');
    expect(garments.mid_layer.id).toBe('vest-1');
    expect(garments.bottom.id).toBe('pants-1');
    expect(garments.top.id).toBe('shirt-1');
    expect(garments.mid_layer.group_name).toBe('Black Business Three-Piece Suit');
    expect(garments.bottom.group_name).toBe('Black Business Three-Piece Suit');
    expect(garments.outerwear.group_name).toBe('Black Business Three-Piece Suit');

    const outer3dIds = Object.values(garmentsFor3D)
      .filter((x) => x.role === 'outerwear' || x.role === 'mid_layer')
      .map((x) => x.id);
    expect(outer3dIds).toContain('blazer-1');
    expect(outer3dIds).toContain('vest-1');
  });
});
