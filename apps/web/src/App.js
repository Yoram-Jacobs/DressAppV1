import '@/App.css';
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Toaster } from '@/components/ui/sonner';
import { AuthProvider } from '@/lib/auth';
import { LocationProvider } from '@/lib/location';
import { PayPalProvider } from '@/lib/paypal';
import { AppLayout } from '@/components/AppLayout';
import { PublicLegalLayout } from '@/components/PublicLegalLayout';
import { PublicOnly } from '@/components/PublicOnly';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { PageLoadingFallback } from '@/components/ui/PageLoadingFallback';
import { WorkProgressFloater } from '@/components/WorkProgressFloater';
import { WorkBatchDoneToast } from '@/components/WorkBatchDoneToast';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { isRtl } from '@/lib/i18n';
import { api } from '@/lib/api';
import { closetStore } from '@/lib/closetStore';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ScrollRestoration } from '@/components/ScrollRestoration';

// Synchronously loaded core routes for zero-latency initial load
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import AuthCallback from '@/pages/AuthCallback';
import Home from '@/pages/Home';

// Lazy-loaded secondary routes for optimal code-splitting
const Closet = lazy(() => import('@/pages/Closet'));
const AddItem = lazy(() => import('@/pages/AddItem'));
const ItemDetail = lazy(() => import('@/pages/ItemDetail'));
const Stylist = lazy(() => import('@/pages/Stylist'));
const Marketplace = lazy(() => import('@/pages/Marketplace'));
const CreateListing = lazy(() => import('@/pages/CreateListing'));
const ListingDetail = lazy(() => import('@/pages/ListingDetail'));
const Profile = lazy(() => import('@/pages/Profile'));
const WardrobeStats = lazy(() => import('@/pages/WardrobeStats'));
const Transactions = lazy(() => import('@/pages/Transactions'));
const TransactionLanding = lazy(() => import('@/pages/TransactionLanding'));
const Admin = lazy(() => import('@/pages/Admin'));
const ExpertsDirectory = lazy(() => import('@/pages/ExpertsDirectory'));
const AdsManager = lazy(() => import('@/pages/AdsManager'));
const ExtensionConnect = lazy(() => import('@/pages/ExtensionConnect'));
const DressingRoom3DEmbed = lazy(() => import('@/pages/DressingRoom3DEmbed'));
const AvatarPage = lazy(() => import('@/pages/AvatarPage'));
const TrendScout = lazy(() => import('@/pages/TrendScout'));
const CampaignDetail = lazy(() => import('@/pages/CampaignDetail'));
const CreateCampaign = lazy(() => import('@/pages/CreateCampaign'));
const MyCampaigns = lazy(() => import('@/pages/MyCampaigns'));
const Suitcase = lazy(() => import('@/pages/Suitcase'));
const SharedOutfit = lazy(() => import('@/pages/SharedOutfit'));
const DeleteAccount = lazy(() => import('@/pages/DeleteAccount'));
const Privacy = lazy(() => import('@/pages/Privacy'));
const TermsOfService = lazy(() => import('@/pages/TermsOfService'));
const Pricing = lazy(() => import('@/pages/Pricing'));
const AboutUs = lazy(() => import('@/pages/AboutUs'));
const Onboarding = lazy(() => import('@/pages/Onboarding'));
const ShareTarget = lazy(() => import('@/pages/ShareTarget'));
const ShoppingHub = lazy(() => import('@/pages/ShoppingHub'));
const MigrationHub = lazy(() => import('@/pages/MigrationHub'));
const DressingRoomView = lazy(() => import('@/components/dressing-room/DressingRoomView'));

/** Global listener for migration events from the bookmarklet or cross-tab BroadcastChannel. */
function MigrationMessageListener() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  useEffect(() => {
    const handlePayload = async (msg) => {
      if (!msg || !msg.type) return;

      if (msg.type === 'DRESSAPP_MIGRATION_COMPLETE') {
        const total = msg.total_cards || 0;

        // Prewarm closet store to fetch new items immediately
        try {
          if (closetStore?.prewarm) {
            await closetStore.prewarm({ force: true });
          }
        } catch (_) {}

        toast.success(
          t('migration.allImportedSuccess', {
            count: total,
            defaultValue: `Successfully imported ${total} wardrobe items to DressApp!`,
          }),
          {
            action: {
              label: t('migration.okToCloset', { defaultValue: 'Open Closet' }),
              onClick: () => navigate('/closet'),
            },
            duration: 8000,
          }
        );
      }
    };

    const handleWindowMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      handlePayload(event.data);
    };

    window.addEventListener('message', handleWindowMessage);

    let bc;
    try {
      bc = new BroadcastChannel('dressapp_migration');
      bc.onmessage = (event) => {
        handlePayload(event.data);
      };
    } catch (_) {}

    return () => {
      window.removeEventListener('message', handleWindowMessage);
      if (bc) {
        bc.close();
      }
    };
  }, [navigate, t]);

  return null;
}

