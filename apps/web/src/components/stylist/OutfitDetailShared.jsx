import { useState } from 'react';
import { Shirt, Layers, Footprints, ShirtIcon, Tag } from 'lucide-react';
import { cn } from '@/lib/utils';
import { labelForDressCode } from '@/lib/taxonomy';
import { calculateOutfitValue, determineOutfitStyle } from '@/lib/outfitMetrics';

export const roleIcon = (role) => {
  const key = (role || '').toLowerCase();
  if (key.includes('top') || key.includes('shirt')) return <Shirt />;
  if (key.includes('bottom') || key.includes('pant') || key.includes('jean')) return <Layers />;
  if (key.includes('shoe') || key.includes('sneaker')) return <Footprints />;
  if (key.includes('outer') || key.includes('jacket')) return <ShirtIcon />;
  return <Tag />;
};

export const PieceThumbnail = ({ imgUrl, alt, role }) => {
  const [error, setError] = useState(false);
  if (!imgUrl || error) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[var(--primary-color)]">
        {roleIcon(role)}
      </div>
    );
  }
  return (
    <img
      src={imgUrl}
      alt={alt || ''}
      className="w-full h-full object-cover"
      onError={() => setError(true)}
    />
  );
};

export function OutfitMetricsPanel({ outfit, closetItems = [], detailMetrics, t }) {
  const metricRows = [
    { label: t('outfits.metrics.color', { defaultValue: 'Color Matching' }), val: detailMetrics?.color || 0 },
    { label: t('outfits.metrics.pattern', { defaultValue: 'Pattern Matching' }), val: detailMetrics?.pattern || 0 },
    { label: t('outfits.metrics.fit', { defaultValue: 'Body Fitting' }), val: detailMetrics?.fit || 0 },
    { label: t('outfits.metrics.weather', { defaultValue: 'Match to Weather' }), val: detailMetrics?.weather || 0 },
    { label: t('outfits.metrics.event', { defaultValue: 'Match to Event' }), val: detailMetrics?.event || 0 },
    { label: t('outfits.metrics.location', { defaultValue: 'Match to Location' }), val: detailMetrics?.location || 0 },
  ];

  return (
    <>
      <div className="grid grid-cols-3 max-[480px]:grid-cols-1 gap-3 mb-[15px]">
        <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
          <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
            {t('outfits.styleLabel', { defaultValue: 'Style' })}
          </div>
          <div className="text-base font-bold text-[#1c1f1d]">
            {labelForDressCode(determineOutfitStyle(outfit, closetItems).toLowerCase(), t)}
          </div>
        </div>
        <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
          <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
            {t('outfits.wornLabel', { defaultValue: 'Times Worn' })}
          </div>
          <div className="text-base font-bold text-[#1c1f1d]">
            {outfit?.use_count || 0}
          </div>
        </div>
        <div className="bg-white rounded-[12px] p-[15px] border border-[#ccc] transition-all duration-180 hover:border-[var(--primary-color)] hover:shadow-[0_4px_14px_rgba(31,107,92,0.08)]">
          <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#7c837e] mb-1">
            {t('outfits.valueLabel', { defaultValue: 'Total Value' })}
          </div>
          <div className="text-base font-bold text-[#1c1f1d]">
            {t('common.currencyFormat', {
              defaultValue: '${{val}}',
              val: calculateOutfitValue(outfit, closetItems).toFixed(2),
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-[18px]">
        {metricRows.map((m, idx) => (
          <div key={idx} className="flex flex-col gap-1.5">
            <div className="flex justify-between items-baseline">
              <span className="text-[12px] font-medium text-text-brand">{m.label}</span>
              <span className="text-[12px] font-bold text-dark-brand tabular-nums">{m.val}%</span>
            </div>
            <div className="h-1.5 w-full bg-[var(--accent-beige)] rounded-full overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full bg-[var(--primary-color)] transition-[width] duration-600 ease-in-out',
                  m.val < 50 && '!bg-[#7fb0a3]',
                  m.val >= 50 && m.val < 80 && '!bg-[#4e9382]'
                )}
                style={{ width: `${m.val}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
