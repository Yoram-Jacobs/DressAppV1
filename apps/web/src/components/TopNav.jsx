import { useState, useRef, useEffect, lazy, Suspense } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Home, Shirt, Sparkles, Store, LogOut, Settings, Receipt, Shield, UserRound, Megaphone, CircleHelp as HelpCircle, CreditCard, Compass } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ONBOARDING_TOUR_PENDING_KEY } from '@/lib/onboardingConstants';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { BrandLogo } from '@/components/BrandLogo';
import { LanguagePicker } from '@/components/LanguagePicker';
import { resolveMediaUrl } from '@/lib/itemImage';
import { resetRouteScrollPosition } from '@/components/ScrollRestoration';

const HelpMenu = lazy(() => import('@/components/HelpMenu'));

const NavAvatar = ({ user, initials, className = "h-full w-full", imgClassName = "h-full w-full rounded-full object-cover", testId }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const rawUrl = user?.face_photo_url || user?.avatar_url;
  const photoUrl = resolveMediaUrl(rawUrl);

  // Reset failure state whenever the user's photo URL changes
  const prevUrlRef = useRef(rawUrl);
  useEffect(() => {
    if (prevUrlRef.current !== rawUrl) {
      prevUrlRef.current = rawUrl;
      setImgFailed(false);
    }
  }, [rawUrl]);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={user?.display_name || 'User'}
        onError={() => setImgFailed(true)}
        className={imgClassName}
        data-testid={testId}
      />
    );
  }

  return (
    <span className={cn("inline-flex items-center justify-center rounded-full bg-[hsl(var(--accent))] font-medium text-white", className)}>
      {initials}
    </span>
  );
};

