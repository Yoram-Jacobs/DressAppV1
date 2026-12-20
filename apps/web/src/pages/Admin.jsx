import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ExploreBackButton } from '@/components/ExploreBackButton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from '@/components/ui/table';
import {
  RefreshCcw, Users as UsersIcon, ShoppingBag, Receipt, Activity, Sparkles,
  Settings, KeyRound, AlertTriangle, CheckCircle2, ShieldCheck, ShieldOff,
  Play, Search, TrendingUp, Zap, Clock, Filter, UserCheck,
  ChevronLeft, ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, campaignApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLocalStorageSync } from '@/lib/useLocalStorageSync';
import { useAdminStore, adminStore } from '@/lib/adminStore';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import PrivacyBanner from '../assets/img/inner6.webp';
import { PageHeroBanner } from '@/components/ui/PageHeroBanner';
import { formatCurrency } from '@/lib/currency';
import {
  formatUserCountry,
  formatUserLanguage,
  formatUserGender,
} from '@/lib/adminUserFormatters';
const fmtCents = (cents, cur = 'USD') => formatCurrency(cents, cur);
const fmtNum = (n) => new Intl.NumberFormat('en-US').format(n || 0);
const PROVIDER_TONE = {
  ok: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  warn: 'bg-amber-100 text-amber-900 border-amber-200',
  bad: 'bg-rose-100 text-rose-900 border-rose-200',
  idle: 'bg-slate-100 text-slate-800 border-slate-200',
};
const tone = (errorRate) => {
  if (errorRate === undefined || errorRate === null) return 'idle';
  if (errorRate === 0) return 'ok';
  if (errorRate < 0.2) return 'warn';
  return 'bad';
};
function AdminTableScroll({ children }) {
  const { t } = useTranslation();
  const scrollRef = useRef(null);
  const topScrollRef = useRef(null);
  const syncingRef = useRef(null);
  const [scrollState, setScrollState] = useState({
    overflows: false,
    canLeft: false,
    canRight: false,
    scrollWidth: 0,
  });

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const update = () => {
      const overflows = el.scrollWidth > el.clientWidth + 2;
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const pos = Math.abs(el.scrollLeft);
      const isRtl = getComputedStyle(el).direction === 'rtl';
      const canStart = pos > 2;
      const canEnd = pos < maxScroll - 2;
      setScrollState((prev) => {
        const next = {
          overflows,
          canLeft: isRtl ? canEnd : canStart,
          canRight: isRtl ? canStart : canEnd,
          scrollWidth: el.scrollWidth,
        };
        if (
          prev.overflows === next.overflows &&
          prev.canLeft === next.canLeft &&
          prev.canRight === next.canRight &&
          prev.scrollWidth === next.scrollWidth
        ) {
          return prev;
        }
        return next;
      });
    };

    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    if (ro) {
      ro.observe(el);
      const inner = el.firstElementChild;
      if (inner) {
        ro.observe(inner);
        if (inner.firstElementChild) ro.observe(inner.firstElementChild);
      }
    }
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);

    return () => {
      if (ro) ro.disconnect();
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [children]);

  const handleMainScroll = () => {
    if (syncingRef.current === 'top') return;
    syncingRef.current = 'main';
    if (topScrollRef.current && scrollRef.current) {
      topScrollRef.current.scrollLeft = scrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => {
      if (syncingRef.current === 'main') syncingRef.current = null;
    });
  };

  const handleTopScroll = () => {
    if (syncingRef.current === 'main') return;
    syncingRef.current = 'top';
    if (scrollRef.current && topScrollRef.current) {
      scrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
    requestAnimationFrame(() => {
      if (syncingRef.current === 'top') syncingRef.current = null;
    });
  };

  const scrollByAmount = (delta) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="rounded-[12px] border border-border overflow-hidden bg-white">
      {scrollState.overflows && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-primary-shadow/60 border-b border-border">
          <button
            type="button"
            onClick={() => scrollByAmount(-240)}
            disabled={!scrollState.canLeft}
            aria-label={t('common.scrollLeft', { defaultValue: 'Scroll left' })}
            className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded-md border border-border bg-white text-text-brand hover:bg-primary-shadow disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            className="flex-1 min-w-0 overflow-x-auto overflow-y-hidden"
            style={{ scrollbarWidth: 'auto', height: '14px' }}
            aria-hidden="true"
          >
            <div style={{ width: `${scrollState.scrollWidth}px`, height: '1px' }} />
          </div>
          <button
            type="button"
            onClick={() => scrollByAmount(240)}
            disabled={!scrollState.canRight}
            aria-label={t('common.scrollRight', { defaultValue: 'Scroll right' })}
            className="h-6 w-6 shrink-0 inline-flex items-center justify-center rounded-md border border-border bg-white text-text-brand hover:bg-primary-shadow disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <div
        ref={scrollRef}
        onScroll={handleMainScroll}
        className="w-full max-h-[70vh] overflow-auto touch-pan-x touch-pan-y"
        style={{ scrollbarWidth: 'auto', WebkitOverflowScrolling: 'touch' }}
      >
        {children}
      </div>
    </div>
  );
}
export default function Admin() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useLocalStorageSync('dressapp.admin.activeTab', 'overview');
  const isAdmin = (user?.roles || []).includes('admin');
  if (user && !isAdmin) return <Navigate to="/home" replace />;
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
                    "
              >
                {t('admin.title')}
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
                {t('admin.subtitle')}
              </p>
            </div>
          </div>
        </div>
      </PageHeroBanner>
      <section className="min-w-0 bg-accent-beige px-[40px] py-[40px] max-[991px]:px-[15px] max-[991px]:py-[30px]
            max-[767px]:px-[15px] max-[767px]:py-[30px]
            max-[480px]:px-[15px] max-[480px]:py-[30px]" data-testid="admin-page">
        <ExploreBackButton />
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full min-w-0">
          <TabsList
            className="
            inline-flex flex-wrap h-auto w-fit max-w-full
            bg-white rounded-full p-1.5 gap-1
            border border-border shadow-sm mb-5 max-[480px]:rounded-[12px]
          "
            data-testid="admin-tabs"
          >
            <TabsTrigger
              value="overview"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-overview"
            >
              {t('admin.overview')}
            </TabsTrigger>
            <TabsTrigger
              value="providers"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-providers"
            >
              {t('admin.providers')}
            </TabsTrigger>
            <TabsTrigger
              value="trends"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-trends"
            >
              {t('admin.trendScout')}
            </TabsTrigger>
            <TabsTrigger
              value="users"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-users"
            >
              {t('admin.users')}
            </TabsTrigger>
            <TabsTrigger
              value="listings"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-listings"
            >
              {t('admin.listings')}
            </TabsTrigger>
            <TabsTrigger
              value="transactions"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-transactions"
            >
              {t('admin.transactions')}
            </TabsTrigger>
            <TabsTrigger
              value="system"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-system"
            >
              {t('admin.system')}
            </TabsTrigger>
            <TabsTrigger
              value="campaigns"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-campaigns"
            >
              {t('campaigns.admin.queueTitle', { defaultValue: 'Campaign Queue' })}
            </TabsTrigger>
            <TabsTrigger
              value="funnel"
              className="
              rounded-full px-4 py-2 text-[12px] font-semibold
              text-text-brand transition-colors
              data-[state=active]:bg-primary-brand data-[state=active]:text-white data-[state=active]:shadow-none
            "
              data-testid="admin-tab-funnel"
            >
              {t('admin.funnelTitle', { defaultValue: 'Funnel & Conversion' })}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="min-w-0"><OverviewSection /></TabsContent>
          <TabsContent value="funnel" className="min-w-0"><FunnelSection /></TabsContent>
          <TabsContent value="providers" className="min-w-0"><ProvidersSection /></TabsContent>
          <TabsContent value="trends" className="min-w-0"><TrendScoutSection /></TabsContent>
          <TabsContent value="users" className="min-w-0"><UsersSection /></TabsContent>
          <TabsContent value="listings" className="min-w-0"><ListingsSection /></TabsContent>
          <TabsContent value="transactions" className="min-w-0"><TransactionsSection /></TabsContent>
          <TabsContent value="system" className="min-w-0"><SystemSection /></TabsContent>
          <TabsContent value="campaigns" className="min-w-0"><CampaignQueueTab /></TabsContent>
        </Tabs>
      </section>
    </>
  );
}
// -------------------- Overview --------------------
function OverviewSection() {
  const { t } = useTranslation();
  const { overview: data, loadingOverview: loading } = useAdminStore();

  const refresh = async (force = false) => {
    try {
      await adminStore.loadOverview({ force });
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('pages.admin.failed_to_load_overview', { defaultValue: 'Failed to load overview' }));
    }
  };

  useEffect(() => {
    refresh(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading || !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="admin-overview-loading">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-[calc(var(--radius)+6px)]" />
        ))}
      </div>
    );
  }

  const r = data.revenue_cents || {};
  const cards = [
    { label: t('admin.users', { defaultValue: 'Users' }), value: fmtNum(data.users.total), sub: t('pages.admin.new_users_24h', { defaultValue: '+{{count}} new in 24h', count: data.users.new_24h }), icon: UsersIcon, testid: 'admin-stat-users' },
    { label: t('pages.admin.closet_items'), value: fmtNum(data.closet_items.total), sub: t('pages.admin.across_all_users', { defaultValue: 'across all users' }), icon: Sparkles, testid: 'admin-stat-closet' },
    { label: t('admin.activeListings', { defaultValue: 'Active listings' }), value: fmtNum(data.listings.active), sub: t('pages.admin.total_count', { count: data.listings.total, defaultValue: '{{count}} total' }), icon: ShoppingBag, testid: 'admin-stat-listings' },
    { label: t('nav.transactions', { defaultValue: 'Transactions' }), value: fmtNum(data.transactions.total), sub: t('pages.admin.paid_count', { count: data.transactions.paid, defaultValue: '{{count}} paid' }), icon: Receipt, testid: 'admin-stat-transactions' },
    { label: t('pages.admin.gross_volume'), value: fmtCents(r.gross), sub: t('pages.admin.lifetime_paid_only', { defaultValue: 'lifetime, paid only' }), icon: Receipt, testid: 'admin-stat-gross' },
    { label: t('pages.admin.platform_fees'), value: fmtCents(r.platform_fee), sub: t('pages.admin.platform_fee_percent_sub', { defaultValue: '7% revenue' }), icon: Receipt, testid: 'admin-stat-platform-fee' },
    { label: t('pages.admin.stylist_24h'), value: fmtNum(data.stylist.messages_24h), sub: t('pages.admin.messages_this_week', { count: data.stylist.messages_7d, defaultValue: '{{count}} this week' }), icon: Activity, testid: 'admin-stat-stylist' },
    { label: t('pages.admin.trend_cards_live'), value: fmtNum(data.trend_scout.count), sub: t('pages.admin.todays_edition', { defaultValue: 'today’s edition' }), icon: Sparkles, testid: 'admin-stat-trend' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex">
        <Button variant="outline" onClick={refresh} className="!gap-1" data-testid="admin-overview-refresh">
          <RefreshCcw className="h-4 w-4" /> {t('stylist.refreshScout', { defaultValue: 'Refresh' })}
        </Button>
      </div>
      <div className='bg-white border border-border shadow-sm p-5 rounded-[12px]'>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="admin-overview-grid">
          {cards.map((c) => (
            <Card key={c.label} className="rounded-[12px] shadow-sm border border-border bg-white hover:border-primary-brand hover:bg-primary-shadow" data-testid={c.testid}>
              <CardContent className="p-3">
                <div className="flex items-start justify-between">
                  <div className=''>
                    <div className="text-[12px] text-text-brand font-semibold">{c.label}</div>
                    <div className="font-bold text-[25px] text-dark-brand">{c.value}</div>
                    <div className="text-[14px] text-text-brand font-semibold">{c.sub}</div>
                  </div>
                  <div className=''>
                    <c.icon className="h-10 w-10 p-3 rounded-full text-primary-brand bg-primary-shadow" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
      {data.funnel && <FunnelHighlights funnel={data.funnel} />}
      <ProvidersInline summary={data.providers || []} />
    </div>
  );
}

// -------------------- Funnel & Conversion Highlights --------------------
function FunnelHighlights({ funnel }) {
  const { t } = useTranslation();
  if (!funnel) return null;

  const uploads = funnel.uploads || {};
  const trials = funnel.trials || {};
  const conv = funnel.conversion || {};
  const inter = funnel.interactions || {};

  return (
    <div className="bg-white border border-border shadow-sm p-5 rounded-[12px] space-y-4" data-testid="admin-funnel-highlights">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="font-bold text-dark-brand text-[16px] flex items-center gap-2">
            <Filter className="h-4 w-4 text-primary-brand" />
            {t('admin.funnelTitle', { defaultValue: 'Funnel & Conversion Metrics' })}
          </h3>
          <p className="text-[12px] text-text-brand mt-0.5">
            {t('admin.funnelSubtitle', { defaultValue: 'Baseline upload completion rates vs. trial opt-ins & conversion lift' })}
          </p>
        </div>
        {conv.conversion_lift_percent !== undefined && (
          <Badge className="bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold px-3 py-1 text-xs gap-1">
            <TrendingUp className="h-3.5 w-3.5" />
            {conv.conversion_lift_percent >= 0 ? `+${conv.conversion_lift_percent}%` : `${conv.conversion_lift_percent}%`} {t('admin.conversionLift', { defaultValue: 'Trial Conversion Lift' })}
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Upload Completion Rate */}
        <div className="p-3.5 rounded-[10px] bg-slate-50 border border-border/80 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-brand font-medium">
            <span>{t('admin.uploadCompletionRate', { defaultValue: 'Upload Completion Rate' })}</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-dark-brand">{uploads.completion_rate || 0}%</div>
            <div className="text-[11px] text-text-brand mt-0.5">
              {uploads.completed || 0} / {uploads.started || 0} {t('admin.uploadsCompleted', { defaultValue: 'uploads completed' })}
            </div>
          </div>
        </div>

        {/* Trial Opt-Ins */}
        <div className="p-3.5 rounded-[10px] bg-slate-50 border border-border/80 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-brand font-medium">
            <span>{t('admin.trialOptIns', { defaultValue: 'Trial Opt-ins' })}</span>
            <UserCheck className="h-4 w-4 text-primary-brand" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-dark-brand">{trials.opt_ins || 0}</div>
            <div className="text-[11px] text-text-brand mt-0.5">
              {trials.opt_in_rate || 0}% {t('admin.trialOptInRate', { defaultValue: 'opt-in rate' })} · {trials.active || 0} {t('admin.activeTrials', { defaultValue: 'active' })}
            </div>
          </div>
        </div>

        {/* Trial to Paid Conversion */}
        <div className="p-3.5 rounded-[10px] bg-slate-50 border border-border/80 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-brand font-medium">
            <span>{t('admin.trialConversionRate', { defaultValue: 'Trial-to-Paid Rate' })}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-dark-brand">{conv.trial_conversion_rate || 0}%</div>
            <div className="text-[11px] text-text-brand mt-0.5">
              {t('admin.vsBaselinePrefix', { defaultValue: 'vs' })} {conv.baseline_conversion_rate || 0}% {t('admin.baselineConversionRate', { defaultValue: 'baseline free' })}
            </div>
          </div>
        </div>

        {/* Turbo CTA Clicks */}
        <div className="p-3.5 rounded-[10px] bg-slate-50 border border-border/80 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-text-brand font-medium">
            <span>{t('admin.turboCtaClicks', { defaultValue: 'Turbo CTA Clicks' })}</span>
            <Zap className="h-4 w-4 text-amber-500 fill-amber-500" />
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-dark-brand">{inter.turbo_cta_clicks || 0}</div>
            <div className="text-[11px] text-text-brand mt-0.5">
              {t('admin.unlockInstantTurbo', { defaultValue: 'Legacy Turbo CTA clicks' })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// -------------------- Full Funnel Section --------------------
function FunnelSection({ funnel: propFunnel }) {
  const { t } = useTranslation();
  const { overview: data } = useAdminStore();
  const funnel = propFunnel || data?.funnel;

  if (!funnel) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="admin-funnel-loading">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-[12px]" />
        ))}
      </div>
    );
  }

  const uploads = funnel.uploads || {};
  const trials = funnel.trials || {};
  const conv = funnel.conversion || {};

  return (
    <div className="space-y-5" data-testid="admin-funnel-section">
      <FunnelHighlights funnel={funnel} />

      {/* Visual Funnel Pathway */}
      <Card className="bg-white border border-border shadow-sm rounded-[12px]">
        <CardContent className="p-5">
          <h3 className="font-bold text-dark-brand text-[16px] mb-1">
            {t('admin.funnelPathwayTitle', { defaultValue: 'Multi-Stage Conversion Pathway' })}
          </h3>
          <p className="text-[12px] text-text-brand mb-5">
            {t('admin.funnelPathwayDesc', { defaultValue: 'How users progress from free standard upload attempts to instant Turbo trial and paid subscriptions.' })}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 relative">
            {/* Stage 1 */}
            <div className="rounded-[10px] border border-border bg-card p-4 relative flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-text-brand">
                <span className="font-bold uppercase tracking-wider text-[11px]">1. {t('admin.stageUploadsStarted', { defaultValue: 'Uploads Started' })}</span>
                <Clock className="h-4 w-4 text-amber-600" />
              </div>
              <div className="my-3">
                <div className="text-2xl font-bold text-dark-brand">{fmtNum(uploads.started)}</div>
                <div className="text-xs text-text-brand mt-1">{t('admin.standardQueueAttempts', { defaultValue: 'Standard ~30s queue runs' })}</div>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-amber-500 rounded-full" style={{ width: '100%' }} />
              </div>
            </div>

            {/* Stage 2 */}
            <div className="rounded-[10px] border border-border bg-card p-4 relative flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-text-brand">
                <span className="font-bold uppercase tracking-wider text-[11px]">2. {t('admin.stageUploadsCompleted', { defaultValue: 'Completed' })}</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="my-3">
                <div className="text-2xl font-bold text-dark-brand">{fmtNum(uploads.completed)}</div>
                <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-1 font-semibold">
                  {uploads.completion_rate}% {t('admin.completionRate', { defaultValue: 'completion rate' })}
                </div>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, uploads.completion_rate || 0)}%` }} />
              </div>
            </div>

            {/* Stage 3 */}
            <div className="rounded-[10px] border border-border bg-card p-4 relative flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-text-brand">
                <span className="font-bold uppercase tracking-wider text-[11px]">3. {t('admin.stageTrialOptIns', { defaultValue: 'Trial Opt-ins' })}</span>
                <Zap className="h-4 w-4 text-primary-brand" />
              </div>
              <div className="my-3">
                <div className="text-2xl font-bold text-dark-brand">{fmtNum(trials.opt_ins)}</div>
                <div className="text-xs text-text-brand mt-1">
                  {trials.opt_in_rate}% {t('admin.userbaseOptIn', { defaultValue: 'of userbase' })} · {trials.active} {t('admin.activeNow', { defaultValue: 'active' })}
                </div>
              </div>
              <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-primary-brand rounded-full" style={{ width: `${Math.min(100, (trials.opt_in_rate || 0) * 2)}%` }} />
              </div>
            </div>

            {/* Stage 4 */}
            <div className="rounded-[10px] border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 relative flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs text-emerald-900 dark:text-emerald-300">
                <span className="font-bold uppercase tracking-wider text-[11px]">4. {t('admin.stagePaidConverted', { defaultValue: 'Paid Conversion' })}</span>
                <TrendingUp className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="my-3">
                <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-200">{fmtNum(conv.trial_converted)}</div>
                <div className="text-xs text-emerald-800 dark:text-emerald-300 mt-1 font-semibold">
                  {conv.trial_conversion_rate}% {t('admin.conversionRateLabel', { defaultValue: 'rate' })} (+{conv.conversion_lift_percent}% {t('admin.liftShort', { defaultValue: 'lift' })})
                </div>
              </div>
              <div className="h-1.5 w-full bg-emerald-200 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${Math.min(100, (conv.trial_conversion_rate || 0) * 3)}%` }} />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ProvidersInline({ summary }) {
  const { t } = useTranslation();
  if (!summary?.length) {
    return (
      <div className=''>
        <p className='text-text-brand text-center text-[14px] font-semibold'>{t('pages.admin.no_provider_activity_yet_trigger')}</p>
      </div>
    );
  }
  return (
    <Card className="bg-white border border-border shadow-sm rounded-[12px]">
      <CardContent className="p-5">
        <h3 className="font-bold text-dark-brand text-[16px] mb-3">{t('admin.providerActivityTitle', { defaultValue: 'Provider activity (last 200 calls)' })}</h3>
        <ProviderTable rows={summary} />
      </CardContent>
    </Card>
  );
}
function ProviderTable({ rows }) {
  const { t } = useTranslation();
  return (
    <AdminTableScroll>
      <Table data-testid="admin-providers-table" wrapperClassName="overflow-visible">
        <TableHeader className="sticky top-0 z-10 bg-white">
          <TableRow className="bg-primary-shadow border-b border-border hover:bg-primary-shadow">
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.provider')}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.calls')}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.errors')}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.error_rate')}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.avg_ms', { defaultValue: 'avg ms' })}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.p95_ms', { defaultValue: 'p95 ms' })}
            </TableHead>
            <TableHead className="bg-primary-shadow backdrop-blur z-10 text-[12px] font-bold uppercase tracking-wide text-text-brand">
              {t('pages.admin.last')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((p) => (
            <TableRow
              key={p.provider}
              className="border-b border-border last:border-0 hover:bg-black/[0.015] transition-colors align-middle"
              data-testid="admin-providers-row"
            >
              <TableCell className="text-xs px-4 py-4">{p.provider}</TableCell>
              <TableCell className="px-4 py-4 text-[12px] font-semibold">{fmtNum(p.total)}</TableCell>
              <TableCell className="px-4 py-4 text-[12px] font-semibold">{fmtNum(p.fail)}</TableCell>
              <TableCell className="px-4 py-4">
                <Badge variant="outline" className={`text-[11px] ${PROVIDER_TONE[tone(p.error_rate)]}`}>
                  {(p.error_rate * 100).toFixed(1)}%
                </Badge>
              </TableCell>
              <TableCell className="px-4 py-4 text-[12px] font-semibold">{fmtNum(p.avg_ms)}</TableCell>
              <TableCell className="px-4 py-4 text-[12px] font-semibold">{fmtNum(p.p95_ms)}</TableCell>
              <TableCell className="text-xs px-4 py-4">
                <div className="flex items-center gap-1.5">
                  {p.last_ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />
                  )}
                  <span className="truncate max-w-[260px] font-semibold text-text-brand" title={p.last_error || ''}>
                    {p.last_ok ? t('common.ok', { defaultValue: 'OK' }) : (p.last_error || t('common.error', { defaultValue: 'Error' }))}
                  </span>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </AdminTableScroll>
  );
}
// -------------------- Providers --------------------
function ProvidersSection() {
  const { t } = useTranslation();
  const { providersSummary: summary, llmUsage: usage } = useAdminStore();
  const refresh = async (force = false) => {
    try {
      await adminStore.loadProviders({ force });
    } catch {
      toast.error(t('pages.admin.failed_to_load_provider_data'));
    }
  };
  useEffect(() => {
    refresh(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="flex">
        <Button variant="outline" onClick={refresh} className="!gap-1" data-testid="admin-providers-refresh">
          <RefreshCcw className="h-4 w-4" /> {t('stylist.refreshScout', { defaultValue: 'Refresh' })}
        </Button>
      </div>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <h3 className="font-bold text-dark-brand text-[16px] mb-3">{t('pages.admin.all_providers')}</h3>
          {summary === null ? (
            <Skeleton className="h-32 w-full" />
          ) : summary.length === 0 ? (
            <p className="text-text-brand text-center text-[14px] font-semibold">{t('pages.admin.no_calls_recorded_yet')}</p>
          ) : (
            <ProviderTable rows={summary} />
          )}
        </CardContent>
      </Card>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm" data-testid="admin-llm-usage-card">
        <CardContent className="p-5">
          <div className="flex items-start gap-4">
            <div className="h-10 w-10 rounded-full bg-primary-shadow flex items-center justify-center shrink-0">
              <KeyRound className="h-5 w-5 text-primary-brand" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-[12px] text-text-brand">{t('pages.admin.gemini_api_key', { defaultValue: 'Gemini API Key' })}</div>
              <h3 className="font-bold text-[14px] text-dark-brand">{t('pages.admin.gemini_key_usage', { defaultValue: 'Gemini API Status' })}</h3>
              {usage === null ? (
                <Skeleton className="h-5 w-64 mt-2" />
              ) : usage.available ? (
                <pre className="text-[12px] bg-primary-shadow rounded-[12px] p-3 mt-3 text-text-brand font-semibold overflow-x-auto" data-testid="admin-llm-usage-data">
                  {JSON.stringify(usage.usage, null, 2)}
                </pre>
              ) : (
                <p className="text-[12px] text-text-brand font-semibold mt-2">
                  {usage.reason || t('admin.liveUsageUnavailable', { defaultValue: 'Live usage not available.' })}{' '}
                  {usage.manage_url && (
                    <a className="underline" href={usage.manage_url} target="_blank" rel="noreferrer">
                      {t('pages.admin.manage_in_google_ai_studio', { defaultValue: 'Manage in Google AI Studio' })}
                    </a>
                  )}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
// -------------------- Trend-Scout --------------------
function TrendScoutSection() {
  const { t } = useTranslation();
  const { trends: items } = useAdminStore();
  const [busy, setBusy] = useState(false);

  const refresh = async (force = false) => {
    try {
      await adminStore.loadTrends({ force });
    } catch { toast.error(t('pages.admin.failed_to_load_trend_reports')); }
  };

  useEffect(() => {
    refresh(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async () => {
    setBusy(true);
    try {
      const res = await api.adminTrendScoutRun(true);
      toast.success(t('pages.admin.generated_cards', { defaultValue: 'Generated {{count}} card(s)', count: res.generated?.length || 0 }));
      await refresh(true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('pages.admin.run_failed', { defaultValue: 'Run failed' }));
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <Button variant="outline" onClick={refresh} className="!gap-1" data-testid="admin-trends-refresh">
          <RefreshCcw className="h-4 w-4" /> {t('stylist.refreshScout', { defaultValue: 'Refresh' })}
        </Button>
        <Button onClick={run} disabled={busy} className="!gap-1" data-testid="admin-trends-run">
          <Play className="h-4 w-4" /> {busy ? t('pages.admin.running', { defaultValue: 'Running...' }) : t('pages.admin.force_run_now', { defaultValue: 'Force run now' })}
        </Button>
      </div>
      {items === null ? (
        <Skeleton className="h-40 w-full rounded-[calc(var(--radius)+6px)]" />
      ) : items.length === 0 ? (
        <Card className="rounded-[12px] bg-white border border-border shadow-sm">
          <CardContent className="p-5 text-[12px] text-text-brand font-semibold">
            {t('pages.admin.no_trend_reports_yet_hit')}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="admin-trends-grid">
          {items.map((t) => (
            <Card key={t.id || `${t.bucket}-${t.date}`} className="rounded-[12px] bg-white border border-border shadow-sm">
              <CardContent className="p-5">
                <div className="flex items-center justify-between mb-2">
                  <Badge variant="outline" className="text-[11px] bg-white text-primary-brand border border-primary-brand">{t.bucket_label || t.bucket}</Badge>
                  <span className="caps-label text-text-brand font-semibold">{t.date}</span>
                </div>
                <h3 className="font-bold text-[16px] text-dark-brand">{t.headline}</h3>
                <p className="text-[14px] text-text-brand font-semibold my-2">{t.body}</p>
                <div className="text-[12px] text-text-brand font-semibold italic">{t.model}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
// -------------------- Users --------------------
export function UsersSection() {
  const { t, i18n } = useTranslation();
  const { users: items, usersTotal: total, usersQuery } = useAdminStore();
  const [q, setQ] = useState(usersQuery || '');

  const refresh = async (search = q, force = false) => {
    try {
      await adminStore.loadUsers({ q: search, force });
    } catch { toast.error(t('pages.admin.failed_to_load_users')); }
  };

  useEffect(() => {
    refresh(usersQuery, false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePromotion = async (u) => {
    const isAdmin = (u.roles || []).includes('admin');
    try {
      if (isAdmin) await api.adminDemoteUser(u.id);
      else await api.adminPromoteUser(u.id);
      toast.success(isAdmin ? t('pages.admin.removed_admin_role', { defaultValue: 'Removed admin role' }) : t('pages.admin.promoted_to_admin', { defaultValue: 'Promoted to admin' }));
      refresh(q, true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('pages.admin.action_failed', { defaultValue: 'Action failed' }));
    }
  };

  return (
    <div className="space-y-4">
      <Card className="bg-white border border-border shadow-sm rounded-[12px]">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <div className="relative flex-1 min-w-[180px] max-w-md">
              <Search className="h-4 w-4 absolute start-3 top-[15px] text-text-brand" />
              <Input
                placeholder={t('pages.admin.search_by_email_or_display')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && refresh()}
                className="ps-9 mb-0"
                data-testid="admin-users-search"
              />
            </div>
            <Button onClick={() => refresh()} className="rounded-xl" data-testid="admin-users-search-btn">
              {t('common.search', { defaultValue: 'Search' })}
            </Button>
            <span className="text-[14px] text-dark-brand ms-auto font-semibold">{t('pages.admin.total_count', { count: total, defaultValue: '{{count}} total' })}</span>
          </div>
          <AdminTableScroll>
            <Table data-testid="admin-users-table" wrapperClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow className="bg-primary-shadow border-b border-border hover:bg-primary-shadow">
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('auth.email', { defaultValue: 'Email' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('auth.displayName', { defaultValue: 'Display name' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand" data-testid="admin-users-col-country">
                    {t('profile.country', { defaultValue: 'Country' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand" data-testid="admin-users-col-language">
                    {t('profile.language', { defaultValue: 'Language' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand" data-testid="admin-users-col-gender">
                    {t('addItem.gender', { defaultValue: 'Gender' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.roles')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.model', { defaultValue: 'Model' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.subscription_plan', { defaultValue: 'Plan' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.subscription_status', { defaultValue: 'Status' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.total_requests', { defaultValue: 'Requests' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.daily_requests', { defaultValue: 'Req/Day' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.dressapp_fee', { defaultValue: 'DressApp fee' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.billing_history', { defaultValue: 'Billing' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('nav.closet', { defaultValue: 'Closet' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('admin.listings', { defaultValue: 'Listings' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.calendar')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.created')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items === null ? (
                  <TableRow><TableCell colSpan={18} className="px-4 py-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>
                ) : items.length === 0 ? (
                  <TableRow><TableCell colSpan={18} className="text-center text-[12px] text-text-brand py-6">{t('pages.admin.no_users_match')}</TableCell></TableRow>
                ) : items.map((u) => {
                  const isAdmin = (u.roles || []).includes('admin');
                  const sub = u.subscription || {};
                  const planName = sub.is_active ? (sub.tier || 'free') : 'free';
                  const isActive = sub.is_active;
                  const isCancelled = !!sub.cancelled_at;
                  let statusColor = 'bg-slate-50 text-text-brand border-border dark:bg-slate-900/50 dark:text-slate-300 dark:border-slate-800';
                  let statusText = t('pages.admin.inactive', { defaultValue: 'Inactive' });
                  if (isActive) {
                    if (isCancelled) {
                      statusColor = 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/20 dark:text-amber-400 dark:border-amber-900/50';
                      statusText = t('pages.admin.cancelled', { defaultValue: 'Cancelled' });
                    } else {
                      statusColor = 'bg-primary-shadow text-primary-brand border-primary-brand dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/50';
                      statusText = t('pages.admin.active', { defaultValue: 'Active' });
                    }
                  }

                  return (
                    <TableRow
                      key={u.id}
                      className="border-b border-border font-semibold last:border-0 hover:bg-black/[0.02] transition-colors align-middle"
                      data-testid="admin-users-row"
                    >
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3 max-w-[220px] truncate" title={u.email}>{u.email}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">{u.display_name}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3" data-testid="admin-users-cell-country">{formatUserCountry(u, i18n.language)}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3" data-testid="admin-users-cell-language">{formatUserLanguage(u)}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3" data-testid="admin-users-cell-gender">{formatUserGender(u, t)}</TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3">
                        {(u.roles || []).map((r) => (
                          <Badge key={r} variant="outline" className="text-[11px] me-1">{r}</Badge>
                        ))}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-[12px] text-text-brand px-4 py-3">{u.selected_model || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-[12px] text-primary-brand px-4 py-3">
                        {t('pricing.tier.' + planName, { defaultValue: planName })}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3">
                        <Badge variant="outline" className={`text-[11px] ${statusColor}`}>
                          {statusText}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">{fmtNum(u.total_requests)}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">{fmtNum(u.daily_requests)}</TableCell>
                      <TableCell className="whitespace-nowrap text-primary-brand text-[12px] px-4 py-3">
                        ${(u.dressapp_fee || 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] font-medium px-4 py-3">
                        ${(u.billing_history_sum || 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">{fmtNum(u.closet_count)}</TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">{fmtNum(u.listing_count)}</TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3">
                        {u.calendar_connected ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[11px]">{t('pages.admin.connected', { defaultValue: 'connected' })}</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[11px]">{t('pages.admin.no', { defaultValue: 'no' })}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-text-brand text-[12px] px-4 py-3">
                        {u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3">
                        <Button
                          size="sm"
                          className="!gap-0.5"
                          onClick={() => togglePromotion(u)}
                          data-testid="admin-user-toggle-admin"
                        >
                          {isAdmin ? <ShieldOff className="h-3 w-3" /> : <ShieldCheck className="h-3 w-3 me-1" />}
                          {isAdmin ? t('pages.admin.demote', { defaultValue: 'Demote' }) : t('pages.admin.promote', { defaultValue: 'Promote' })}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </AdminTableScroll>
        </CardContent>
      </Card>
    </div>
  );
}
// -------------------- Listings --------------------
function ListingsSection() {
  const { t } = useTranslation();
  const { listings: items, listingsStatus } = useAdminStore();
  const [status, setStatus] = useState(listingsStatus || '');

  const refresh = async (currentStatus = status, force = false) => {
    try {
      await adminStore.loadListings({ status: currentStatus, force });
    } catch { toast.error(t('pages.admin.failed_to_load_listings')); }
  };

  useEffect(() => {
    refresh(status, false);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const setListingStatus = async (id, newStatus) => {
    try {
      await api.adminSetListingStatus(id, newStatus);
      toast.success(t('pages.admin.listing_status_updated', { defaultValue: 'Listing set to {{status}}', status: newStatus }));
      refresh(status, true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('pages.admin.update_failed', { defaultValue: 'Update failed' }));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {['', 'active', 'paused', 'sold', 'removed'].map((s) => (
          <Button
            key={s || 'all'}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            onClick={() => setStatus(s)}
            className="rounded-xl"
            data-testid={`admin-listings-filter-${s || 'all'}`}
          >
            {s || t('pages.admin.all', { defaultValue: 'All' })}
          </Button>
        ))}
      </div>
      <Card className="bg-white border border-border shadow-sm rounded-[12px]">
        <CardContent className="p-5">
          <AdminTableScroll>
            <Table data-testid="admin-listings-table" wrapperClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow className="bg-primary-shadow border-b border-border hover:bg-primary-shadow">
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.listing')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('transactions.seller', { defaultValue: 'Seller' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('addItem.price', { defaultValue: 'Price' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('market.status', { defaultValue: 'Status' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.source_tag')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('pages.admin.created')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items === null ? (
                  <TableRow><TableCell colSpan={7} className="px-4 py-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>
                ) : items.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center text-[12px] text-text-brand py-6">{t('pages.admin.no_listings')}</TableCell></TableRow>
                ) : items.map((l) => (
                  <TableRow
                    key={l.id}
                    className="border-b border-border font-semibold last:border-0 hover:bg-black/[0.02] transition-colors align-middle"
                    data-testid="admin-listings-row"
                  >
                    <TableCell className="whitespace-nowrap text-xs font-mono text-text-brand px-4 py-3">{(l.id || '').slice(0, 8)}…</TableCell>
                    <TableCell className="whitespace-nowrap text-xs font-mono text-text-brand px-4 py-3">{(l.seller_id || '').slice(0, 8)}…</TableCell>
                    <TableCell className="whitespace-nowrap text-end text-[12px] text-text-brand px-4 py-3">{fmtCents(l.list_price_cents, l.currency)}</TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <Badge variant="outline" className="capitalize text-[11px]">{l.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <Badge variant="outline" className="text-[11px]">{l.source_tag || '—'}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-text-brand px-4 py-3">
                      {l.created_at ? new Date(l.created_at).toLocaleDateString() : '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {l.status !== 'paused' && (
                          <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setListingStatus(l.id, 'paused')} data-testid="admin-listing-pause">
                            {t('pages.admin.pause', { defaultValue: 'Pause' })}
                          </Button>
                        )}
                        {l.status !== 'active' && (
                          <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setListingStatus(l.id, 'active')} data-testid="admin-listing-activate">
                            {t('pages.admin.activate', { defaultValue: 'Activate' })}
                          </Button>
                        )}
                        {l.status !== 'removed' && (
                          <Button size="sm" variant="ghost" className="text-xs h-7 text-rose-700" onClick={() => setListingStatus(l.id, 'removed')} data-testid="admin-listing-remove">
                            {t('pages.admin.remove', { defaultValue: 'Remove' })}
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AdminTableScroll>
        </CardContent>
      </Card>
    </div>
  );
}
// -------------------- Transactions --------------------
function TransactionsSection() {
  const { t } = useTranslation();
  const { transactions: items, transactionsStatus } = useAdminStore();
  const [status, setStatus] = useState(transactionsStatus || '');
  const refresh = async (currentStatus = status, force = false) => {
    try {
      await adminStore.loadTransactions({ status: currentStatus, force });
    } catch { toast.error(t('transactions.loadFailed', { defaultValue: 'Failed to load transactions' })); }
  };

  useEffect(() => {
    refresh(status, false);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const aggregate = (items || []).reduce(
    (acc, t) => {
      const f = t.financial || {};
      if (t.status === 'paid') {
        acc.gross += f.gross_cents || 0;
        acc.platform += f.platform_fee_cents || 0;
        acc.stripe += f.stripe_fee_cents || 0;
        acc.net += f.seller_net_cents || 0;
      }
      return acc;
    },
    { gross: 0, platform: 0, stripe: 0, net: 0 }
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        {['', 'pending', 'paid', 'cancelled', 'refunded'].map((s) => (
          <Button
            key={s || 'all'}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            onClick={() => setStatus(s)}
            className="rounded-xl"
            data-testid={`admin-transactions-filter-${s || 'all'}`}
          >
            {s || t('pages.admin.all', { defaultValue: 'All' })}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: t('pages.admin.gross_paid', { defaultValue: 'Gross (paid)' }), value: fmtCents(aggregate.gross), id: 'agg-gross' },
          { label: t('transactions.platform7', { defaultValue: 'Platform 7%' }), value: fmtCents(aggregate.platform), id: 'agg-platform' },
          { label: t('pages.admin.stripe_fees', { defaultValue: 'Stripe fees' }), value: fmtCents(aggregate.stripe), id: 'agg-stripe' },
          { label: t('pages.admin.seller_net', { defaultValue: 'Seller net' }), value: fmtCents(aggregate.net), id: 'agg-net' },
        ].map((c) => (
          <Card key={c.id} className="rounded-[12px] bg-white border border-border shadow-sm" data-testid={`admin-tx-${c.id}`}>
            <CardContent className="p-3">
              <div className="text-[12px] font-semibold text-text-brand">{c.label}</div>
              <div className="text-[20px] font-bold text-dark-brand">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <AdminTableScroll>
            <Table data-testid="admin-transactions-table" wrapperClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow className="bg-primary-shadow border-b border-border hover:bg-primary-shadow">
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand w-[200px]">
                    {t('pages.admin.tx')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand w-[110px]">
                    {t('market.status', { defaultValue: 'Status' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand w-[110px]">
                    {t('transactions.gross', { defaultValue: 'Gross' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand w-[110px]">
                    {t('pages.admin.platform')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand w-[110px]">
                    {t('pages.admin.stripe')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-end text-[11px] font-bold uppercase tracking-wide text-text-brand w-[120px]">
                    {t('pages.admin.seller_net')}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand w-[160px]">
                    {t('pages.admin.created')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items === null ? (
                  <TableRow><TableCell colSpan={7} className="px-4 py-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>
                ) : items.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center text-[12px] text-text-brand py-6">{t('pages.admin.no_transactions')}</TableCell></TableRow>
                ) : items.map((t) => {
                  const f = t.financial || {};
                  return (
                    <TableRow
                      key={t.id}
                      className="border-b border-border font-semibold last:border-0 hover:bg-black/[0.02] transition-colors align-middle"
                      data-testid="admin-transactions-row"
                    >
                      <TableCell className="whitespace-nowrap text-xs font-mono text-text-brand px-4 py-3 w-[200px]">{(t.id || '').slice(0, 8)}…</TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3 w-[110px]">
                        <Badge variant="outline" className="capitalize text-[11px]">{t.status}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-end text-[12px] text-text-brand px-4 py-3 w-[110px]">{fmtCents(f.gross_cents, t.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap text-end text-[12px] text-text-brand px-4 py-3 w-[110px]">{fmtCents(f.platform_fee_cents, t.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap text-end text-[12px] text-text-brand px-4 py-3 w-[110px]">{fmtCents(f.stripe_fee_cents, t.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap text-end text-[12px] text-text-brand px-4 py-3 w-[120px]">{fmtCents(f.seller_net_cents, t.currency)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-text-brand px-4 py-3 w-[160px]">
                        {t.created_at ? new Date(t.created_at).toLocaleString() : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </AdminTableScroll>
        </CardContent>
      </Card>
    </div>
  );
}
// -------------------- System --------------------
function SystemSection() {
  const { t } = useTranslation();
  const { system: data } = useAdminStore();

  const refresh = async (force = false) => {
    try {
      await adminStore.loadSystem({ force });
    } catch { toast.error(t('pages.admin.failed_to_load_system_info')); }
  };

  useEffect(() => {
    refresh(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <Skeleton className="h-40 w-full rounded-[calc(var(--radius)+6px)]" />;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="admin-system-grid">
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <h3 className="font-bold text-dark-brand text-[14px] mb-3 flex items-center gap-2">
            <Settings className="h-4 w-4 text-primary-brand" /> {t('pages.admin.ai_config', { defaultValue: 'AI configuration' })}
          </h3>
          <dl className="text-[12px] space-y-2">
            {Object.entries(data.ai || {}).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-text-brand font-bold">{k}</dt>
                <dd className="font-bold text-end break-all">{String(v)}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <h3 className="font-bold text-dark-brand text-[14px] mb-3 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-primary-brand" /> {t('pages.admin.api_keys_present', { defaultValue: 'API keys present' })}
          </h3>
          <ul className="text-[12px] space-y-2">
            {Object.entries(data.keys_present || {}).map(([k, ok]) => (
              <li key={k} className="flex items-center justify-between">
                <span className="font-bold text-text-brand text-[12px]">{k}</span>
                <Badge
                  variant="outline"
                  className={`text-[11px] ${ok ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'}`}
                  data-testid={`admin-key-${k.toLowerCase()}`}
                >
                  {ok ? t('pages.admin.set', { defaultValue: 'set' }) : t('pages.admin.missing', { defaultValue: 'missing' })}
                </Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <h3 className="font-bold text-dark-brand text-[14px] mb-3 flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary-brand" /> {t('home.trendScout', { defaultValue: 'Trend-Scout' })}
          </h3>
          <div className="text-[12px] flex flex-wrap gap-x-8 gap-y-2 text-text-brand">
            <div>{t('pages.admin.enabled')}<Badge variant="outline" className="ms-1 text-[11px]">{String(data.trend_scout?.enabled)}</Badge></div>
            <div>{t('pages.admin.daily_utc')}<span className="font-bold">{data.trend_scout?.schedule_utc}</span></div>
            <div>{t('pages.admin.dev_bypass')} <Badge variant="outline" className="ms-1 text-[11px]">{String(data.dev?.allow_dev_bypass)}</Badge></div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
// -------------------- Campaign Queue --------------------
function CampaignQueueTab() {
  const { t } = useTranslation();
  const { campaigns: items, campaignsStatus } = useAdminStore();
  const [status, setStatus] = useState(campaignsStatus || 'pending_approval');
  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewItem, setPreviewItem] = useState(null);

  const refresh = async (currentStatus = status, force = false) => {
    try {
      await adminStore.loadCampaigns({ status: currentStatus, force });
    } catch { toast.error(t('campaigns.admin.loadFailed', { defaultValue: 'Failed to load campaigns' })); }
  };

  useEffect(() => {
    refresh(status, false);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const approve = async (id) => {
    try {
      await campaignApi.adminApproveCampaign(id);
      toast.success(t('campaigns.admin.approved', { defaultValue: 'Campaign approved' }));
      refresh(status, true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('common.error', { defaultValue: 'Error' }));
    }
  };

  const reject = async () => {
    if (!rejectId) return;
    try {
      await campaignApi.adminRejectCampaign(rejectId, rejectReason);
      toast.success(t('campaigns.admin.rejected', { defaultValue: 'Campaign rejected' }));
      setRejectId(null);
      setRejectReason('');
      refresh(status, true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || t('common.error', { defaultValue: 'Error' }));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {['pending_approval', 'all'].map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? 'default' : 'outline'}
            onClick={() => setStatus(s)}
            className="rounded-xl"
            data-testid={`admin-campaigns-filter-${s}`}
          >
            {t(`campaigns.admin.filter_${s}`, { defaultValue: s })}
          </Button>
        ))}
      </div>
      <Card className="rounded-[12px] bg-white border border-border shadow-sm">
        <CardContent className="p-5">
          <AdminTableScroll>
            <Table data-testid="admin-campaigns-table" wrapperClassName="overflow-visible">
              <TableHeader className="sticky top-0 z-10 bg-white">
                <TableRow className="bg-primary-shadow border-b border-border hover:bg-primary-shadow">
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.cover', { defaultValue: 'Cover' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.details', { defaultValue: 'Details' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.location', { defaultValue: 'Location' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.category', { defaultValue: 'Category' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.status', { defaultValue: 'Status' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-text-brand">
                    {t('campaigns.admin.submitted', { defaultValue: 'Submitted' })}
                  </TableHead>
                  <TableHead className="whitespace-nowrap px-4 py-3"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items === null ? (
                  <TableRow><TableCell colSpan={7} className="px-4 py-4"><Skeleton className="h-8 w-full" /></TableCell></TableRow>
                ) : items.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center text-[12px] text-text-brand py-6">{t('campaigns.admin.empty', { defaultValue: 'No campaigns found' })}</TableCell></TableRow>
                ) : items.map((c) => (
                  <TableRow
                    key={c.id}
                    className="border-b border-border font-semibold last:border-0 hover:bg-black/[0.02] transition-colors align-middle"
                    data-testid="admin-campaigns-row"
                  >
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      {c.cover_image_url ? (
                        <img src={c.cover_image_url} alt="Cover" className="h-10 w-10 rounded-md object-cover" />
                      ) : (
                        <div className="h-10 w-10 rounded-md bg-secondary" />
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <div className="font-medium text-[12px] text-text-brand">{c.title}</div>
                      <div className="text-xs text-text-brand">{c.business_name}</div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[12px] text-text-brand px-4 py-3">{c.location_name || '—'}</TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <Badge variant="outline" className="text-[11px]">{c.category}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <Badge variant="outline" className="capitalize text-[11px]">{c.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-[12px] text-text-brand px-4 py-3">
                      {c.created_at ? new Date(c.created_at).toLocaleDateString() : '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setPreviewItem(c)} data-testid="admin-campaign-preview">
                          {t('campaigns.admin.preview', { defaultValue: 'Preview' })}
                        </Button>
                        {c.status === 'pending_approval' && (
                          <>
                            <Button size="sm" variant="ghost" className="text-xs h-7 text-emerald-600" onClick={() => approve(c.id)} data-testid="admin-campaign-approve">
                              {t('campaigns.admin.approve', { defaultValue: 'Approve' })}
                            </Button>
                            <Button size="sm" variant="ghost" className="text-xs h-7 text-rose-600" onClick={() => setRejectId(c.id)} data-testid="admin-campaign-reject">
                              {t('campaigns.admin.reject', { defaultValue: 'Reject' })}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AdminTableScroll>
        </CardContent>
      </Card>
      <Dialog open={!!rejectId} onOpenChange={(o) => !o && setRejectId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('campaigns.admin.rejectTitle', { defaultValue: 'Reject Campaign' })}</DialogTitle>
            <DialogDescription>{t('campaigns.admin.rejectDesc', { defaultValue: 'Please provide a reason for rejecting this campaign.' })}</DialogDescription>
          </DialogHeader>
          <Input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder={t('campaigns.admin.reasonPlaceholder', { defaultValue: 'Reason...' })}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectId(null)}>{t('common.cancel', { defaultValue: 'Cancel' })}</Button>
            <Button variant="destructive" onClick={reject} disabled={!rejectReason.trim()}>{t('campaigns.admin.confirmReject', { defaultValue: 'Reject' })}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!previewItem} onOpenChange={(o) => !o && setPreviewItem(null)}>
        <DialogContent className="max-w-xl">
          <DialogTitle>{t('campaigns.admin.previewTitle', { defaultValue: 'Campaign Preview' })}</DialogTitle>
          {previewItem && (
            <div className="space-y-4">
              {previewItem.cover_image_url && (
                <img src={previewItem.cover_image_url} alt="Cover" className="w-full h-48 object-cover rounded-md" />
              )}
              <div>
                <h3 className="font-display text-lg">{previewItem.title}</h3>
                <p className="text-[12px] text-text-brand">{previewItem.business_name}</p>
              </div>
              <p className="text-[12px]">{previewItem.description}</p>
              <div className="grid grid-cols-2 gap-2 text-[12px]">
                <div><strong>{t('campaigns.admin.location', { defaultValue: 'Location' })}:</strong> {previewItem.location_name || '—'}</div>
                <div><strong>{t('campaigns.admin.category', { defaultValue: 'Category' })}:</strong> {previewItem.category}</div>
                <div><strong>{t('campaigns.admin.website', { defaultValue: 'Website' })}:</strong> {previewItem.website_url || '—'}</div>
                <div><strong>{t('campaigns.admin.status', { defaultValue: 'Status' })}:</strong> {previewItem.status}</div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}