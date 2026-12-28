export const ONBOARDING_DRAFT_KEY = 'dressapp.onboarding_draft';
export const ONBOARDING_COMPLETED_KEY = 'dressapp.onboarding_completed';
export const ONBOARDING_FIRST_OUTFIT_KEY = 'dressapp.onboarding_first_outfit';
export const ONBOARDING_TOUR_PENDING_KEY = 'dressapp.closet_tour_pending';
export const ONBOARDING_TOUR_COMPLETED_KEY = 'dressapp.closet_tour_completed';
export const STYLIST_TOUR_PENDING_KEY = 'dressapp.stylist_tour_pending';
export const STYLIST_TOUR_COMPLETED_KEY = 'dressapp.stylist_tour_completed';

export function hasCompletedOnboarding(user, hasClosetItems = false) {
  if (hasClosetItems) return true;
  if (typeof window !== 'undefined') {
    try {
      const done = window.localStorage.getItem(ONBOARDING_COMPLETED_KEY);
      if (done && (!user?.id || done === String(user.id) || done === 'done')) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  if (!user) return false;
  const bm = user.body_measurements || user.measurements || {};
  const hasMeasurements = Boolean(
    (bm.height || bm.height_cm) && (bm.weight || bm.weight_kg)
  );
  const hasStyleAesthetics = Boolean(
    Array.isArray(user.style_profile?.aesthetics) && user.style_profile.aesthetics.length > 0
  );
  const hasMigrationFlag = Boolean(user.migration_flag);
  return (hasMeasurements && hasStyleAesthetics) || hasMigrationFlag;
}
