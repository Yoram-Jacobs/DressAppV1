/**
 * apps/mobile/src/lib/stores/index.ts
 */

export * from './userStore';
export * from './closetStore';
export * from './outfitStore';
export * from './marketplaceStore';
export * from './expertsStore';
export * from './trendScoutStore';
export * from './dailySuggestionsStore';
export * from './adminStore';
export * from './workStore';
export * from './suitcaseStore';

import { userStore } from './userStore';
import { closetStore } from './closetStore';
import { outfitStore } from './outfitStore';
import { marketplaceStore } from './marketplaceStore';
import { expertsStore } from './expertsStore';
import { trendScoutStore } from './trendScoutStore';
import { suitcaseStore } from './suitcaseStore';
import { dailySuggestionsStore } from './dailySuggestionsStore';
import { adminStore } from './adminStore';

/**
 * Eagerly prewarms all database loading stores when the app loads or user authenticates.
 * Runs in parallel so every screen is instantly populated on first visit.
 */
export async function prewarmAllStores(options: { force?: boolean } = {}): Promise<void> {
  const force = Boolean(options?.force);
  try {
    await Promise.allSettled([
      userStore.prewarm({ force }),
      closetStore.prewarm({ force }),
      outfitStore.prewarm({ force }),
      marketplaceStore.prewarm({ force }),
      marketplaceStore.fetchMyListings(force),
      expertsStore.prewarm({ force }),
      suitcaseStore.prewarm({ force }),
      trendScoutStore.prewarm({ force }),
      dailySuggestionsStore.prewarm({ force }),
    ]);
  } catch (err) {
    console.info('Store prewarming completed with non-fatal notice:', err);
  }
}

/**
 * Clears all cached store data on logout.
 */
export function resetAllStores(): void {
  try {
    userStore.reset();
    closetStore.reset();
    outfitStore.reset();
    marketplaceStore.reset();
    expertsStore.reset();
    trendScoutStore.reset();
    suitcaseStore.reset();
    dailySuggestionsStore.reset();
    adminStore.reset();
  } catch (err) {
    console.info('Reset stores error:', err);
  }
}
