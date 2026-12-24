import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { Loader2, ArrowLeft } from 'lucide-react';
import { resolveCanonicalCategoryValue, labelForItemCategory } from '@/lib/taxonomy';
import { bestImageUrl } from '@/lib/itemImage';
import PricingBanner from '../assets/img/inner6.webp';
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
import { formatCurrency } from '@/lib/currency';
import { getDefaultCurrency, normalizeCurrency } from '@dressapp/api-client';
import { ALL_CURRENCY_OPTIONS } from '@/lib/garmentFormModel';
import { useAuth } from '@/lib/auth';
const fmt = (cents, cur = 'USD') => formatCurrency(cents, cur);

/**
 * Build a starter listing description from the closet item's analysis.
 * The user can edit it freely; we just give them a sensible draft so
 * they don't face a blank textarea.
 *
 * Picks the best signals the item has, in order of usefulness:
 *  brand → notes → caption → composed sentence from key fields.
 */
function deriveDescription(item) {
  if (!item) return '';
  // Power user already wrote something — use it.
  if (typeof item.notes === 'string' && item.notes.trim()) return item.notes.trim();
  // Item-level caption from the LLM (a polished one-liner).
  if (typeof item.caption === 'string' && item.caption.trim()) return item.caption.trim();
  // Otherwise compose from structured fields. Filter out null/empty so
  // we don't end up with awkward "  ,  " separators.
  const bits = [
    item.brand,
    item.material,
    item.fit,
    item.pattern,
    item.style,
  ]
    .map((b) => (typeof b === 'string' ? b.trim() : ''))
    .filter(Boolean);
  if (!bits.length) return '';
  return bits.join(' · ');
}

/**
 * Translate a closet item's wear/condition hint into the listing's
 * condition enum. Defaults to ``like_new`` (matches the form's default)
 * when the item has no condition signal.
 */
function deriveCondition(item) {
  if (!item) return null;
  const raw = (item.condition || item.wear || '').toString().toLowerCase();
  if (!raw) return null;
  if (raw.includes('new with tag') || raw.includes('nwt') || raw === 'new') return 'new';
  if (raw.includes('like') || raw.includes('excellent') || raw.includes('mint'))
    return 'like_new';
  if (raw.includes('good') || raw.includes('gently') || raw.includes('used'))
    return 'good';
  if (raw.includes('fair') || raw.includes('worn') || raw.includes('vintage'))
    return 'fair';
  return null;
}

