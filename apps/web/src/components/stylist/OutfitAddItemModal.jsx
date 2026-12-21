import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Plus, Search, ImageOff } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { resolveEffectiveCategoryKey, labelForRole } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';

const ACCESSORY_KEYS = new Set([
  'accessory',
  'accessories',
  'headwear',
  'hat',
  'glasses',
  'belt',
  'bag',
  'watch',
  'scarf',
  'gloves',
  'earrings',
  'jewelry',
]);

function normalizeLayerFilterKey(item) {
  const eff = resolveEffectiveCategoryKey(item);
  if (eff === 'outer_layer' || eff === 'mid_layer' || eff === 'base_layer') return eff;
  if (eff === 'full_body' || eff === 'dress') return 'full_body';
  if (eff === 'bottom') return 'bottom';
  if (eff === 'footwear' || eff === 'shoes') return 'shoes';
  if (ACCESSORY_KEYS.has(eff)) return 'accessory';
  return 'accessory';
}

const FILTER_TABS = [
  { key: 'all', labelKey: 'common.all', defaultLabel: 'All' },
  { key: 'outer_layer', labelKey: 'taxonomy.categories.outer_layer', defaultLabel: 'Outer Layer / Shell' },
  { key: 'mid_layer', labelKey: 'taxonomy.categories.mid_layer', defaultLabel: 'Mid Layer' },
  { key: 'base_layer', labelKey: 'taxonomy.categories.base_layer', defaultLabel: 'Base Layer' },
  { key: 'full_body', labelKey: 'taxonomy.categories.full_body', defaultLabel: 'Full Body' },
  { key: 'bottom', labelKey: 'taxonomy.categories.bottom', defaultLabel: 'Bottom' },
  { key: 'shoes', labelKey: 'taxonomy.categories.shoes', defaultLabel: 'Shoes' },
  { key: 'accessory', labelKey: 'taxonomy.categories.accessory', defaultLabel: 'Accessories' },
];

