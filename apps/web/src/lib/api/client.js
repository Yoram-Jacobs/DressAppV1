import axios from 'axios';

export const getBackendUrl = () => {
  const raw = (process.env.REACT_APP_BACKEND_URL || '').trim();
  if (typeof window !== 'undefined' && window.location?.hostname) {
    const isLocal = ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(window.location.hostname);
    if (!isLocal && (raw.includes('localhost') || raw.includes('127.0.0.1'))) {
      return '';
    }
  }
  return (raw && !raw.endsWith('://') && raw !== 'https://' && raw !== 'http://')
    ? raw.replace(/\/+$/, '')
    : '';
};

export const BACKEND_URL = getBackendUrl();
export const API_BASE = `${BACKEND_URL}/api/v1`;

const STORAGE_TOKEN = 'dressapp.token';
const STORAGE_USER = 'dressapp.user';

export const getCsrfToken = () => {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
  const m = document.cookie.match(/(?:^|;\s*)dressapp_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};

export const tokenStore = {
  // Web sessions use HttpOnly cookies (dressapp_session); never store web JWT in localStorage.
  get: () => null,
  set: () => {},
  clear: () => {
    try {
      localStorage.removeItem(STORAGE_TOKEN);
      localStorage.removeItem(STORAGE_USER);
    } catch {
      /* noop */
    }
  },
};

export const userStore = {
  get: () => {
    try { return JSON.parse(localStorage.getItem(STORAGE_USER) || 'null'); }
    catch { return null; }
  },
  set: (u) => localStorage.setItem(STORAGE_USER, JSON.stringify(u)),
};

export const client = axios.create({
  baseURL: API_BASE,
  timeout: 180000,
  withCredentials: true,
});

client.interceptors.request.use((cfg) => {
  const method = (cfg.method || 'get').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) cfg.headers['X-CSRF-Token'] = csrf;
  }
  return cfg;
});

export const isPublicPath = (pathname = (typeof window !== 'undefined' ? window.location?.pathname : '')) => {
  if (!pathname) return true;
  const publicExact = [
    '/',
    '/home',
    '/onboarding',
    '/login',
    '/register',
    '/privacy',
    '/terms',
    '/pricing',
    '/experts',
    '/trends',
    '/market',
    '/extension/connect',
    '/auth/callback',
  ];
  if (publicExact.includes(pathname)) return true;
  if (
    pathname.startsWith('/privacy') ||
    pathname.startsWith('/terms') ||
    pathname.startsWith('/market/') ||
    pathname.startsWith('/shared') ||
    pathname.startsWith('/campaigns/') ||
    pathname.startsWith('/transactions/') ||
    pathname.startsWith('/embed/')
  ) {
    return true;
  }
  return false;
};

client.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err?.response?.status === 401) {
      tokenStore.clear();
      if (!isPublicPath(window.location.pathname)) {
        window.location.href = '/login';
      }
    }
    if (err?.response?.data?.detail) {
      const detail = err.response.data.detail;
      if (typeof detail === 'object') {
        err.response.data.detail = detail.message || JSON.stringify(detail);
      }
      const detailStr = String(err.response.data.detail || '');
      if (detailStr.includes('GEMINI_API_KEY') || detailStr.includes('Gemini vision unavailable') || detailStr.includes('No GEMINI_API_KEY')) {
        import('../aiNotice').then(({ showAiKeyWarningToast }) => showAiKeyWarningToast());
      }
    }
    return Promise.reject(err);
  }
);
