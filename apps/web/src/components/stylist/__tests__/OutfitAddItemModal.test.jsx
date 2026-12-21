import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { addGarmentToDraft, removeGarmentsFromDraft } from '../../../lib/outfitComposition';
import OutfitAddItemModal from '../OutfitAddItemModal';

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children, className }) => <div className={className}>{children}</div>,
  DialogHeader: ({ children, className }) => <div className={className}>{children}</div>,
  DialogTitle: ({ children, className }) => <h2 className={className}>{children}</h2>,
  DialogDescription: ({ children, className }) => <p className={className}>{children}</p>,
  DialogFooter: ({ children, className }) => <div className={className}>{children}</div>,
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key, opts) => (typeof opts === 'object' && opts?.defaultValue ? opts.defaultValue : key),
    i18n: { language: 'en', dir: () => 'ltr' },
  }),
}));

const CLOSET_ITEMS = [
  { id: 'base-1', title: 'White Thermal Tee', category: 'Base Layer', color: 'white' },
  { id: 'base-2', title: 'Black Merino Long Sleeve', category: 'Base Layer', color: 'black' },
  { id: 'mid-1', title: 'Navy Knit Hoodie', category: 'Mid Layer', sub_category: 'hoodie', color: 'navy' },
  { id: 'shell-1', title: 'Olive Rain Coat', category: 'Outer Layer / Shell', sub_category: 'raincoat', color: 'olive' },
  { id: 'bot-1', title: 'Thermal Leggings', category: 'Bottom', color: 'black' },
  { id: 'bot-2', title: 'Dark Indigo Jeans', category: 'Bottom', color: 'blue' },
  { id: 'acc-1', title: 'Charcoal Wool Scarf', category: 'Accessories', sub_category: 'scarf', color: 'charcoal' },
];

describe('addGarmentToDraft & removeGarmentsFromDraft', () => {
  test('appends a second Base Layer and second Bottom for cold-weather layering without replacing', () => {
    const start = [
      { closet_item_id: 'base-1', id: 'base-1', role: 'top', title: 'White Thermal Tee' },
      { closet_item_id: 'bot-1', id: 'bot-1', role: 'bottom', title: 'Thermal Leggings' },
    ];

    const res1 = addGarmentToDraft(start, CLOSET_ITEMS[1]); // base-2
    expect(res1.added).toBe(true);
    expect(res1.nextGarments.map((g) => g.closet_item_id)).toEqual(['base-1', 'bot-1', 'base-2']);

    const res2 = addGarmentToDraft(res1.nextGarments, CLOSET_ITEMS[5]); // bot-2
    expect(res2.added).toBe(true);
    expect(res2.nextGarments.map((g) => g.closet_item_id)).toEqual(['base-1', 'bot-1', 'base-2', 'bot-2']);
  });

  test('deduplicates exact closet_item_id', () => {
    const start = [{ closet_item_id: 'base-1', id: 'base-1', role: 'top', title: 'White Thermal Tee' }];
    const res = addGarmentToDraft(start, CLOSET_ITEMS[0]);
    expect(res.added).toBe(false);
    expect(res.nextGarments).toHaveLength(1);
  });

  test('keeps Mid Layer ordered before Outer Layer / Shell for 3D layering', () => {
    const start = [
      { closet_item_id: 'shell-1', id: 'shell-1', role: 'outerwear', title: 'Olive Rain Coat', sub_category: 'raincoat' },
    ];
    const res = addGarmentToDraft(start, CLOSET_ITEMS[2]); // mid-1 hoodie
    expect(res.added).toBe(true);
    expect(res.nextGarments.map((g) => g.closet_item_id)).toEqual(['mid-1', 'shell-1']);
  });

  test('removeGarmentsFromDraft removes by index or pieceKey and blocks removing the last piece', () => {
    const start = [
      { closet_item_id: 'base-1', id: 'base-1', role: 'top' },
      { closet_item_id: 'bot-1', id: 'bot-1', role: 'bottom' },
      { closet_item_id: 'acc-1', id: 'acc-1', role: 'scarf' },
    ];

    const multi = removeGarmentsFromDraft(start, ['0:base-1', '2:acc-1']);
    expect(multi.blockedLastItem).toBe(false);
    expect(multi.removedCount).toBe(2);
    expect(multi.nextGarments.map((g) => g.closet_item_id)).toEqual(['bot-1']);

    const blocked = removeGarmentsFromDraft(multi.nextGarments, [0]);
    expect(blocked.blockedLastItem).toBe(true);
    expect(blocked.nextGarments.map((g) => g.closet_item_id)).toEqual(['bot-1']);
  });
});

describe('OutfitAddItemModal', () => {
  test('filters by 3-Layer tabs, searches by name, marks already-present items, and calls onAddItem', () => {
    const onAddItem = jest.fn();
    render(
      <OutfitAddItemModal
        open={true}
        onOpenChange={jest.fn()}
        closetItems={CLOSET_ITEMS}
        currentGarments={[{ closet_item_id: 'base-1', id: 'base-1', role: 'top' }]}
        onAddItem={onAddItem}
      />
    );

    // base-1 already in outfit -> disabled
    expect(screen.getByTestId('add-outfit-closet-item-base-1')).toBeDisabled();
    // base-2 NOT in outfit -> enabled and appends cleanly
    expect(screen.getByTestId('add-outfit-closet-item-base-2')).toBeEnabled();

    // Filter to Mid Layer
    fireEvent.click(screen.getByTestId('add-item-filter-mid_layer'));
    expect(screen.getByTestId('add-outfit-closet-item-mid-1')).toBeInTheDocument();
    expect(screen.queryByTestId('add-outfit-closet-item-shell-1')).not.toBeInTheDocument();

    // Click to add Mid Layer
    fireEvent.click(screen.getByTestId('add-outfit-closet-item-mid-1'));
    expect(onAddItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'mid-1' }));

    // Switch to All and search
    fireEvent.click(screen.getByTestId('add-item-filter-all'));
    fireEvent.change(screen.getByTestId('add-item-modal-search'), { target: { value: 'scarf' } });
    expect(screen.getByTestId('add-outfit-closet-item-acc-1')).toBeInTheDocument();
    expect(screen.queryByTestId('add-outfit-closet-item-mid-1')).not.toBeInTheDocument();
  });
});
