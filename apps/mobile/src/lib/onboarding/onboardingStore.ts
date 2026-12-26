/**
 * apps/mobile/src/lib/onboarding/onboardingStore.ts
 *
 * Native AsyncStorage-backed Onboarding state, starter-capsule scoring,
 * outfit validation/assembly, fit prediction fallback, and backend flush.
 * Mirrors apps/web/src/lib/onboardingStore.js with zero DOM dependencies.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ONBOARDING_STATIC_DATASET,
  ONBOARDING_DATASET_BY_ID,
  type OnboardingStarterItem,
} from './onboardingDataset';
import { labelForSubCategory, labelForItemType, labelForColor, labelForMaterial } from '@mobile/lib/taxonomy';

const CDN_BASE = (process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://dressapp.co').replace(/\/+$/, '');

export const ONBOARDING_DRAFT_KEY = 'dressapp.onboarding_draft';
export const ONBOARDING_COMPLETED_KEY = 'dressapp.onboarding_completed';
export const ONBOARDING_FIRST_OUTFIT_KEY = 'dressapp.onboarding_first_outfit';

// Lightweight pub/sub so RootNavigator exits OnboardingGate immediately on completion.
type OnboardingCompleteListener = () => void;
const _completeListeners = new Set<OnboardingCompleteListener>();

export function addOnboardingCompleteListener(fn: OnboardingCompleteListener): () => void {
  _completeListeners.add(fn);
  return () => {
    _completeListeners.delete(fn);
  };
}

export function emitOnboardingComplete(): void {
  _completeListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

export interface OnboardingMeasurements {
  height_cm: number;
  weight_kg: number;
  waist_cm: number;
  foot_length_cm: number;
  skin_tone: string;
}

export interface OnboardingHair {
  length: 'short' | 'medium' | 'long';
  type: 'straight' | 'wavy' | 'curly' | 'coily';
  color: string;
  style: string;
}

export interface PredictedSizes {
  shoulders: number;
  chest: number;
  hip: number;
  sleeve: number;
  inseam: number;
  outseam: number;
  recommended_sizes: {
    shirt_size: string;
    pants_size: string;
    shoe_size_us: number;
    dress_size: string;
  };
}

export interface OnboardingWeather {
  temp_c: number;
  condition: string;
  city: string | null;
}

export interface OnboardingDraft {
  step: number;
  sex: 'female' | 'male';
  aesthetics: string[];
  color_palette: string[];
  conservativeness: 'low' | 'moderate' | 'high';
  occupation: string;
  is_professional: boolean;
  professional: {
    is_professional: boolean;
    profession: string;
    business: {
      name: string;
      address: string;
      website: string;
      description: string;
    };
  };
  unit_system: 'metric' | 'imperial';
  measurements: OnboardingMeasurements;
  hair: OnboardingHair;
  predicted_sizes: PredictedSizes | null;
  starter_item_ids: string[];
  weather?: OnboardingWeather | null;
  preferred_language?: string;
  updated_at?: string | null;
}

export const DEFAULT_ONBOARDING_DRAFT: OnboardingDraft = {
  step: 1,
  sex: 'female',
  aesthetics: ['minimalist', 'smart_casual'],
  color_palette: ['neutrals'],
  conservativeness: 'moderate',
  occupation: 'office_corporate',
  is_professional: false,
  professional: {
    is_professional: false,
    profession: 'personal_stylist',
    business: {
      name: '',
      address: '',
      website: '',
      description: '',
    },
  },
  unit_system: 'metric',
  measurements: {
    height_cm: 168,
    weight_kg: 62,
    waist_cm: 72,
    foot_length_cm: 24.5,
    skin_tone: '#E0AC69',
  },
  hair: {
    length: 'medium',
    type: 'straight',
    color: 'Brunette',
    style: 'Karre',
  },
  predicted_sizes: null,
  starter_item_ids: [],
  preferred_language: 'en',
  updated_at: null,
};

export function resolveOnboardingImageUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('data:')) return rawUrl;
  return `${CDN_BASE}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
}

export function computeFallbackPrediction({
  height_cm,
  weight_kg,
  waist_cm,
  foot_length_cm,
  sex,
}: {
  height_cm?: number;
  weight_kg?: number;
  waist_cm?: number;
  foot_length_cm?: number;
  sex?: string;
}): PredictedSizes {
  const h = Number(height_cm) || 168;
  const isMale = sex === 'male';
  const baseWeight = isMale ? 76 : 62;
  const w = Number(weight_kg) || baseWeight;
  const wa = Number(waist_cm) || (isMale ? 84 : 70);
  const fl = Number(foot_length_cm) || (isMale ? 27.0 : 24.5);
  const weightRatio = Math.max(0.84, Math.min(1.24, Math.pow(w / baseWeight, 0.35)));

  const shoulders = Math.round((isMale ? h * 0.255 : h * 0.232) * (0.9 + 0.1 * weightRatio) * 10) / 10;
  const chest = Math.round(wa * (isMale ? 1.18 : 1.22) * weightRatio * 10) / 10;
  const hip = Math.round(wa * (isMale ? 1.14 : 1.32) * weightRatio * 10) / 10;
  const sleeve = Math.round(h * 0.36 * 10) / 10;
  const inseam = Math.round(h * 0.45 * 10) / 10;
  const outseam = Math.round(h * 0.61 * 10) / 10;

  let shirt_size = 'M';
  if (chest < 88) shirt_size = 'XS';
  else if (chest < 94) shirt_size = 'S';
  else if (chest < 102) shirt_size = 'M';
  else if (chest < 110) shirt_size = 'L';
  else shirt_size = 'XL';

  const pants_size = isMale ? `${Math.round(wa / 2.54)}W` : shirt_size;
  const shoe_size_us = Math.round(((fl - (isMale ? 18.5 : 17.5)) * 1.2 + 5) * 2) / 2;
  const dress_size = isMale ? 'N/A' : shirt_size;

  return {
    shoulders,
    chest,
    hip,
    sleeve,
    inseam,
    outseam,
    recommended_sizes: {
      shirt_size,
      pants_size,
      shoe_size_us,
      dress_size,
    },
  };
}

// ── Draft Persistence ────────────────────────────────────────────────────────

export async function getOnboardingDraft(): Promise<OnboardingDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(ONBOARDING_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const merged: OnboardingDraft = {
      ...DEFAULT_ONBOARDING_DRAFT,
      ...parsed,
      measurements: {
        ...DEFAULT_ONBOARDING_DRAFT.measurements,
        ...(parsed.measurements || {}),
      },
      hair: {
        ...DEFAULT_ONBOARDING_DRAFT.hair,
        ...(parsed.hair || {}),
      },
      professional: {
        ...DEFAULT_ONBOARDING_DRAFT.professional,
        ...(parsed.professional || {}),
        business: {
          ...DEFAULT_ONBOARDING_DRAFT.professional.business,
          ...(parsed.professional?.business || {}),
        },
      },
    };
    if (!Array.isArray(merged.starter_item_ids) || merged.starter_item_ids.length === 0) {
      merged.starter_item_ids = autoSelectStarterCapsule(merged);
    }
    return merged;
  } catch {
    return null;
  }
}

export type OnboardingDraftPatch = Omit<Partial<OnboardingDraft>, 'measurements' | 'hair' | 'professional'> & {
  measurements?: Partial<OnboardingMeasurements>;
  hair?: Partial<OnboardingHair>;
  professional?: Omit<Partial<OnboardingDraft['professional']>, 'business'> & {
    business?: Partial<OnboardingDraft['professional']['business']>;
  };
};

export async function saveOnboardingDraft(
  patch: OnboardingDraftPatch,
  baseDraft: OnboardingDraft,
): Promise<OnboardingDraft> {
  const next: OnboardingDraft = {
    ...DEFAULT_ONBOARDING_DRAFT,
    ...baseDraft,
    ...patch,
    measurements: {
      ...DEFAULT_ONBOARDING_DRAFT.measurements,
      ...(baseDraft.measurements || {}),
      ...(patch.measurements || {}),
    },
    hair: {
      ...DEFAULT_ONBOARDING_DRAFT.hair,
      ...(baseDraft.hair || {}),
      ...(patch.hair || {}),
    },
    professional: {
      ...DEFAULT_ONBOARDING_DRAFT.professional,
      ...(baseDraft.professional || {}),
      ...(patch.professional || {}),
      business: {
        ...DEFAULT_ONBOARDING_DRAFT.professional.business,
        ...(baseDraft.professional?.business || {}),
        ...(patch.professional?.business || {}),
      },
    },
    updated_at: new Date().toISOString(),
  };
  await AsyncStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

export async function clearOnboardingDraft(): Promise<void> {
  await AsyncStorage.removeItem(ONBOARDING_DRAFT_KEY).catch(() => {});
}

export async function markOnboardingCompleted(userId = 'done'): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_COMPLETED_KEY, String(userId || 'done')).catch(() => {});
}

export async function hasCompletedOnboarding(user: any, hasClosetItems = false): Promise<boolean> {
  if (hasClosetItems) return true;
  if (user?.onboarding_completed === true) return true;
  if (user?.migration_flag) return true;
  try {
    const done = await AsyncStorage.getItem(ONBOARDING_COMPLETED_KEY);
    if (done && (!user?.id || done === String(user.id) || done === 'done')) {
      return true;
    }
  } catch {}
  if (!user) return false;
  const bm = user.body_measurements || user.measurements || {};
  const hasMeasurements = Boolean((bm.height || bm.height_cm) && (bm.weight || bm.weight_kg));
  const hasAesthetics = Boolean(
    Array.isArray(user.style_profile?.aesthetics) && user.style_profile.aesthetics.length > 0,
  );
  return hasMeasurements && hasAesthetics;
}

// ── Starter Capsule Ranking & Outfit Validation ──────────────────────────────

const OUTER_OR_MID_RE =
  /\b(sweater|sweatshirt|hoodie|cardigan|vest|waistcoat|knitwear|pullover|blazer|coat|jacket|trench|achkan|overshirt|shacket)\b/i;

export function isStarterOuterOrMidLayer(item: OnboardingStarterItem): boolean {
  const cat = String(item.category || '').trim().toLowerCase();
  if (cat === 'outerwear' || cat === 'mid layer' || cat === 'outer layer') return true;
  if (cat !== 'top') return false;
  const subText = [item.sub_category, item.item_type, item.name, item.title].filter(Boolean).join(' ').toLowerCase();
  return OUTER_OR_MID_RE.test(subText);
}

export function isStarterTrueBaseTop(item: OnboardingStarterItem): boolean {
  const cat = String(item.category || '').trim().toLowerCase();
  if (cat !== 'top' && cat !== 'base layer') return false;
  return !isStarterOuterOrMidLayer(item);
}

export function getStarterCapsuleForUser({
  sex = 'female',
  aesthetics = [],
  conservativeness = 'moderate',
  occupation = '',
}: {
  sex?: string;
  aesthetics?: string[];
  conservativeness?: string;
  occupation?: string;
} = {}): OnboardingStarterItem[] {
  const normalizedSex = sex === 'male' ? 'male' : 'female';
  const pool = ONBOARDING_STATIC_DATASET.filter((item) => item.sex === normalizedSex);
  const aestheticSet = new Set((aesthetics || []).map((a) => String(a).toLowerCase()));
  const occ = String(occupation || '').toLowerCase();

  const scored = pool.map((item, idx) => {
    let score = 0;
    (item.aesthetics || []).forEach((tag) => {
      if (aestheticSet.has(String(tag).toLowerCase())) score += 10;
    });
    if (conservativeness === 'high') {
      if (item.conservativeness === 'high') score += 8;
      if (['Abaya', 'Kaftan', 'Kurta Set', 'Saree', 'Thobe', 'Kurta', 'Tunic', 'Achkan', 'Waistcoat'].includes(item.sub_category || '')) {
        score += 6;
      }
    } else if (conservativeness === 'moderate') {
      if (item.conservativeness === 'moderate' || item.conservativeness === 'high') score += 4;
    }
    if (occ.includes('office') || occ.includes('corporate') || aestheticSet.has('business')) {
      if (item.dress_code === 'business' || item.dress_code === 'formal') score += 7;
    }
    if (occ.includes('remote') || occ.includes('student') || aestheticSet.has('relaxed')) {
      if (item.dress_code === 'casual' || item.dress_code === 'smart-casual') score += 5;
    }
    if (occ.includes('events') || aestheticSet.has('traditional')) {
      if (item.dress_code === 'formal' || (item.aesthetics || []).includes('traditional')) score += 6;
    }
    return { item, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((e) => e.item);
}

export interface SelectionValidation {
  isComplete: boolean;
  totalSelected: number;
  hasFullBodyPath: boolean;
  hasSeparatesPath: boolean;
  counts: {
    fullBody: number;
    top: number;
    baseTop: number;
    bottom: number;
    outerwear: number;
    footwear: number;
  };
}

export function validateStarterSelection(selectedIds: string[] = []): SelectionValidation {
  const uniqueIds = Array.from(new Set(selectedIds || []));
  const items = uniqueIds.map((id) => ONBOARDING_DATASET_BY_ID[id]).filter(Boolean);

  const counts = { fullBody: 0, top: 0, baseTop: 0, bottom: 0, outerwear: 0, footwear: 0 };
  items.forEach((item) => {
    const cat = String(item.category || '').toLowerCase();
    if (cat === 'full body' || cat === 'dress') counts.fullBody += 1;
    else if (cat === 'top') {
      counts.top += 1;
      if (isStarterTrueBaseTop(item)) counts.baseTop += 1;
      else counts.outerwear += 1;
    } else if (cat === 'bottom') counts.bottom += 1;
    else if (cat === 'outerwear') counts.outerwear += 1;
    else if (cat === 'footwear') counts.footwear += 1;
  });

  const hasFullBodyPath = counts.fullBody >= 1 && counts.footwear >= 1;
  const hasSeparatesPath = counts.baseTop >= 1 && counts.bottom >= 1 && counts.footwear >= 1;
  const isComplete = items.length >= 4 && (hasFullBodyPath || hasSeparatesPath);

  return { isComplete, totalSelected: items.length, hasFullBodyPath, hasSeparatesPath, counts };
}

export function autoSelectStarterCapsule({
  sex = 'female',
  aesthetics = [],
  conservativeness = 'moderate',
  occupation = '',
  weather = { temp_c: 20 },
}: {
  sex?: string;
  aesthetics?: string[];
  conservativeness?: string;
  occupation?: string;
  weather?: { temp_c?: number } | null;
}): string[] {
  const ranked = getStarterCapsuleForUser({ sex, aesthetics, conservativeness, occupation });
  const temp = Number.isFinite(Number(weather?.temp_c)) ? Number(weather?.temp_c) : 20;
  const aestheticSet = new Set((aesthetics || []).map((a) => String(a).toLowerCase()));

  const seasonAllowed = (item: OnboardingStarterItem) => {
    const seasons = (item.season || []).map((s) => s.toLowerCase());
    if (seasons.length === 0) return true;
    if (temp <= 14) return seasons.includes('winter') || seasons.includes('fall');
    if (temp >= 23) return seasons.includes('summer') || seasons.includes('spring');
    return true;
  };
  const prefer = (list: OnboardingStarterItem[]) => {
    const ok = list.filter(seasonAllowed);
    return ok.length > 0 ? ok : list;
  };

  const fullBodies = prefer(ranked.filter((i) => i.category === 'Full Body'));
  const baseTops = prefer(ranked.filter((i) => isStarterTrueBaseTop(i)));
  const bottoms = prefer(ranked.filter((i) => i.category === 'Bottom'));
  const outerwears = prefer(ranked.filter((i) => i.category === 'Outerwear' || isStarterOuterOrMidLayer(i)));
  const footwears = prefer(ranked.filter((i) => i.category === 'Footwear'));

  const selected: string[] = [];
  const push = (it?: OnboardingStarterItem) => {
    if (it && !selected.includes(it.id)) selected.push(it.id);
  };

  const prefersFullBody =
    (aestheticSet.has('traditional') || aestheticSet.has('modest') || aestheticSet.has('dresses_skirts')) &&
    fullBodies.length > 0;

  if (prefersFullBody) {
    push(fullBodies[0]);
    push(footwears[0]);
    push(baseTops[0]);
    if (temp <= 19 && outerwears[0]) push(outerwears[0]);
    else push(bottoms[0]);
  } else {
    push(baseTops[0]);
    push(bottoms[0]);
    push(footwears[0]);
    if (temp <= 19 && outerwears[0]) push(outerwears[0]);
    else if (fullBodies[0]) push(fullBodies[0]);
    else push(baseTops[1]);
  }

  for (const item of ranked) {
    if (selected.length >= 4) break;
    push(item);
  }
  return selected;
}

export interface AssembledStarterOutfit {
  mode: 'full_body' | 'separates';
  pieces: OnboardingStarterItem[];
  avatarOutfitItems: Record<string, any>;
}

function toStarterAvatarEntry(item: OnboardingStarterItem, role: string) {
  const overlayUrl = resolveOnboardingImageUrl(item.avatar_overlay_url || item.image_url);
  const cutoutUrl = resolveOnboardingImageUrl(item.image_url);
  return {
    id: item.id,
    closet_item_id: item.id,
    role,
    title: item.title,
    name: item.name || item.title,
    category: item.category,
    sub_category: item.sub_category,
    item_type: item.item_type,
    dress_code: item.dress_code,
    color: item.color,
    url: overlayUrl,
    imageUrl: overlayUrl,
    image_url: cutoutUrl,
    clean_image_url: cutoutUrl,
    original_image_url: cutoutUrl,
    avatar_overlay_url: item.avatar_overlay_url ? resolveOnboardingImageUrl(item.avatar_overlay_url) : null,
    is_starter_capsule: true,
  };
}

export function assembleStarterOutfit(selectedIds: string[] = []): AssembledStarterOutfit {
  const items = Array.from(new Set(selectedIds || []))
    .map((id) => ONBOARDING_DATASET_BY_ID[id])
    .filter(Boolean);

  const fullBody = items.find((i) => i.category === 'Full Body');
  const baseTop = items.find((i) => isStarterTrueBaseTop(i));
  const bottom = items.find((i) => i.category === 'Bottom');
  const outer = items.find((i) => i.category === 'Outerwear' || isStarterOuterOrMidLayer(i));
  const footwear = items.find((i) => i.category === 'Footwear');

  const avatarOutfitItems: Record<string, any> = {};

  if (fullBody && (!baseTop || !bottom)) {
    avatarOutfitItems.dress = toStarterAvatarEntry(fullBody, 'dress');
    if (outer) avatarOutfitItems.outerwear = toStarterAvatarEntry(outer, 'outerwear');
    if (footwear) avatarOutfitItems.shoes = toStarterAvatarEntry(footwear, 'shoes');
    const pieces = [fullBody, outer, footwear].filter(Boolean) as OnboardingStarterItem[];
    return { mode: 'full_body', pieces, avatarOutfitItems };
  }

  if (baseTop) avatarOutfitItems.top = toStarterAvatarEntry(baseTop, 'top');
  if (bottom) avatarOutfitItems.bottom = toStarterAvatarEntry(bottom, 'bottom');
  if (outer) avatarOutfitItems.outerwear = toStarterAvatarEntry(outer, 'outerwear');
  if (footwear) avatarOutfitItems.shoes = toStarterAvatarEntry(footwear, 'shoes');
  const pieces = [baseTop, bottom, outer, footwear].filter(Boolean) as OnboardingStarterItem[];
  return { mode: 'separates', pieces: pieces.length > 0 ? pieces : items.slice(0, 4), avatarOutfitItems };
}

// ── Backend Persistence Flush ────────────────────────────────────────────────

export async function flushOnboardingDraftToBackend({
  api,
  closetStore,
  currentUser,
  draft,
  t,
}: {
  api: any;
  closetStore: any;
  currentUser?: any;
  draft: OnboardingDraft;
  t?: any;
}): Promise<{ updatedUser: any; seededCount: number }> {
  const m = draft.measurements || DEFAULT_ONBOARDING_DRAFT.measurements;
  const pred =
    draft.predicted_sizes ||
    computeFallbackPrediction({
      height_cm: m.height_cm,
      waist_cm: m.waist_cm,
      foot_length_cm: m.foot_length_cm,
      sex: draft.sex,
    });

  const profilePatch: Record<string, any> = {
    gender: draft.sex,
    preferred_language: draft.preferred_language || 'en',
    skin_tone: m.skin_tone || '#E0AC69',
    hair: {
      ...(currentUser?.hair || {}),
      ...(draft.hair || DEFAULT_ONBOARDING_DRAFT.hair),
    },
    body_measurements: {
      ...(currentUser?.body_measurements || {}),
      height: Number(m.height_cm) || 168,
      weight: Number(m.weight_kg) || 62,
      waist: Number(m.waist_cm) || 72,
      foot_length: Number(m.foot_length_cm) || 24.5,
      shoulders: pred.shoulders,
      chest: pred.chest,
      hip: pred.hip,
      arm_length: pred.sleeve,
      inseam: pred.inseam,
      outseam: pred.outseam,
    },
    size_passport: pred.recommended_sizes,
    style_profile: {
      ...(currentUser?.style_profile || {}),
      aesthetics: draft.aesthetics || [],
      color_palette: draft.color_palette || [],
      conservativeness: draft.conservativeness || 'moderate',
      occupation: draft.occupation || 'office_corporate',
      unit_system: draft.unit_system || 'metric',
    },
    onboarding_completed: true,
  };

  if (draft.is_professional || draft.professional?.is_professional) {
    profilePatch.professional = {
      ...(currentUser?.professional || {}),
      is_professional: true,
      profession: draft.professional?.profession || 'personal_stylist',
      approval_status: currentUser?.professional?.approval_status || 'self',
      business: {
        ...(currentUser?.professional?.business || {}),
        ...(draft.professional?.business || {}),
      },
    };
  }

  let updatedUser = currentUser;
  const updateUserFn = api.patchMe || api.updateMe;
  if (typeof updateUserFn === 'function') {
    try {
      updatedUser = await updateUserFn(profilePatch);
    } catch (err) {
      console.warn('[Onboarding] profile patch warning:', err);
    }
  }

  // Seed selected starter capsule items idempotently into user's closet
  const createItemFn = api.createItem || api.closet?.createItem;
  const selectedIds = Array.from(new Set(draft.starter_item_ids || []));
  const existingItems: any[] = closetStore?.getSnapshot?.()?.items || [];
  let seededCount = 0;

  if (typeof createItemFn === 'function' && selectedIds.length > 0) {
    for (const starterId of selectedIds) {
      const tmpl = ONBOARDING_DATASET_BY_ID[starterId];
      if (!tmpl) continue;
      const absImg = resolveOnboardingImageUrl(tmpl.image_url);
      const alreadyExists = existingItems.some(
        (ci) =>
          ci &&
          (ci.clean_image_url === absImg ||
            ci.original_image_url === absImg ||
            ci.clean_image_url === tmpl.image_url ||
            (ci.is_starter_capsule && (ci.title === tmpl.title || ci.name === tmpl.name))),
      );
      if (alreadyExists) continue;

      const localizedTitle = t ? t(`onboarding.items.${tmpl.id}`, { defaultValue: tmpl.title }) : tmpl.title;
      const localizedSub = t ? labelForSubCategory(tmpl.sub_category, t) : tmpl.sub_category;
      const localizedType = t ? labelForItemType(tmpl.item_type, t) : tmpl.item_type;
      const localizedColor = t ? labelForColor(tmpl.color, t) : tmpl.color;
      const localizedMaterial = t ? labelForMaterial(tmpl.material, t) : tmpl.material;

      try {
        const created = await createItemFn({
          source: 'Private',
          name: localizedTitle,
          title: localizedTitle,
          caption: tmpl.caption || '',
          category: tmpl.category,
          sub_category: localizedSub,
          item_type: localizedType,
          gender: tmpl.gender,
          dress_code: tmpl.dress_code,
          season: tmpl.season,
          color: localizedColor,
          colors: tmpl.colors,
          material: localizedMaterial,
          fabric_materials: tmpl.fabric_materials,
          pattern: tmpl.pattern,
          tags: Array.from(new Set(['starter_capsule', ...(tmpl.tags || [])])),
          original_image_url: absImg,
          clean_image_url: absImg,
          clean_image_status: 'ready',
          is_starter_capsule: true,
        });
        if (created) {
          seededCount += 1;
          try {
            await closetStore?.upsert?.(created);
          } catch {}
        }
      } catch (err) {
        console.warn(`[Onboarding] failed seeding ${starterId}:`, err);
      }
    }
  }

  await markOnboardingCompleted(updatedUser?.id || currentUser?.id || 'done');
  await clearOnboardingDraft();
  return { updatedUser, seededCount };
}