export default function OutfitAddItemModal({
  open,
  onOpenChange,
  closetItems = [],
  currentGarments = [],
  onAddItem,
}) {
  const { t } = useTranslation();
  const [layerFilter, setLayerFilter] = useState('all');
  const [query, setQuery] = useState('');

  const presentIds = useMemo(() => {
    const s = new Set();
    (currentGarments || []).forEach((g) => {
      const cid = String(g?.closet_item_id || g?.id || '').trim();
      if (cid) s.add(cid);
    });
    return s;
  }, [currentGarments]);

  const presentLayers = useMemo(() => {
    const s = new Set();
    (currentGarments || []).forEach((g) => {
      const cid = String(g?.closet_item_id || g?.id || '').trim();
      const matched = (closetItems || []).find(
        (it) => it && (String(it.id) === cid || String(it._id) === cid)
      );
      s.add(normalizeLayerFilterKey(matched || g));
    });
    return s;
  }, [currentGarments, closetItems]);

  const filteredItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (closetItems || []).filter((item) => {
      if (!item) return false;
      if (layerFilter !== 'all' && normalizeLayerFilterKey(item) !== layerFilter) {
        return false;
      }
      if (!needle) return true;
      const tagsStr = Array.isArray(item.tags) ? item.tags.join(' ') : '';
      const haystack = `${item.title || ''} ${item.name || ''} ${item.brand || ''} ${item.color || ''} ${item.sub_category || ''} ${tagsStr}`.toLowerCase();
      return haystack.includes(needle);
    });
  }, [closetItems, layerFilter, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-3xl max-h-[85vh] flex flex-col p-0 overflow-hidden"
        data-testid="outfit-add-item-modal"
      >
        <DialogHeader className="px-6 pt-6 pb-3 border-b border-border">
          <DialogTitle>
            {t('stylist.addItemModalTitle', { defaultValue: 'Add Item to Outfit' })}
          </DialogTitle>
          <DialogDescription>
            {t('stylist.addItemModalDesc', {
              defaultValue: 'Choose garments from your closet to add to this look.',
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pt-3 pb-2 space-y-3 border-b border-border bg-white">
          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t('stylist.searchClosetPlaceholder', { defaultValue: 'Search your closet...' })}
              placeholder={t('stylist.searchClosetPlaceholder', { defaultValue: 'Search your closet...' })}
              className="ps-9 mb-0 h-10"
              data-testid="add-item-modal-search"
            />
          </div>

          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-1"
            role="tablist"
            aria-label={t('stylist.addItemModalTitle', { defaultValue: 'Add Item to Outfit' })}
          >
            {FILTER_TABS.map((tab) => {
              const isActive = layerFilter === tab.key;
              const isMissing = tab.key !== 'all' && !presentLayers.has(tab.key);
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-testid={`add-item-filter-${tab.key}`}
                  onClick={() => setLayerFilter(tab.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer shrink-0',
                    isActive
                      ? 'bg-[var(--primary-color)] text-white border-[var(--primary-color)]'
                      : 'bg-white text-[var(--text-color)] border-border hover:border-[var(--primary-color)]'
                  )}
                >
                  <span>{t(tab.labelKey, { defaultValue: tab.defaultLabel })}</span>
                  {isMissing && (
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        isActive ? 'bg-amber-300' : 'bg-amber-500'
                      )}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 bg-stone-50/40">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm font-medium text-muted-foreground">
              {t('common.noResults', { defaultValue: 'No items found' })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredItems.map((item) => {
                const cid = String(item.id || item._id || '');
                const alreadyAdded = presentIds.has(cid);
                const imgUrl = resolveMediaUrl(bestImageUrl(item) || item.image_url || '');
                const layerKey = normalizeLayerFilterKey(item);
                const itemName = item.title || item.name || t('common.garment', { defaultValue: 'Garment' });

                return (
                  <button
                    key={cid}
                    type="button"
                    disabled={alreadyAdded}
                    data-testid={`add-outfit-closet-item-${cid}`}
                    onClick={() => onAddItem?.(item)}
                    className={cn(
                      'group text-start rounded-[12px] border bg-white p-2.5 flex flex-col gap-2 transition-all',
                      alreadyAdded
                        ? 'border-[var(--primary-color)]/40 bg-[var(--primary-shadow)]/50 opacity-80 cursor-default'
                        : 'border-border hover:border-[var(--primary-color)] hover:shadow-sm cursor-pointer'
                    )}
                  >
                    <div className="relative w-full aspect-square rounded-lg bg-stone-100/80 overflow-hidden flex items-center justify-center">
                      {imgUrl ? (
                        <img
                          src={imgUrl}
                          alt={itemName}
                          className="w-full h-full object-contain p-1.5"
                          loading="lazy"
                        />
                      ) : (
                        <ImageOff className="w-6 h-6 text-muted-foreground" />
                      )}
                      <span
                        className={cn(
                          'absolute top-1.5 end-1.5 min-w-[24px] min-h-[24px] rounded-full inline-flex items-center justify-center shadow-xs',
                          alreadyAdded
                            ? 'bg-[var(--primary-color)] text-white px-2 text-[10px] font-bold gap-1'
                            : 'bg-white/95 border border-border text-[var(--primary-color)] group-hover:bg-[var(--primary-color)] group-hover:text-white'
                        )}
                      >
                        {alreadyAdded ? (
                          <>
                            <Check className="w-3 h-3 stroke-[3]" />
                            <span>{t('stylist.alreadyInOutfit', { defaultValue: 'In outfit' })}</span>
                          </>
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--primary-color)] truncate">
                        {labelForRole(layerKey, t, item)}
                      </div>
                      <div className="text-xs font-semibold text-[var(--dark-color)] truncate">
                        {itemName}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-3 border-t border-border bg-white">
          <Button
            type="button"
            onClick={() => onOpenChange?.(false)}
            className="rounded-full !bg-[var(--primary-color)] text-white hover:!bg-[var(--dark-color)] px-6"
            data-testid="add-item-modal-done-btn"
          >
            {t('common.done', { defaultValue: 'Done' })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
