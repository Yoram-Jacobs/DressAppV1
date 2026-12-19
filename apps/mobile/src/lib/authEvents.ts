/**
 * apps/mobile/src/lib/authEvents.ts
 *
 * Simple event emitter for authentication state changes.
 * Used to decouple the API client from the useAuthState hook
 * and avoid circular dependencies.
 */

type AuthListener = (isAuthenticated: boolean) => void;

let _listeners: AuthListener[] = [];
let _signedOutInSession = false;
let _checkedInitialAuthUrl = false;
const _consumedAuthUrls = new Set<string>();

export function emitAuthChange(isAuthenticated: boolean) {
  if (isAuthenticated) {
    _signedOutInSession = false;
  }
  _listeners.forEach((fn) => fn(isAuthenticated));
}

export function addAuthListener(fn: AuthListener) {
  _listeners.push(fn);
  return () => {
    _listeners = _listeners.filter((l) => l !== fn);
  };
}

export function markSignedOut() {
  _signedOutInSession = true;
}

export function hasSignedOutInSession(): boolean {
  return _signedOutInSession;
}

export function hasCheckedInitialAuthUrl(): boolean {
  return _checkedInitialAuthUrl;
}

export function markInitialAuthUrlChecked() {
  _checkedInitialAuthUrl = true;
}

export function isAuthUrlConsumed(url: string): boolean {
  return _consumedAuthUrls.has(url);
}

export function markAuthUrlConsumed(url: string) {
  if (url) {
    _consumedAuthUrls.add(url);
  }
}
