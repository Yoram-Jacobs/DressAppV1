/**
 * apps/mobile/src/lib/size_preferences.ts
 *
 * Thin mobile TypeScript wrapper around `@dressapp/api-client`.
 */
import { deriveSizeFromPreferences as _deriveSizeFromPreferences } from '@dressapp/api-client';

export function deriveSizeFromPreferences(
  user: any,
  item: { category?: string; sub_category?: string; item_type?: string }
): string {
  return _deriveSizeFromPreferences(user, item);
}
