/**
 * apps/mobile/src/lib/country.ts
 *
 * Thin typed Mobile re-export shim for @dressapp/api-client countries (ADR-0029).
 */
import * as shared from '@dressapp/api-client';

export const toCountryCode = (val?: string | null, fallback: string = 'US'): string =>
  shared.toCountryCode(val, fallback);
export const resolveCountry = (input?: string | null) => shared.resolveCountry(input);
export const COUNTRIES = shared.COUNTRIES;
