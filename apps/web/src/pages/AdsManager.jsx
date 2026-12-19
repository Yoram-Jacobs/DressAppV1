import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Loader2,
  Trash2,
  Pause,
  Play,
  Save,
  X,
  AlertTriangle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Wallet, CreditCard } from 'lucide-react';
import PrivacyBanner from '../assets/img/inner6.webp';
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
import noexpert from "../assets/img/noexpert.svg";
const DEFAULT_CREATIVE = {
  headline: '',
  body: '',
  image_url: '',
  cta_label: '',
  cta_url: '',
};

const DEFAULT_CAMPAIGN = {
  name: '',
  profession: '',
  creative: { ...DEFAULT_CREATIVE },
  daily_budget_cents: 0,
  bid_cents: 10,
  start_date: '',
  end_date: '',
  target_country: '',
  target_region: '',
  status: 'draft',
};

export default function AdsManager() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const isPro = !!user?.professional?.is_professional;

  useEffect(() => {
    const topupStatus = searchParams.get('topup_status');
    if (!topupStatus) return;
    if (topupStatus === 'success') {
      toast.success(t('credits.toppedUp', { defaultValue: 'Payment submitted! Credits will reflect momentarily.' }));
    } else if (topupStatus === 'failed') {
      toast.error(t('ads.saveFailed', { defaultValue: 'Payment was not completed. Please try again.' }));
    }
    const next = new URLSearchParams(searchParams);
    next.delete('topup_status');
    next.delete('topup_id');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, t]);

  const load = async () => {
    try {
      const res = await api.listMyAdCampaigns();
      setItems(res?.items || []);
    } catch {
      setItems([]);
    }
  };

  useEffect(() => {
    if (isPro) load();
    else setItems([]);
  }, [isPro]);

  const openNew = () => {
    setEditing({
      ...DEFAULT_CAMPAIGN,
      profession: user?.professional?.profession || '',
      target_country: user?.home_location?.country_code || '',
      target_region: user?.home_location?.city || '',
    });
    setOpen(true);
  };

  const openEdit = (c) => {
    setEditing({
      ...DEFAULT_CAMPAIGN,
      ...c,
      creative: { ...DEFAULT_CREATIVE, ...(c.creative || {}) },
    });
    setOpen(true);
  };

  const save = async () => {
    if (!editing?.name || !editing?.creative?.headline) {
      toast.error(t('ads.errorMissingFields', { defaultValue: 'Missing required fields' }));
      return;
    }
    setBusy(true);
    try {
      const body = {
        name: editing.name,
        profession: editing.profession || null,
        creative: {
          headline: editing.creative.headline,
          body: editing.creative.body || null,
          image_url: editing.creative.image_url || null,
          cta_label: editing.creative.cta_label || null,
          cta_url: editing.creative.cta_url || null,
        },
        daily_budget_cents: Number(editing.daily_budget_cents) || 0,
        bid_cents: Number(editing.bid_cents) || 0,
        start_date: editing.start_date || null,
        end_date: editing.end_date || null,
        target_country: editing.target_country || null,
        target_region: editing.target_region || null,
        status: editing.status || 'draft',
      };
      if (editing.id) {
        await api.patchAdCampaign(editing.id, body);
        toast.success(t('ads.campaignSaved'));
      } else {
        await api.createAdCampaign(body);
        toast.success(t('ads.campaignCreated'));
      }
      setOpen(false);
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('ads.saveFailed'));
    } finally {
      setBusy(false);
    }
  };

  const togglePause = async (c) => {
    const next = c.status === 'active' ? 'paused' : 'active';
    try {
      await api.patchAdCampaign(c.id, { status: next });
      toast.success(t('ads.campaignSaved'));
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('ads.saveFailed'));
    }
  };

  const remove = async (c) => {
    if (!window.confirm(`${t('ads.deleteCampaign')}?`)) return;
    try {
      await api.deleteAdCampaign(c.id);
      toast.success(t('ads.campaignDeleted'));
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('ads.saveFailed'));
    }
  };

  if (!isPro) {
    return (
      <>
        <section className="bg-accent-beige h-[100vh] flex justify-center items-center px-[40px] py-[40px]  max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
          <Card className="bg-white rounded-[12px] border border-border shadow-sm" data-testid="ads-gated">
            <CardContent className="p-8 text-center">
              <AlertTriangle className="h-8 w-8 mx-auto text-destructive mb-4" />
              <h1 className="text-[20px] font-bold text-dark-brand">{t('ads.title')}</h1>
              <p className="text-[14px] font-semibold text-text-brand max-w-md mx-auto">
                {t('ads.onlyProfessionals')}
              </p>
              <div className="mt-4">
                <Button asChild  data-testid="ads-go-profile">
                  <Link to="/me">{t('nav.settings')}</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>
      </>
    );
  }
  return (
    <>
      {/* Banner Section */}
      <PageHeroBanner image={PrivacyBanner}>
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
                {t('ads.title')}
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
                {t('ads.subtitle')}
              </p>
              <div className="">
                <Button onClick={openNew} className="!gap-1" data-testid="ads-new-btn">
                  <Plus className="h-4 w-4" />
                  {t('ads.newCampaign')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className="bg-accent-beige px-[40px] py-[40px]  max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]">
        {items === null ? (
          <div className="flex items-center justify-center py-20 text-primary-brand">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            <CreditBalanceCard />
            {items.length === 0 ? (
              <Card className="bg-white rounded-[12px] shadow-[0_12px_35px_rgba(27,45,35,0.06)] mt-4" data-testid="ads-empty">
                <CardContent className="p-10 text-center">
                  <div className="flex items-center justify-center mb-0">
                    <img src={noexpert} className="h-[250px] object-cover" alt="" />
                  </div>
                  <p className="text-text-brand text-[14px] font-semibold">{t('ads.empty')}</p>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3 mt-4" data-testid="ads-list">
                {items.map((c) => (
                  <AdCampaignRow
                    key={c.id}
                    campaign={c}
                    onEdit={() => openEdit(c)}
                    onToggle={() => togglePause(c)}
                    onDelete={() => remove(c)}
                  />
                ))}
              </div>
            )}
          </>
        )}
        {/* Campaign editor dialog */}
        <Dialog open={open} onOpenChange={(v) => { if (!v) { setOpen(false); setEditing(null); } }}>
          <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto">
            <DialogTitle>{editing?.id ? t('ads.editCampaign') : t('ads.newCampaign')}</DialogTitle>
            {editing && <AdCampaignForm form={editing} onChange={setEditing} />}
            <DialogFooter>
              <Button
                variant="outline"
                className="!gap-1"
                onClick={() => { setOpen(false); setEditing(null); }}
              >
                <X className="h-4 w-4" /> {t('common.cancel', { defaultValue: 'Cancel' })}
              </Button>
              <Button onClick={save} disabled={busy} data-testid="ads-save-btn">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : (<><Save className="h-4 w-4" /> {t('ads.saveCampaign')}</>)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
    </>
  );
}

