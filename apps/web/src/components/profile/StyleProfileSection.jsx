import { Palette, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion';
import { Field } from './primitives.jsx';

const AESTHETIC_PRESETS = [
  { id: 'minimalist', key: 'onboarding.aesthetics.minimalist', def: 'Minimalist & Clean' },
  { id: 'smart_casual', key: 'onboarding.aesthetics.smartCasual', def: 'Smart-Casual' },
  { id: 'business', key: 'onboarding.aesthetics.business', def: 'Business & Tailored Suits' },
  { id: 'traditional', key: 'onboarding.aesthetics.traditional', def: 'Cultural & Traditional' },
  { id: 'modest', key: 'onboarding.aesthetics.modest', def: 'Modest & Flowing' },
  { id: 'dresses_skirts', key: 'onboarding.aesthetics.dressesSkirts', def: 'Dresses & Midi/Maxi Skirts' },
  { id: 'relaxed', key: 'onboarding.aesthetics.relaxed', def: 'Loose & Relaxed Comfort' },
  { id: 'classic', key: 'onboarding.aesthetics.classic', def: 'Timeless Classic' },
  { id: 'streetwear', key: 'onboarding.aesthetics.streetwear', def: 'Urban & Streetwear' },
];

const EXTRA_AESTHETIC_KEYS = {
  old_money: ['profile.styleOptions.old_money', 'Old Money'],
  classic_chic: ['profile.styleOptions.classic_chic', 'Classic Chic'],
  bohemian: ['profile.styleOptions.bohemian', 'Bohemian'],
  casual_smart: ['onboarding.aesthetics.smartCasual', 'Smart-Casual'],
  parisian: ['profile.styleOptions.parisian', 'Parisian'],
  scandinavian: ['profile.styleOptions.scandinavian', 'Scandinavian'],
  y2k_retro: ['profile.styleOptions.y2k_retro', 'Y2K & Retro'],
  avant_garde: ['profile.styleOptions.avant_garde', 'Avant-Garde'],
  athleisure: ['profile.styleOptions.athleisure', 'Athleisure'],
  quiet_luxury: ['profile.styleOptions.quiet_luxury', 'Quiet Luxury'],
};

const PALETTE_PRESETS = [
  { id: 'neutrals', key: 'onboarding.palettes.neutrals', def: 'Warm Neutrals' },
  { id: 'monochrome', key: 'onboarding.palettes.monochrome', def: 'Monochrome & Slate' },
  { id: 'earth_tones', key: 'onboarding.palettes.earthTones', def: 'Earth & Olive' },
  { id: 'jewel_tones', key: 'onboarding.palettes.jewelTones', def: 'Royal & Jewel Tones' },
  { id: 'pastels', key: 'onboarding.palettes.pastels', def: 'Soft Pastels' },
];

function normToken(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, '')
    .replace(/[\s\-/]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function parseList(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function StyleProfileSection({ form, setField, t }) {
  const selectedAesthetics = parseList(form.aesthetics);
  const selectedAestheticNorms = new Set(selectedAesthetics.map(normToken));
  const selectedPalettes = parseList(form.color_palette);
  const selectedPaletteNorms = new Set(selectedPalettes.map(normToken));

  const toggleToken = (fieldName, currentList, presetId) => {
    const targetNorm = normToken(presetId);
    const exists = currentList.some((v) => normToken(v) === targetNorm);
    const next = exists
      ? currentList.filter((v) => normToken(v) !== targetNorm)
      : [...currentList, presetId];
    setField(fieldName, next.join(', '));
  };

  const labelForAesthetic = (token) => {
    const n = normToken(token);
    const preset = AESTHETIC_PRESETS.find((p) => p.id === n);
    if (preset) return t(preset.key, { defaultValue: preset.def });
    const extra = EXTRA_AESTHETIC_KEYS[n];
    if (extra) return t(extra[0], { defaultValue: extra[1] });
    return token;
  };

  const labelForPalette = (token) => {
    const n = normToken(token);
    const preset = PALETTE_PRESETS.find((p) => p.id === n);
    if (preset) return t(preset.key, { defaultValue: preset.def });
    return token;
  };

  const customAesthetics = selectedAesthetics.filter(
    (v) => !AESTHETIC_PRESETS.some((p) => p.id === normToken(v))
  );
  const customPalettes = selectedPalettes.filter(
    (v) => !PALETTE_PRESETS.some((p) => p.id === normToken(v))
  );

  return (
    <AccordionItem value="style" className="p-3 border border-border rounded-[12px] bg-white overflow-hidden shadow-sm hover:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.08)] hover:border-primary-brand hover:bg-primary-shadow transition-all duration-300">
      <AccordionTrigger className="hover:no-underline focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none py-0">
        <div className="flex items-center gap-4 text-start">
          <div className="p-2.5 rounded-xl bg-[hsl(210_80%_95%)] text-[hsl(210_80%_45%)] dark:bg-[hsl(210_30%_18%)] dark:text-[hsl(210_80%_65%)] shrink-0 transition-transform duration-200">
            <Palette className="h-5 w-5" />
          </div>
          <div>
            <span className="text-[13px] font-bold block text-dark-brand">
              {t('profile.styleProfile')}
            </span>
            <span className="text-[11px] text-text-brand font-semibold block normal-case">
              {t('profile.styleProfileDesc', { defaultValue: 'Aesthetics, color palette preferences, things to avoid, and conservativeness' })}
            </span>
          </div>
        </div>
      </AccordionTrigger>
      <AccordionContent className="border-t border-border space-y-2.5 pt-3 pb-0 mt-2.5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <Field label={t('profile.aesthetics')} htmlFor="f-aesthetics">
            <div className="flex flex-wrap gap-1.5" data-testid="settings-aesthetics">
              {AESTHETIC_PRESETS.map((opt) => {
                const active = selectedAestheticNorms.has(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleToken('aesthetics', selectedAesthetics, opt.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'bg-primary-brand text-white border-primary-brand'
                        : 'bg-secondary/50 text-text-brand border-border hover:border-primary-brand/60'
                    }`}
                  >
                    {t(opt.key, { defaultValue: opt.def })}
                  </button>
                );
              })}
              {customAesthetics.map((raw) => (
                <button
                  key={raw}
                  type="button"
                  onClick={() => toggleToken('aesthetics', selectedAesthetics, raw)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-primary-brand text-white border-primary-brand"
                >
                  <span>{labelForAesthetic(raw)}</span>
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          </Field>
          <Field label={t('profile.colorPalette')} htmlFor="f-palette">
            <div className="flex flex-wrap gap-1.5" data-testid="settings-palette">
              {PALETTE_PRESETS.map((opt) => {
                const active = selectedPaletteNorms.has(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleToken('color_palette', selectedPalettes, opt.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'bg-primary-brand text-white border-primary-brand'
                        : 'bg-secondary/50 text-text-brand border-border hover:border-primary-brand/60'
                    }`}
                  >
                    {t(opt.key, { defaultValue: opt.def })}
                  </button>
                );
              })}
              {customPalettes.map((raw) => (
                <button
                  key={raw}
                  type="button"
                  onClick={() => toggleToken('color_palette', selectedPalettes, raw)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border bg-primary-brand text-white border-primary-brand"
                >
                  <span>{labelForPalette(raw)}</span>
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Field label={t('profile.avoid')} htmlFor="f-avoid">
            <Input
              id="f-avoid"
              value={form.avoid}
              onChange={(e) => setField('avoid', e.target.value)}
              placeholder={t('profile.avoidPlaceholder')}
              data-testid="settings-avoid"
            />
          </Field>
          <Field label={t('profile.conservativeness')}>
            <Select
              value={form.dress_conservativeness}
              onValueChange={(v) => setField('dress_conservativeness', v)}
            >
              <SelectTrigger data-testid="settings-conservativeness">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">{t('profile.conservLow')}</SelectItem>
                <SelectItem value="moderate">{t('profile.conservModerate')}</SelectItem>
                <SelectItem value="high">{t('profile.conservHigh')}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}