export const TopNav = () => {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);
  const initials = (user?.display_name || user?.email || 'U').slice(0, 1).toUpperCase();
  const isPro = !!user?.professional?.is_professional;

  const handleLogoClick = (e) => {
    e.preventDefault();
    resetRouteScrollPosition('/home');
    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    const mainEl = document.getElementById('main-content');
    if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.location.pathname !== '/home') {
      nav('/home');
    }
  };

  const handleStartGrandTour = () => {
    try {
      localStorage.setItem(ONBOARDING_TOUR_PENDING_KEY, 'true');
    } catch {}
    if (window.location.pathname === '/closet') {
      window.dispatchEvent(new CustomEvent('dressapp:start-grand-tour'));
    } else {
      nav('/closet?tour=1');
    }
  };

  const LINKS = [
    { to: '/home', icon: Home, key: 'home', label: t('nav.home') },
    { to: '/closet', icon: Shirt, key: 'closet', label: t('nav.closet') },
    { to: '/stylist', icon: Sparkles, key: 'stylist', label: t('nav.stylist') },
    { to: '/market', icon: Store, key: 'market', label: t('nav.market') },
    { to: '/experts', icon: UserRound, key: 'experts', label: t('nav.experts') },
    { to: '/pricing', icon: CreditCard, key: 'pricing', label: t('nav.pricing', { defaultValue: 'Pricing' }) },
  ];

  return (
    <header
      data-testid="top-nav"
      className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-border shadow-xs"
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-primary-brand focus:text-white focus:font-semibold focus:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {t('common.skipToContent', { defaultValue: 'Skip to main content' })}
      </a>
      {/* Desktop Header */}
      <div className="hidden md:flex px-[40px] py-3 h-18 items-center justify-between gap-6">
        <Link
          to="/home"
          onClick={handleLogoClick}
          data-testid="brand-logo"
          aria-label={t('brand')}
          className="shrink-0 flex items-center select-none cursor-pointer"
        >
          <BrandLogo size="md" testId="brand-logo-mark" />
        </Link>

        {/* Navigation Links */}
        <nav aria-label={t('nav.primary')} className="flex items-center gap-1">
          {LINKS.map(({ to, icon: Icon, key, label }) => {
            const isPublic = to === '/home' || to === '/pricing';
            const effectiveTo = (!user && !isPublic) ? '/onboarding' : to;
            return (
              <NavLink
                key={to}
                to={effectiveTo}
                onClick={() => {
                  if (window.location.pathname === effectiveTo) {
                    resetRouteScrollPosition(effectiveTo);
                    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
                    const mainEl = document.getElementById('main-content');
                    if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                data-testid={`topnav-link-${key}`}
                className={({ isActive }) => {
                  const active = user
                    ? (to === '/home' ? (window.location.pathname === '/' || window.location.pathname === '/home') : isActive)
                    : (to === '/home' ? (window.location.pathname === '/' || window.location.pathname === '/home') : (to === '/pricing' && window.location.pathname === '/pricing'));
                  return cn(
                    'inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-sm font-semibold transition-all duration-200',
                    active
                      ? 'text-[var(--primary-color)] bg-[var(--primary-color)]/10'
                      : 'text-foreground/75 hover:text-[var(--primary-color)] hover:bg-secondary/60'
                  );
                }}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Right Actions */}
        <div className="flex items-center gap-3 shrink-0">
          <LanguagePicker testIdSuffix="home" />

          {/* Help */}
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full h-10 w-10 text-dark-brand hover:text-primary-brand hover:bg-primary-shadow transition-colors"
            onClick={() => setHelpOpen(true)}
            data-testid="topnav-help-button"
            aria-label={t('components.topNav.openHelpMenu', { defaultValue: 'Open Help Menu' })}
          >
            <HelpCircle className="!h-[30px] !w-[30px]" />
          </Button>

          {/* User Dropdown / Auth Actions */}
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label={t('nav.openUserMenu')}
                  className="h-[35px] w-[35px] overflow-hidden rounded-full p-0 border border-border focus-visible:ring-2 focus-visible:ring-[var(--primary-color)]"
                  data-testid="topnav-avatar-button"
                >
                  <NavAvatar user={user} initials={initials} testId="topnav-avatar-img" />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56">
                {/* User Info */}
                <div className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-border">
                    <NavAvatar user={user} initials={initials} className="h-9 w-9" imgClassName="h-9 w-9 rounded-full object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-foreground">
                      {user?.display_name || t('nav.guest')}
                    </div>
                    <div className="truncate text-xs text-text-brand">
                      {user?.email}
                    </div>
                  </div>
                </div>

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onClick={handleStartGrandTour}
                  data-testid="topnav-menu-grand-tour"
                >
                  <Compass className="h-4 w-4 text-[var(--primary-color)]" />
                  {t('nav.gettingStartedTour', { defaultValue: 'Getting Started Tour' })}
                </DropdownMenuItem>

                <DropdownMenuItem
                  onClick={() => nav('/transactions')}
                  data-testid="topnav-menu-transactions"
                >
                  <Receipt className="h-4 w-4" />
                  {t('nav.transactions')}
                </DropdownMenuItem>

                {isPro && (
                  <DropdownMenuItem
                    onClick={() => nav('/ads')}
                    data-testid="topnav-menu-ads"
                  >
                    <Megaphone className="h-4 w-4" />
                    {t('nav.ads')}
                  </DropdownMenuItem>
                )}

                {(user?.roles || []).includes('admin') && (
                  <DropdownMenuItem
                    onClick={() => nav('/admin')}
                    data-testid="topnav-menu-admin"
                  >
                    <Shield className="h-4 w-4" />
                    {t('nav.admin')}
                  </DropdownMenuItem>
                )}

                <DropdownMenuItem
                  onClick={() => nav('/me')}
                  data-testid="topnav-menu-settings"
                >
                  <Settings className="h-4 w-4" />
                  {t('nav.settings')}
                </DropdownMenuItem>

                <DropdownMenuSeparator />

                <DropdownMenuItem
                  onClick={() => {
                    logout();
                    nav('/login');
                  }}
                  data-testid="topnav-menu-logout"
                >
                  <LogOut className="h-4 w-4 text-destructive" />
                  <span className="text-destructive">{t('nav.signOut')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="text-sm font-semibold text-foreground/80 hover:text-[var(--primary-color)]"
              >
                <Link to="/login" data-testid="topnav-login-button">
                  {t('auth.signIn', { defaultValue: 'Sign in' })}
                </Link>
              </Button>
              <Button
                size="sm"
                asChild
                className="bg-[var(--primary-color)] text-white hover:bg-[var(--primary-hover)] rounded-full px-4 text-sm font-semibold shadow-xs transition-smooth hover:-translate-y-0.5"
              >
                <Link to="/register" data-testid="topnav-register-button">
                  {t('auth.createAccount', { defaultValue: 'Get Started' })}
                </Link>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Header (< md) */}
      <div className="flex md:hidden h-14 items-center justify-between px-4">
        <Link
          to="/home"
          onClick={handleLogoClick}
          data-testid="mobile-brand-logo"
          aria-label={t('brand')}
          className="flex items-center select-none touch-manipulation cursor-pointer active:opacity-70 transition-opacity"
        >
          <BrandLogo size="sm" testId="mobile-brand-logo-mark" />
        </Link>

        <div className="flex items-center gap-2">
          <LanguagePicker testIdSuffix="mobile" />

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 rounded-full p-0 text-dark-brand hover:text-primary-brand hover:bg-priamry-shadow"
            onClick={() => setHelpOpen(true)}
            data-testid="mobile-help-button"
            aria-label={t('components.topNav.openHelpMenu', { defaultValue: 'Open Help Menu' })}
          >
            <HelpCircle className="h-5 w-5" />
          </Button>

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label={t('nav.openUserMenu')}
                  className="h-8 w-8 overflow-hidden rounded-full p-0 border border-border"
                  data-testid="mobile-avatar-button"
                >
                  <NavAvatar user={user} initials={initials} className="text-xs" imgClassName="h-full w-full rounded-full object-cover" testId="mobile-avatar-img" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <div className="px-3 py-2 text-xs">
                  <div className="font-bold truncate">{user?.display_name || t('nav.guest')}</div>
                  <div className="text-text-brand truncate">{user?.email}</div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleStartGrandTour} data-testid="mobile-menu-grand-tour">
                  <Compass className="h-4 w-4 text-[var(--primary-color)]" />
                  {t('nav.gettingStartedTour', { defaultValue: 'Getting Started Tour' })}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => nav('/me')} data-testid="mobile-menu-settings">
                  <Settings className="h-4 w-4" />
                  {t('nav.settings')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => nav('/transactions')} data-testid="mobile-menu-transactions">
                  <Receipt className="h-4 w-4" />
                  {t('nav.transactions')}
                </DropdownMenuItem>
                {isPro && (
                  <DropdownMenuItem onClick={() => nav('/ads')} data-testid="mobile-menu-ads">
                    <Megaphone className="h-4 w-4" />
                    {t('nav.ads')}
                  </DropdownMenuItem>
                )}
                {(user?.roles || []).includes('admin') && (
                  <DropdownMenuItem onClick={() => nav('/admin')} data-testid="mobile-menu-admin">
                    <Shield className="h-4 w-4" />
                    {t('nav.admin')}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { logout(); nav('/login'); }} data-testid="mobile-menu-logout">
                  <LogOut className="h-4 w-4 text-destructive" />
                  <span className="text-destructive">{t('nav.signOut')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              size="sm"
              asChild
              className="bg-[var(--primary-color)] text-white hover:bg-[var(--primary-hover)] rounded-full px-3 h-8 text-xs font-semibold"
            >
              <Link to="/login" data-testid="mobile-login-button">
                {t('auth.signIn', { defaultValue: 'Sign in' })}
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Help Modal */}
      <Dialog
        open={helpOpen}
        onOpenChange={setHelpOpen}
      >
        <DialogContent className="rounded-[12px] !max-w-6xl max-h-[85vh] overflow-y-auto p-5">
          <DialogTitle className="sr-only">
            {t('help.modalTitle', { defaultValue: 'Help & User Guide' })}
          </DialogTitle>
          {helpOpen && (
            <Suspense fallback={<div className="p-8 text-center text-sm text-muted-foreground">Loading...</div>}>
              <HelpMenu onClose={() => setHelpOpen(false)} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </header>
  );
};
