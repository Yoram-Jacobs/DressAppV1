import {
  applySuitcaseChecklistSwap,
  applySuitcaseOutfitPieceSwap,
} from '@dressapp/api-client';

const newShirt = {
  id: 'shirt-new',
  title: 'White Linen Shirt',
  category: 'top',
  image_url: 'https://cdn/new.png',
  clean_image_url: 'https://cdn/new-clean.png',
};

describe('suitcaseSwap (@dressapp/api-client)', () => {
  test('applySuitcaseChecklistSwap preserves checked state, updates all outfits, and deduplicates', () => {
    const state = {
      packingList: [
        { id: 'shirt-old', title: 'Blue Tee', category: 'top', checked: true },
        { id: 'bot-1', title: 'Navy Chinos', category: 'bottom', checked: false },
      ],
      outfits: [
        {
          outfit_name: 'Day 1',
          items: [
            { closet_item_id: 'shirt-old', role: 'top', description: 'Blue Tee', status: 'closet' },
            { closet_item_id: 'bot-1', role: 'bottom', description: 'Navy Chinos', status: 'closet' },
          ],
        },
        {
          outfit_name: 'Day 2',
          items: [
            { closet_item_id: 'shirt-old', role: 'top', description: 'Blue Tee', status: 'closet' },
          ],
        },
      ],
    };

    const res = applySuitcaseChecklistSwap(state, state.packingList[0], newShirt);
    expect(res.packing_list.map((p) => p.id)).toEqual(['shirt-new', 'bot-1']);
    expect(res.packing_list[0].checked).toBe(true);
    expect(res.outfits[0].items[0].closet_item_id).toBe('shirt-new');
    expect(res.outfits[1].items[0].closet_item_id).toBe('shirt-new');
    expect(res.removedOldFromSuitcase).toBe(true);

    // Deduplicates when replacement already exists in packingList
    const dupState = {
      ...state,
      packingList: [...state.packingList, { id: 'shirt-new', title: 'White Linen Shirt', category: 'top', checked: false }],
    };
    const dupRes = applySuitcaseChecklistSwap(dupState, dupState.packingList[0], newShirt);
    expect(dupRes.packing_list.filter((p) => p.id === 'shirt-new')).toHaveLength(1);
    expect(dupRes.packing_list.find((p) => p.id === 'shirt-new').checked).toBe(true);
  });

  test('applySuitcaseChecklistSwap replaces missing items by description', () => {
    const state = {
      packingList: [
        { id: 'missing-1', title: 'Sun Hat', category: 'accessory', is_missing: true, checked: false },
      ],
      outfits: [
        {
          outfit_name: 'Beach',
          items: [{ role: 'headwear', description: 'Sun Hat', status: 'missing' }],
        },
      ],
    };

    const hat = { id: 'hat-9', title: 'Straw Fedora', category: 'accessory' };
    const res = applySuitcaseChecklistSwap(state, state.packingList[0], hat);
    expect(res.packing_list[0].id).toBe('hat-9');
    expect(res.packing_list[0].is_missing).toBe(false);
    expect(res.outfits[0].items[0].closet_item_id).toBe('hat-9');
    expect(res.outfits[0].items[0].status).toBe('closet');
  });

  test('applySuitcaseOutfitPieceSwap keeps shared item in checklist and replaces unique item', () => {
    const sharedState = {
      packingList: [
        { id: 'shirt-old', title: 'Blue Tee', category: 'top', checked: true },
      ],
      outfits: [
        { outfit_name: 'Day 1', items: [{ closet_item_id: 'shirt-old', role: 'top' }] },
        { outfit_name: 'Day 2', items: [{ closet_item_id: 'shirt-old', role: 'top' }] },
      ],
    };

    const sharedRes = applySuitcaseOutfitPieceSwap(
      sharedState,
      { outfitIndex: 0, pieceIndex: 0, oldPiece: sharedState.outfits[0].items[0] },
      newShirt,
      { defaultChecked: true }
    );
    expect(sharedRes.removedOldFromSuitcase).toBe(false);
    expect(sharedRes.packing_list.map((p) => p.id)).toEqual(['shirt-old', 'shirt-new']);
    expect(sharedRes.outfits[0].items[0].closet_item_id).toBe('shirt-new');
    expect(sharedRes.outfits[1].items[0].closet_item_id).toBe('shirt-old');

    const uniqueState = {
      packingList: [
        { id: 'shirt-old', title: 'Blue Tee', category: 'top', checked: true },
      ],
      outfits: [
        { outfit_name: 'Day 1', items: [{ closet_item_id: 'shirt-old', role: 'top' }] },
      ],
    };
    const uniqueRes = applySuitcaseOutfitPieceSwap(
      uniqueState,
      { outfitIndex: 0, pieceIndex: 0, oldPiece: uniqueState.outfits[0].items[0] },
      newShirt,
      { defaultChecked: false }
    );
    expect(uniqueRes.removedOldFromSuitcase).toBe(true);
    expect(uniqueRes.packing_list.map((p) => p.id)).toEqual(['shirt-new']);
    expect(uniqueRes.packing_list[0].checked).toBe(true);
  });

  test('swap clears stale aesthetic_evaluation only on modified outfits', () => {
    const evalObj = { harmony_score: 92, is_aesthetic_pass: true, issues: [] };
    const state = {
      packingList: [
        { id: 'shirt-old', title: 'Blue Tee', category: 'top', checked: false },
        { id: 'bot-1', title: 'Navy Chinos', category: 'bottom', checked: false },
      ],
      outfits: [
        {
          outfit_name: 'Day 1',
          aesthetic_evaluation: evalObj,
          items: [
            { closet_item_id: 'shirt-old', role: 'top', description: 'Blue Tee', status: 'closet' },
            { closet_item_id: 'bot-1', role: 'bottom', description: 'Navy Chinos', status: 'closet' },
          ],
        },
        {
          outfit_name: 'Day 2',
          aesthetic_evaluation: evalObj,
          items: [
            { closet_item_id: 'bot-1', role: 'bottom', description: 'Navy Chinos', status: 'closet' },
          ],
        },
      ],
    };

    const checklistRes = applySuitcaseChecklistSwap(state, state.packingList[0], newShirt);
    expect(checklistRes.outfits[0].aesthetic_evaluation).toBeUndefined();
    expect(checklistRes.outfits[1].aesthetic_evaluation).toEqual(evalObj);

    const pieceRes = applySuitcaseOutfitPieceSwap(
      state,
      { outfitIndex: 0, pieceIndex: 0, oldPiece: state.outfits[0].items[0] },
      newShirt
    );
    expect(pieceRes.outfits[0].aesthetic_evaluation).toBeUndefined();
    expect(pieceRes.outfits[1].aesthetic_evaluation).toEqual(evalObj);
  });
});