/** Global listener to capture referral ID from ?ref= query parameter on landing */
function ReferralParamListener() {
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const refId = searchParams.get('ref');
      if (refId && refId !== 'invite') {
        localStorage.setItem('dressapp_ref_id', refId);
      }
    } catch {
      /* noop */
    }
  }, []);
  return null;
}

function OutfitsRedirect() {
  const location = useLocation();
  const search = location.search;
  return <Navigate to={`/stylist?tab=match${search ? '&' + search.substring(1) : ''}`} replace />;
}

function App() {
  return (
    <BrowserRouter unstable_useTransitions={false} useTransitions={false}>
      <ScrollRestoration />
      <ReferralParamListener />
      <HelmetProvider>
        <AuthProvider>
          <LocationProvider>
            <PayPalProvider>
              <ErrorBoundary>
                <Suspense fallback={<PageLoadingFallback />}>
                  <Routes>
                    {/* Public routes that don't require auth/layout */}
                    <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
                    <Route path="/register" element={<Navigate to="/onboarding" replace />} />
                    <Route path="/onboarding" element={<Onboarding />} />
                    <Route path="/auth/callback" element={<AuthCallback />} />
                    
                    {/* Extension bridge route */}
                    <Route path="/extension/connect" element={<ExtensionConnect />} />
                    <Route path="/embed/3d-tryon" element={<DressingRoom3DEmbed />} />
                    
                    {/* Main application routes wrapped in AppLayout */}
                    <Route element={<AppLayout />}>
                      {/* Public routes visible without login */}
                      <Route path="/" element={<Home />} />
                      <Route path="/home" element={<Home />} />
                      <Route path="/about" element={<AboutUs />} />
                      <Route path="/pricing" element={<Pricing />} />
                      <Route
                        path="/dressing-room"
                        element={(
                          <div className="p-3 sm:p-6">
                            <DressingRoomView />
                          </div>
                        )}
                      />

                      {/* Protected routes requiring authentication */}
                      <Route element={<ProtectedRoute />}>
                        <Route path="/market" element={<Marketplace />} />
                        <Route path="/market/:id" element={<ListingDetail />} />
                        <Route path="/experts" element={<ExpertsDirectory />} />
                        <Route path="/trends" element={<TrendScout />} />
                        <Route path="/transactions/:id/landing" element={<TransactionLanding />} />
                        <Route path="/closet" element={<Closet />} />
                        <Route path="/suitcase" element={<Suitcase />} />
                        <Route path="/closet/add" element={<AddItem />} />
                        <Route path="/closet/:id" element={<ItemDetail />} />
                        <Route path="/stylist" element={<Stylist />} />
                        <Route path="/outfits" element={<OutfitsRedirect />} />
                        <Route path="/market/create" element={<CreateListing />} />
                        <Route path="/transactions" element={<Transactions />} />
                        <Route path="/admin" element={<Admin />} />
                        <Route path="/campaigns/create" element={<CreateCampaign />} />
                        <Route path="/campaigns/mine" element={<MyCampaigns />} />
                        <Route path="/campaigns/:id" element={<CampaignDetail />} />
                        <Route path="/ads" element={<AdsManager />} />
                        <Route path="/me" element={<Profile />} />
                        <Route path="/delete-account" element={<DeleteAccount />} />
                        <Route path="/me/stats" element={<WardrobeStats />} />
                        <Route path="/avatar" element={<AvatarPage />} />
                        <Route path="/share-target" element={<ShareTarget />} />
                        <Route path="/shopping-assistant" element={<ShareTarget />} />
                        <Route path="/shopping" element={<ShoppingHub />} />
                        <Route path="/shopping-hub" element={<ShoppingHub />} />
                        <Route path="/migration" element={<MigrationHub />} />
                        <Route path="/wardrobe-migration" element={<MigrationHub />} />
                      </Route>
                    </Route>
                    
                    {/* Public legal routes (Privacy Policy & Terms) accessible without login */}
                    <Route element={<PublicLegalLayout />}>
                      <Route path="/privacy" element={<Privacy />} />
                      <Route path="/terms" element={<TermsOfService />} />
                    </Route>
                    
                    {/* Fallback route */}
                    <Route path="*" element={<Navigate to="/home" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </PayPalProvider>
          </LocationProvider>
        </AuthProvider>
      </HelmetProvider>
      <Toaster position="top-right" />
      <WorkProgressFloater />
      <WorkBatchDoneToast />
      <MigrationMessageListener />
    </BrowserRouter>
  );
}

export default App;