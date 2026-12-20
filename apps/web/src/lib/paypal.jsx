/**
 * PayPalProvider + PayPalCheckoutButton (Phase 4P)
 *
 * Fetches /paypal/config once per session and wraps the (sub)tree in
 * `<PayPalScriptProvider>`. The SDK is loaded lazily with the resolved
 * client_id + default currency. When PayPal is in `mock_mode` (backend
 * fallback when credentials fail) we render a plain "Confirm payment"
 * button and skip the PayPal JS SDK entirely — this keeps dev/demo
 * flows working without real keys.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DISPATCH_ACTION,
  PayPalButtons,
  PayPalScriptProvider,
  usePayPalScriptReducer,
} from '@paypal/react-paypal-js';
import { Button } from '@/components/ui/button';
import { Loader2, CreditCard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';

const PayPalCtx = createContext(null);

export function PayPalProvider({ children }) {
  const [config, setConfig] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const c = await api.paypalConfig();
        if (!cancelled) setConfig(c);
      } catch {
        if (!cancelled) {
          setConfig({
            configured: false,
            mock_mode: true,
            env: 'mock',
            client_id: '',
            default_currency: 'USD',
            supported_currencies: ['USD'],
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo(() => ({ config }), [config]);

  // When config is still loading or mock_mode is active, skip the SDK
  // loader entirely — PayPalCheckoutButton will fall back to a plain
  // Button in mock mode, so there's no need to load anything from
  // PayPal's CDN.
  const shouldLoadSdk =
    !!config && config.configured && !config.mock_mode && !!config.client_id;

  const inner = <PayPalCtx.Provider value={value}>{children}</PayPalCtx.Provider>;

  if (!shouldLoadSdk) return inner;

  return (
    <PayPalScriptProvider
      options={{
        clientId: config.client_id,
        currency: config.default_currency || 'USD',
        intent: 'capture',
        components: 'buttons',
      }}
    >
      {inner}
    </PayPalScriptProvider>
  );
}

export function usePayPal() {
  const ctx = useContext(PayPalCtx);
  return ctx?.config || null;
}

const NOISY_PAYPAL_SDK_ERROR_RE =
  /detected popup close|expected an order id|window closed|cannot read propert/i;

export function extractPayPalErrorMessage(err, fallback = 'PayPal payment failed.') {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }
  if (detail && typeof detail === 'object') {
    if (typeof detail.message === 'string' && detail.message.trim()) {
      return detail.message;
    }
    if (typeof detail.paypal_error === 'string' && detail.paypal_error.trim()) {
      return fallback;
    }
  }
  if (
    typeof err?.message === 'string' &&
    err.message.trim() &&
    !NOISY_PAYPAL_SDK_ERROR_RE.test(err.message)
  ) {
    return err.message;
  }
  return fallback;
}

function PayPalSmartButtonsSynced({
  currency,
  defaultCurrency,
  disabled,
  className,
  testId,
  handleCreate,
  handleApprove,
  handleSdkError,
}) {
  const { t } = useTranslation();
  const [{ options, isPending, isRejected }, dispatch] = usePayPalScriptReducer();
  const effectiveCurrency = (currency || defaultCurrency || 'USD').toUpperCase();

  useEffect(() => {
    const currentCurrency = (options?.currency || '').toUpperCase();
    if (options?.clientId && currentCurrency !== effectiveCurrency) {
      dispatch({
        type: DISPATCH_ACTION.RESET_OPTIONS,
        value: { ...options, currency: effectiveCurrency },
      });
    }
  }, [dispatch, effectiveCurrency, options]);

  if (isRejected) {
    return (
      <div
        className={`rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-900 ${className}`}
        data-testid={`${testId}-sdk-error`}
      >
        {t('paypal.checkoutLoadFailed', { defaultValue: 'PayPal checkout failed to load. Please refresh and try again.' })}
      </div>
    );
  }

  if (isPending || (options?.currency || '').toUpperCase() !== effectiveCurrency) {
    return (
      <div
        className={`flex h-10 items-center justify-center rounded-full border border-border bg-secondary/50 ${className}`}
        data-testid={`${testId}-loading`}
      >
        <Loader2 className="h-4 w-4 animate-spin text-text-brand" />
      </div>
    );
  }

  return (
    <div className={className} data-testid={testId}>
      <PayPalButtons
        forceReRender={[effectiveCurrency, disabled]}
        style={{
          layout: 'horizontal',
          color: 'gold',
          shape: 'pill',
          label: 'paypal',
          tagline: false,
          height: 40,
        }}
        disabled={disabled}
        createOrder={handleCreate}
        onApprove={handleApprove}
        onError={handleSdkError}
      />
    </div>
  );
}

/**
 * PayPalCheckoutButton
 *
 * Props:
 *  - createOrder: async () => { order_id, ...ctx } — caller-provided function
 *      that hits backend to create an order and returns any metadata
 *      needed during capture.
 *  - captureOrder: async ({ order_id, ctx }) => result — caller-provided
 *      function that hits backend to capture the order.
 *  - onSuccess: (result) => void
 *  - onError?: (err) => void
 *  - currency?: string — ISO currency code for this checkout (e.g. USD, ILS, EUR).
 *  - amountLabel?: string — fallback label for the mock button.
 *  - disabled?: boolean
 */