function AdCampaignRow({ campaign: c, onEdit, onToggle, onDelete }) {
  const { t } = useTranslation();
  const metrics = useMemo(
    () => ({
      impressions: c.impressions || 0,
      clicks: c.clicks || 0,
      spent: ((c.spent_cents || 0) / 100).toFixed(2),
    }),
    [c],
  );

  return (
    <Card
      className="rounded-[12px] shadow-sm bg-white border border-border"
      data-testid={`ads-row-${c.id}`}
    >
      <CardContent className="p-5">
        <div className="flex items-start gap-4 flex-wrap md:flex-nowrap">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-lg truncate">{c.name}</h3>
              <Badge variant="outline" className="rounded-full text-[10px] bg-card">
                {t(`ads.status_${c.status}`, { defaultValue: c.status })}
              </Badge>
              {c.target_country && (
                <Badge variant="outline" className="rounded-full text-[10px] bg-card">
                  {c.target_country}{c.target_region ? ` · ${c.target_region}` : ''}
                </Badge>
              )}
            </div>
            <div className="mt-1 text-sm font-medium truncate">
              {c.creative?.headline}
            </div>
            {c.creative?.body && (
              <div className="text-xs text-muted-foreground truncate">
                {c.creative.body}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span><b className="text-foreground">{metrics.impressions}</b> {t('ads.metrics.impressions')}</span>
              <span><b className="text-foreground">{metrics.clicks}</b> {t('ads.metrics.clicks')}</span>
              <span><b className="text-foreground">{metrics.spent}</b> {t('ads.metrics.spent')} ¢</span>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              onClick={onToggle}
              data-testid={`ads-row-${c.id}-toggle`}
            >
              {c.status === 'active' ? (
                <><Pause className="h-3.5 w-3.5 me-1" /> {t('ads.pause')}</>
              ) : (
                <><Play className="h-3.5 w-3.5 me-1" /> {t('ads.resume')}</>
              )}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              onClick={onEdit}
              data-testid={`ads-row-${c.id}-edit`}
            >
              {t('common.edit')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-lg text-rose-700"
              onClick={onDelete}
              data-testid={`ads-row-${c.id}-delete`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function AdCampaignForm({ form, onChange }) {
  const { t } = useTranslation();
  const set = (patch) => onChange({ ...form, ...patch });
  const setCreative = (patch) =>
    onChange({ ...form, creative: { ...form.creative, ...patch } });

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <Label>{t('ads.campaignName')}</Label>
          <Input
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
            data-testid="ads-form-name"
          />
        </div>
        <div>
          <Label>{t('ads.profession')}</Label>
          <Input
            value={form.profession || ''}
            onChange={(e) => set({ profession: e.target.value })}
            data-testid="ads-form-profession"
          />
        </div>
      </div>
      <div className="">
        <Label>{t('ads.creative.title')}</Label>
        <Input
          value={form.creative.headline}
          onChange={(e) => setCreative({ headline: e.target.value })}
          placeholder={t('ads.creative.headline')}
          data-testid="ads-form-headline"
        />
        <Textarea
          rows={2}
          value={form.creative.body || ''}
          onChange={(e) => setCreative({ body: e.target.value })}
          placeholder={t('ads.creative.body')}
          data-testid="ads-form-body"
        />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <Input
            value={form.creative.image_url || ''}
            onChange={(e) => setCreative({ image_url: e.target.value })}
            placeholder={t('ads.creative.imageUrl')}
          />
          <Input
            value={form.creative.cta_label || ''}
            onChange={(e) => setCreative({ cta_label: e.target.value })}
            placeholder={t('ads.creative.ctaLabel')}
          />
          <Input
            value={form.creative.cta_url || ''}
            onChange={(e) => setCreative({ cta_url: e.target.value })}
            placeholder={t('ads.creative.ctaUrl')}
            className="md:col-span-2"
          />
        </div>
      </div>
      <div className="">
        <Label>{t('ads.budget.title')}</Label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{t('ads.budget.daily')}</Label>
            <Input
              type="number"
              min="0"
              value={form.daily_budget_cents}
              onChange={(e) => set({ daily_budget_cents: e.target.value })}
              data-testid="ads-form-daily-budget"
            />
          </div>
          <div>
            <Label>{t('ads.budget.bid')}</Label>
            <Input
              type="number"
              min="0"
              value={form.bid_cents}
              onChange={(e) => set({ bid_cents: e.target.value })}
              data-testid="ads-form-bid"
            />
          </div>
        </div>
        <div className="text-[12px] font-semibold text-text-brand">{t('ads.budget.hint')}</div>
      </div>
      <div className="">
        <Label>{t('ads.schedule.title')}</Label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{t('ads.schedule.start')}</Label>
            <Input
              type="date"
              value={form.start_date || ''}
              onChange={(e) => set({ start_date: e.target.value })}
            />
          </div>
          <div>
            <Label>{t('ads.schedule.end')}</Label>
            <Input
              type="date"
              value={form.end_date || ''}
              onChange={(e) => set({ end_date: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="">
        <Label>{t('ads.targeting.title')}</Label>
        <div className="grid grid-cols-2 gap-3">
          <Input
            value={form.target_country || ''}
            onChange={(e) => set({ target_country: e.target.value })}
            placeholder={t('ads.targeting.country')}
            data-testid="ads-form-country"
          />
          <Input
            value={form.target_region || ''}
            onChange={(e) => set({ target_region: e.target.value })}
            placeholder={t('ads.targeting.region')}
            data-testid="ads-form-region"
          />
        </div>
      </div>
      <div className="">
        <Label>{t('ads.statusLabel')}</Label>
        <Select value={form.status || 'draft'} onValueChange={(v) => set({ status: v })}>
          <SelectTrigger data-testid="ads-form-status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['draft', 'active', 'paused', 'ended'].map((s) => (
              <SelectItem key={s} value={s}>
                {t(`ads.status_${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

// --- Credit balance + top-up card ---
function CreditBalanceCard() {
  const { t } = useTranslation();
  const [balance, setBalance] = useState(null);
  const [open, setOpen] = useState(false);
  const [currency, setCurrency] = useState('USD');

  const reload = useCallback(async () => {
    try {
      const res = await api.creditsBalance(currency);
      setBalance(res);
    } catch {
      setBalance({ currency, balance_cents: 0 });
    }
  }, [currency]);

  useEffect(() => {
    reload();
  }, [reload]);

  const display = balance ? (balance.balance_cents / 100).toFixed(2) : '—';

  return (
    <>
      <Card
        className="bg-white rounded-[12px] shadow-sm border border-border"
        data-testid="credit-balance-card"
      >
        <CardContent className="p-5 flex items-center gap-4 flex-wrap max-[480px]:flex-col max-[480px]:items-start">
          <div className="h-12 w-12 rounded-full bg-primary-shadow text-primary-brand inline-flex items-center justify-center shrink-0">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] text-primary-brand font-semibold">
              {t('credits.balanceLabel')}
            </div>
            <div
              className="font-bold text-[20px] text-dark-brand"
              data-testid="credit-balance-amount"
            >
              {balance?.currency || currency} {display}
            </div>
            <div className="text-[12px] text-text-brand font-semibold">
              {t('credits.balanceHint')}
            </div>
          </div>
          <Button
            onClick={() => setOpen(true)}
            className="!gap-1"
            data-testid="credit-topup-open-btn"
          >
            <Plus className="h-4 w-4" />
            {t('credits.topup')}
          </Button>
        </CardContent>
      </Card>
      <TopupDialog
        open={open}
        onOpenChange={setOpen}
        currency={currency}
        onCurrencyChange={setCurrency}
        onTopped={reload}
      />
    </>
  );
}

function TopupDialog({ open, onOpenChange, currency, onCurrencyChange, onTopped }) {
  const { t } = useTranslation();
  const [pack, setPack] = useState('25');
  const [custom, setCustom] = useState('');
  const [phase, setPhase] = useState('idle'); // idle | busy | success
  const presets = [
    { id: '10', label: '$10' },
    { id: '25', label: '$25' },
    { id: '50', label: '$50' },
    { id: 'custom', label: t('credits.custom') },
  ];

  useEffect(() => {
    if (!open) {
      setPack('25');
      setCustom('');
      setPhase('idle');
    }
  }, [open]);

  const customCents = Math.round(parseFloat(custom || '0') * 100);
  const canPay =
    pack !== 'custom' ? true : customCents >= 100 && customCents <= 100000;

  const handleCheckout = async () => {
    if (!canPay || phase === 'busy') return;
    setPhase('busy');
    try {
      const body = { pack, currency };
      if (pack === 'custom') body.custom_amount_cents = customCents;
      const res = await api.creditsTopupCreate(body);
      const checkoutUrl = res?.payment_url || res?.approve_url;
      if (!checkoutUrl) {
        throw new Error(t('ads.saveFailed', { defaultValue: 'Could not start checkout.' }));
      }
      onTopped?.();
      window.location.assign(checkoutUrl);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      const msg =
        typeof detail === 'string' && detail.trim()
          ? detail
          : detail?.message || err?.message || t('ads.saveFailed', { defaultValue: 'Payment failed. Please try again.' });
      toast.error(msg);
      setPhase('idle');
    }
  };

  const amountLabel =
    pack === 'custom'
      ? customCents > 0
        ? `${t('credits.topup')} — ${currency} ${(customCents / 100).toFixed(2)}`
        : t('credits.topup')
      : `${t('credits.topup')} — ${currency} ${pack}.00`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle>{t('credits.topupTitle')}</DialogTitle>
        <div className="space-y-4">
          <div>
            <Label>{t('credits.currency')}</Label>
            <Select value={currency} onValueChange={onCurrencyChange}>
              <SelectTrigger data-testid="topup-currency">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['USD', 'EUR', 'GBP', 'ILS', 'AUD', 'CAD'].map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>{t('credits.pack')}</Label>
            <div className="grid grid-cols-4 gap-2 mt-1">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPack(p.id)}
                  className={`rounded-full text-text-brand font-semibold border px-3 py-2 text-[12px] text-center transition-colors ${pack === p.id
                    ? 'border-primary-brand bg-white text-primary-brand'
                    : 'border-border hover:bg-secondary'
                    }`}
                  data-testid={`topup-pack-${p.id}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
          {pack === 'custom' && (
            <div>
              <Label>{t('credits.customAmount')}</Label>
              <Input
                type="number"
                min="1"
                max="1000"
                step="1"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                className=""
                data-testid="topup-custom-amount"
              />
            </div>
          )}
          <div className="">
            <Button
              type="button"
              onClick={handleCheckout}
              disabled={!canPay || phase === 'busy' || phase === 'success'}
              className="w-full rounded-xl bg-brand text-brand-foreground hover:bg-brand/90 font-semibold shadow-sm"
              data-testid="topup-checkout-button"
            >
              {phase === 'busy' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <CreditCard className="h-4 w-4 me-2" />
                  {amountLabel}
                </>
              )}
            </Button>
            <div className="text-[12px] text-text-brand font-semibold mt-2 text-center">
              {t('credits.atzmaiDisclosure', { defaultValue: 'Secure checkout via Atzmai Sachir. Invoice & receipt issued automatically.' })}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button
            onClick={() => onOpenChange(false)}
          >
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