function LinkedItemThumb({ item, fallbackText }) {
  const [hasError, setHasError] = useState(false);
  const src = !hasError ? bestImageUrl(item) : null;

  if (src) {
    return (
      <img
        src={src}
        alt={item?.title || 'Closet item'}
        onError={() => setHasError(true)}
        className="h-full w-full object-cover"
        data-testid="listing-linked-item-thumb"
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center text-text-brand gap-1 p-1">
      <i className="fa-solid fa-image text-[12px]"></i>
      <span className="text-[9px] text-text-brand line-clamp-1 text-center">{fallbackText}</span>
    </div>
  );
}

export default function CreateListing() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const initialItem = params.get('itemId') || params.get('item_id');
  const [closet, setCloset] = useState([]);
  const [form, setForm] = useState({
    closet_item_id: initialItem || '',
    source: 'Shared',
    mode: 'sell',
    title: '',
    description: '',
    category: 'base_layer',
    size: '',
    condition: 'like_new',
    currency: getDefaultCurrency(user),
    list_price_cents: 2500,
    // Raw user-typed string. Kept in sync with list_price_cents so the
    // input preserves what the user actually typed (e.g. "12.5") instead
    // of reformatting on every keystroke.
    list_price_input: '25',
    // Wave 3 — optional shipping fee. 0 = "local pickup only" (which
    // is the default and what DressApp's environmental ethos nudges
    // toward). Users can opt in to a fee when posting something that
    // must be shipped (e.g. across continents).
    shipping_fee_cents: 0,
    shipping_fee_input: '',
    fits_seller_body: true,
    notes: '',
  });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [existingListingId, setExistingListingId] = useState(null);
  const [notesEdited, setNotesEdited] = useState(false);

  useEffect(() => {
    api.listCloset({ limit: 2000 }).then((r) => setCloset(r.items || [])).catch(() => { });
  }, []);

  // ---------- derive listing fields from the linked closet item ----------
  // Fires whenever the linked item changes (URL param OR Select change),
  // so opening "Sell this" from a closet card lands on a form that's
  // already filled in: title, description, size, category, condition,
  // and a sensible price suggestion based on the user's purchase price.
  // We always overwrite — the user explicitly picked an item to list,
  // so they expect that item's data, not whatever leftover state was in
  // the form.
  useEffect(() => {
    if (!form.closet_item_id || closet.length === 0) return;
    const it = closet.find((c) => c.id === form.closet_item_id);
    if (!it) return;
    setForm((f) => {
      const patch = {
        ...f,
        title: it.title || it.name || f.title,
        category: resolveCanonicalCategoryValue(it) || f.category,
        size: it.size || f.size,
        description: deriveDescription(it) || f.description,
        condition: deriveCondition(it) || f.condition,
        currency: it.currency ? normalizeCurrency(it.currency) : f.currency,
        notes: typeof it.notes === 'string' ? it.notes : f.notes,
      };
      // Price: suggest the user's recorded purchase price as a starting
      // point. Don't overwrite if the user already typed their own.
      const wasUserTyped = f.list_price_input && f.list_price_input !== '25';
      if (!wasUserTyped && Number(it.price_cents) > 0) {
        const cents = Number(it.price_cents);
        patch.list_price_cents = cents;
        patch.list_price_input = (cents / 100).toFixed(2).replace(/\.00$/, '');
      }
      return patch;
    });
    setNotesEdited(false);
    const linkedListingId = it.auto_listing_id || it.listing_id || null;
    if (!linkedListingId) {
      setExistingListingId(null);
      return;
    }
    let cancelled = false;
    api
      .getListing(linkedListingId)
      .then((existing) => {
        if (cancelled || !existing || existing.status !== 'active') {
          if (!cancelled) setExistingListingId(null);
          return;
        }
        setExistingListingId(existing.id);
        const fm = existing.financial_metadata || {};
        setForm((f) => {
          const next = {
            ...f,
            source: existing.source || f.source,
            mode: existing.mode || f.mode,
            title: existing.title || f.title,
            description: existing.description ?? f.description,
            category: existing.category || f.category,
            size: existing.size ?? f.size,
            condition: existing.condition || f.condition,
            currency: fm.currency ? normalizeCurrency(fm.currency) : f.currency,
            notes: typeof existing.notes === 'string' ? existing.notes : f.notes,
            fits_seller_body:
              typeof existing.fits_seller_body === 'boolean'
                ? existing.fits_seller_body
                : f.fits_seller_body,
          };
          if (Number(fm.list_price_cents) > 0) {
            const pc = Number(fm.list_price_cents);
            next.list_price_cents = pc;
            next.list_price_input = (pc / 100).toFixed(2).replace(/\.00$/, '');
          }
          if (Number.isFinite(Number(existing.shipping_fee_cents))) {
            const sc = Math.max(0, Number(existing.shipping_fee_cents));
            next.shipping_fee_cents = sc;
            next.shipping_fee_input = sc > 0 ? (sc / 100).toFixed(2).replace(/\.00$/, '') : '';
          }
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) setExistingListingId(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.closet_item_id, closet]);

  useEffect(() => {
    if (!form.list_price_cents) { setPreview(null); return; }
    api.feePreview(form.list_price_cents).then(setPreview).catch(() => setPreview(null));
  }, [form.list_price_cents]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = {
        closet_item_id: form.closet_item_id || null,
        source: form.source,
        mode: form.mode,
        title: form.title,
        description: form.description || null,
        category: form.category,
        size: form.size || null,
        condition: form.condition,
        images: [],
        list_price_cents: Number(form.list_price_cents) || 0,
        shipping_fee_cents: Number(form.shipping_fee_cents) || 0,
        fits_seller_body: form.source === 'Retail' ? false : Boolean(form.fits_seller_body),
        currency: normalizeCurrency(form.currency || getDefaultCurrency(user)),
      };
      if (notesEdited) {
        body.notes = form.notes;
      }
      const linked = closet.find((c) => c.id === form.closet_item_id);
      const imageOf = (it) =>
        bestImageUrl(it) ||
        it?.reconstruct_image_url ||
        it?.reconstructed_image_url ||
        it?.clean_image_url ||
        it?.cutout_url ||
        it?.thumbnail_data_url ||
        it?.image_url ||
        it?.segmented_image_url ||
        it?.original_image_url;
      const groupMembers = linked?.group_id
        ? closet
            .filter((c) => c && c.group_id === linked.group_id)
            .sort((a, b) => (a.group_role === 'host' ? 0 : 1) - (b.group_role === 'host' ? 0 : 1))
        : linked
          ? [linked]
          : [];
      const seenUrls = new Set();
      const groupImages = [];
      for (const member of groupMembers) {
        const u = imageOf(member);
        if (u && !seenUrls.has(u)) {
          seenUrls.add(u);
          groupImages.push(u);
        }
      }
      if (groupImages.length > 0) {
        body.images = groupImages;
      }
      if (existingListingId) {
        const updateBody = {
          source: body.source,
          mode: body.mode,
          title: body.title,
          description: body.description,
          category: body.category,
          size: body.size,
          condition: body.condition,
          images: body.images,
          list_price_cents: body.list_price_cents,
          currency: body.currency,
          shipping_fee_cents: body.shipping_fee_cents,
          fits_seller_body: body.fits_seller_body,
        };
        if (notesEdited) {
          updateBody.notes = form.notes;
        }
        await api.updateListing(existingListingId, updateBody);
      } else {
        await api.createListing(body);
      }
      toast.success(t('createListing.created'));
      // Per UX spec: after publishing, take the user back to the
      // marketplace landing so they see their listing in the feed
      // rather than a deep-linked detail page.
      nav('/market');
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('createListing.createFailed'));
    } finally { setBusy(false); }
  };

  return (
    <>
      {/* Banner Section */}
      <PageHeroBanner image={PricingBanner}>
        <div className="relative z-10 w-full">
          <div
            className="
                  px-10 py-20
                   max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]
                "
          >
            <div className="max-w-[520px]">
              {/* <span>{t('profile.accountLabel')}</span> */}
              {/* Title */}
              <h1
                className="
                      m-0 mb-0
                      text-[40px] leading-[40px]
                      font-bold
                      tracking-normal
                      text-white
                      max-[767px]:text-[30px]
                max-[480px]:text-[20px]
                max-[480px]:leading-[30px]
                max-[480px]:mb-3
                    "
              >
                {t('createListing.title')}
              </h1>
              {/* Description */}
              <p
                className="
                      my-5
                      max-w-[450px]
                      text-[14px]
                      leading-6
                      tracking-[0.5px]
                      text-white/60
                      max-[767px]:max-w-full
                      max-[767px]:mt-[15px]
                    "
              >
                {t('createListing.feeSubtitle')}
              </p>

            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className="bg-accent-beige px-[40px] py-[40px]  max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
        <button onClick={() => nav(-1)} className="inline-flex items-center text-[14px] font-bold text-dark-brand mb-5 hover:text-primary-brand">
          <ArrowLeft className="h-4 w-4 me-1 rtl:rotate-180" /> {t('common.back')}
        </button>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="md:col-span-2 rounded-[12px] bg-white border border-border shadow-sm">
            <CardContent className="p-5">
              <form onSubmit={submit} className="space-y-4" data-testid="create-listing-form">
                <div>
                  <Label>{t('createListing.linkItem')}</Label>
                  <Select value={form.closet_item_id || 'none'} onValueChange={(v) => setForm({ ...form, closet_item_id: v === 'none' ? '' : v })}>
                    <SelectTrigger data-testid="listing-closet-select"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t('createListing.linkNone')}</SelectItem>
                      {closet.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {/* Visual confirmation of the linked closet item.
                    Uses the reconstructed/clean image / cached thumbnail. */}
                  {(() => {
                    const linkedItem = closet.find((c) => c.id === form.closet_item_id);
                    if (!linkedItem) return null;

                    return (
                      <div
                        className="mt-3 flex items-center gap-3 rounded-[12px] border border-border p-3 bg-primary-shadow"
                        data-testid="listing-linked-item-preview"
                      >
                        <div className="h-16 w-16 flex-shrink-0 overflow-hidden rounded-[12px] bg-accent-beige border border-border flex items-center justify-center">
                          <LinkedItemThumb item={linkedItem} fallbackText={t('createListing.linkNone')} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-[14px] font-bold"
                            data-testid="listing-linked-item-title"
                          >
                            {linkedItem.title || linkedItem.name || '—'}
                          </div>
                          {linkedItem.category && (
                            <div className="truncate text-[12px] text-text-brand font-semibold">
                              {labelForItemCategory(linkedItem, t)}
                              {linkedItem.size ? ` · ${linkedItem.size}` : ''}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t('createListing.source')}</Label>
                    <Select value={form.source} onValueChange={(v) => setForm({ ...form, source: v })}>
                      <SelectTrigger data-testid="listing-source-select"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Shared">{t('createListing.sourceShared')}</SelectItem>
                        <SelectItem value="Retail">{t('createListing.sourceRetail')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>{t('createListing.mode')}</Label>
                    <Select value={form.mode} onValueChange={(v) => setForm({ ...form, mode: v })}>
                      <SelectTrigger data-testid="listing-mode-select"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sell">{t('createListing.modeSell')}</SelectItem>
                        <SelectItem value="rent">{t('createListing.modeRent', { defaultValue: 'Rent' })}</SelectItem>
                        <SelectItem value="swap">{t('createListing.modeSwap')}</SelectItem>
                        <SelectItem value="donate">{t('createListing.modeDonate')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div>
                  <Label>{t('createListing.titleField')}</Label>
                  <Input required value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    data-testid="listing-title-input" />
                </div>
                <div>
                  <Label>{t('createListing.descriptionField')}</Label>
                  <Textarea value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    rows={3} data-testid="listing-description-input" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t('createListing.sizeField')}</Label>
                    <Input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })}
                    data-testid="listing-size-input" />
                  </div>
                  <div>
                    <Label>{t('createListing.conditionField')}</Label>
                    <Select value={form.condition} onValueChange={(v) => setForm({ ...form, condition: v })}>
                      <SelectTrigger data-testid="listing-condition-select"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="new">{t('createListing.cond_new')}</SelectItem>
                        <SelectItem value="like_new">{t('createListing.cond_like_new')}</SelectItem>
                        <SelectItem value="good">{t('createListing.cond_good')}</SelectItem>
                        <SelectItem value="fair">{t('createListing.cond_fair')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <Label className="block leading-snug mb-1.5">
                      {t('itemDetail.edit.priceWithCurrency', {
                        currency: form.currency || 'USD',
                        defaultValue: `Price (${form.currency || 'USD'})`,
                      })}
                    </Label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={form.list_price_input}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw && !/^\d*([.,]\d{0,2})?$/.test(raw)) return;
                        const normalised = raw.replace(',', '.');
                        const cents =
                          normalised && !isNaN(parseFloat(normalised))
                            ? Math.max(0, Math.round(parseFloat(normalised) * 100))
                            : 0;
                        setForm({ ...form, list_price_input: raw, list_price_cents: cents });
                      }}
                      placeholder="0.00"
                      data-testid="listing-price-input"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label className="block leading-snug mb-1.5">
                      {t('itemDetail.edit.currency', { defaultValue: 'Currency' })}
                    </Label>
                    <Select
                      value={normalizeCurrency(form.currency || 'USD')}
                      onValueChange={(v) => setForm({ ...form, currency: normalizeCurrency(v) })}
                    >
                      <SelectTrigger data-testid="listing-currency-select">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ALL_CURRENCY_OPTIONS.map((cur) => (
                          <SelectItem key={cur} value={cur}>
                            {cur}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Wave 3 — optional shipping fee. We lead with the
                  community-first ethos so the default (0) feels
                  intentional, not lazy. */}
                <div className="border border-border p-3 bg-primary-shadow rounded-[12px]" data-testid="listing-shipping-block">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-3">
                    <Label className="mb-0" htmlFor="listing-shipping-input">
                      {t('createListing.shippingFee', { defaultValue: 'Shipping fee (optional)' })}
                    </Label>
                    <span className="text-[12px] text-primary-brand font-semibold">
                      {t('pages.createListing.prefer_local_pickup')}
                    </span>
                  </div>
                  <Input
                    id="listing-shipping-input"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.shipping_fee_input}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw && !/^\d*([.,]\d{0,2})?$/.test(raw)) return;
                      const normalised = raw.replace(',', '.');
                      const cents =
                        normalised && !isNaN(parseFloat(normalised))
                          ? Math.max(0, Math.round(parseFloat(normalised) * 100))
                          : 0;
                      setForm({ ...form, shipping_fee_input: raw, shipping_fee_cents: cents });
                    }}
                    placeholder="0.00"
                    data-testid="listing-shipping-input"
                    className="mb-0"
                  />
                  <p className="text-[12px] text-text-brand mt-1.5 font-semibold italic">
                    {t('pages.createListing.leave_at')} <strong>0</strong> {t('pages.createListing.to_encourage_neighbours_to_meet')}
                  </p>
                </div>

                {form.source !== 'Retail' && (
                  <div className="space-y-2.5">
                    <label
                      className="flex items-start gap-2.5 p-3 rounded-[12px] border border-border bg-secondary/10 cursor-pointer"
                      data-testid="listing-fits-seller-body-row"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(form.fits_seller_body)}
                        onChange={(e) => setForm({ ...form, fits_seller_body: e.target.checked })}
                        className="mt-0.5 h-4 w-4 rounded accent-[var(--primary-color)]"
                        data-testid="listing-fits-seller-body-checkbox"
                      />
                      <span className="text-xs leading-snug">
                        <span className="font-bold text-dark-brand block">
                          {t('market.fitsSellerBodyLabel', {
                            defaultValue: 'This item fits my body measurements',
                          })}
                        </span>
                        <span className="text-text-brand font-medium">
                          {t('market.fitsSellerBodyHint', {
                            defaultValue:
                              'Helps buyers match across CN, EU, and US sizes without sharing your exact measurements. Uncheck for gifts or ill-fitting items.',
                          })}
                        </span>
                      </span>
                    </label>
                    {!form.fits_seller_body && (
                      <div
                        className="p-3 rounded-[12px] border border-border bg-white space-y-1.5"
                        data-testid="listing-size-notes-block"
                      >
                        <Label htmlFor="listing-size-notes-input" className="block text-xs font-bold text-dark-brand mb-0">
                          {t('itemDetail.edit.notes', { defaultValue: 'Notes' })}
                        </Label>
                        <p className="text-[11px] text-text-brand font-medium leading-snug">
                          {t('market.sizeDifferenceNotesHint', {
                            defaultValue:
                              'Describe size differences or fit notes (synced with your item details card).',
                          })}
                        </p>
                        <Textarea
                          id="listing-size-notes-input"
                          value={form.notes}
                          onChange={(e) => {
                            setNotesEdited(true);
                            setForm({ ...form, notes: e.target.value });
                          }}
                          rows={3}
                          placeholder={t('market.sizeDifferenceNotesPlaceholder', {
                            defaultValue:
                              'e.g. Runs one size small, tighter in the shoulders, fits EU 38...',
                          })}
                          data-testid="listing-size-notes-input"
                        />
                      </div>
                    )}
                  </div>
                )}
                <Button type="submit" disabled={busy || !form.title} className="w-full" data-testid="listing-publish-button">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t('createListing.publish')}
                </Button>
              </form>
            </CardContent>
          </Card>
          <Card className="rounded-[12px] bg-white border border-border shadow-sm h-fit" data-testid="marketplace-fee-breakdown">
            <CardContent className="p-5">
              <div className="text-[12px] text-primary-brand font-bold">{t('createListing.feePreview')}</div>
              <div className="text-[25px] text-dark-brand font-extrabold my-2" data-testid="fee-gross">{fmt(preview?.gross_cents || form.list_price_cents, form.currency)}</div>
              <dl className="mt-1 text-[12px] space-y-2 font-semibold">
                <div className="flex justify-between"><dt className="text-text-brand font-semibold">{t('itemDetail.edit.priceWithCurrency', { currency: form.currency || 'USD', defaultValue: `Price (${form.currency || 'USD'})` })}</dt><dd>{fmt(preview?.gross_cents || form.list_price_cents, form.currency)}</dd></div>
                <div className="flex justify-between"><dt className="text-text-brand font-semibold">{t('market.processingFee')}</dt><dd>− {fmt(preview?.stripe_fee_cents || 0, form.currency)}</dd></div>
                <div className="flex justify-between"><dt className="text-text-brand font-semibold">{t('transactions.platform7')}</dt><dd>− {fmt(preview?.platform_fee_cents || 0, form.currency)}</dd></div>
                <div className="flex justify-between font-semibold border-t border-border pt-2"><dt>{t('createListing.youReceive')}</dt><dd data-testid="fee-seller-net">{fmt(preview?.seller_net_cents || 0, form.currency)}</dd></div>
              </dl>
              <p className="text-[12px] text-text-brand mt-3 font-semibold">{t('createListing.feeFootnote')}</p>
            </CardContent>
          </Card>
        </div>
      </section>
    </>
  );
}