export function PayPalCheckoutButton({
  createOrder,
  captureOrder,
  onSuccess,
  onError,
  currency,
  amountLabel = 'Pay with PayPal',
  disabled = false,
  className = 'w-full',
  testId = 'paypal-checkout-button',
}) {
  const { t } = useTranslation();
  const config = usePayPal();
  const [busy, setBusy] = useState(false);
  const ctxRef = useRef(null);
  const createErrorHandledRef = useRef(false);

  const handleCreate = useCallback(async () => {
    createErrorHandledRef.current = false;
    try {
      const res = await createOrder();
      if (!res?.order_id) {
        throw new Error('Could not initialize PayPal order.');
      }
      ctxRef.current = res;
      return res.order_id;
    } catch (err) {
      createErrorHandledRef.current = true;
      onError?.(err);
      throw err;
    }
  }, [createOrder, onError]);

  const handleApprove = useCallback(
    async (data) => {
      try {
        const out = await captureOrder({ order_id: data.orderID, ctx: ctxRef.current });
        onSuccess?.(out);
      } catch (err) {
        onError?.(err);
      }
    },
    [captureOrder, onSuccess, onError],
  );

  const handleSdkError = useCallback(
    (err) => {
      if (createErrorHandledRef.current) {
        createErrorHandledRef.current = false;
        return;
      }
      onError?.(err);
    },
    [onError],
  );

  // MOCK MODE: no real PayPal SDK — just run create/capture sequentially.
  const isMock = !config || !config.configured || config.mock_mode;
  if (isMock) {
    const onClick = async () => {
      if (disabled || busy) return;
      setBusy(true);
      try {
        const res = await createOrder();
        const out = await captureOrder({
          order_id: res?.order_id,
          ctx: res,
        });
        onSuccess?.(out);
      } catch (err) {
        onError?.(err);
      } finally {
        setBusy(false);
      }
    };
    return (
      <Button
        type="button"
        onClick={onClick}
        disabled={disabled || busy}
        className={`rounded-xl bg-brand text-brand-foreground hover:bg-brand/90 font-semibold shadow-sm ${className}`}
        data-testid={`${testId}-mock`}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <CreditCard className="h-4 w-4 me-2" />
            {amountLabel}
            <span className="ms-2 text-[10px] opacity-70 uppercase tracking-wide">
              {t('paypal.mockBadge', { defaultValue: '(mock)' })}
            </span>
          </>
        )}
      </Button>
    );
  }

  // Real PayPal Smart Buttons
  return (
    <PayPalSmartButtonsSynced
      currency={currency}
      defaultCurrency={config.default_currency}
      disabled={disabled}
      className={className}
      testId={testId}
      handleCreate={handleCreate}
      handleApprove={handleApprove}
      handleSdkError={handleSdkError}
    />
  );
}
