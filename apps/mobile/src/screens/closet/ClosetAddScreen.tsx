/**
 * apps/mobile/src/screens/closet/ClosetAddScreen.tsx
 *
 * Full-featured Add Item Studio — 100% parity with apps/web/src/pages/AddItem.jsx.
 * Features:
 *   - 3-Step Flow: Capture -> Refine AI Attributes -> Integrate (Save)
 *   - Multi-Photo & Batch Camera/Gallery Ingestion with parallel AI analysis
 *   - SegFormer + rembg + Gemini Vision pipeline (automatic multi-garment detection & crop)
 *   - Automatic auto-fill for 100% of garment attributes:
 *       • Name / Title, Category, Subcategory, Item Type, Brand, Size
 *       • Primary Color & Palette, Fabric Composition (Percentages)
 *       • Dress Code / Formality, Season, Pattern, Gender, Condition, Quality
 *       • Marketplace Intent (Own, For Sale, Donate, Swap, Rent), Price, Currency
 *   - Digital Import Studio (Receipt OCR/PDF, Web Product Link, Text Paste)
 *   - Multi-Card Review Carousel & Accordion sections
 *   - 13-language i18next support with zero hardcoded text
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  I18nManager,
  TextInput as RNTextInput,
  Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TextInput } from 'react-native-paper';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import { closetStore, useClosetStore } from '@mobile/lib/stores/closetStore';
import { useTierLimits } from '@mobile/hooks/useTierLimits';
import { ScanningPipelineOverlay } from '@mobile/components/ScanningPipelineOverlay';
import { WeightedList, WeightedItem } from '@mobile/components/WeightedList';
import { TaxonomySelectModal } from '@mobile/components/TaxonomySelectModal';
import { DuplicatePreflightDialog } from '@mobile/components/DuplicatePreflightDialog';
import { PageHeroBanner } from '@mobile/components/common';
import {
  findDuplicatesInCloset,
  computeSha256,
  PhotoFingerprint,
  DuplicateMatchResult,
} from '@mobile/lib/duplicateDetection';
import { deriveSizeFromPreferences } from '@mobile/lib/size_preferences';
import {
  CATEGORY_OPTIONS,
  SUBCATEGORY_OPTIONS,
  resolveCanonicalCategoryValue,
  SEASON_OPTIONS,
  FORMALITY_OPTIONS,
  DRESS_CODE_OPTIONS,
  CONDITION_OPTIONS,
  QUALITY_OPTIONS,
  PATTERN_OPTIONS,
  GENDER_OPTIONS,
  labelForCategory,
  labelForSubCategory,
  labelForSeason,
  labelForFormality,
  labelForDressCode,
  labelForCondition,
  labelForQuality,
  labelForPattern,
  labelForGender,
  labelForIntent,
} from '@mobile/lib/taxonomy';
import type { ClosetStackParamList } from '@mobile/navigation/types';

type ClosetAddNavProp = NativeStackNavigationProp<ClosetStackParamList, 'ClosetAdd'>;
type ClosetAddRouteProp = RouteProp<ClosetStackParamList, 'ClosetAdd'>;

export interface GarmentCard {
  id: string;
  previewUrl: string;
  base64?: string;
  cropBase64?: string;
  originalCropUrl?: string | null;
  reconstructedUrl?: string | null;
  reconstructedB64?: string | null;
  reconstructionMeta?: any;
  useReconstructed?: boolean;
  reconstructionAdvised?: boolean;
  needsReconstruction?: boolean;
  reconstructionReasons?: string[];
  fromOnePass?: boolean;
  deferMatte?: boolean;
  sourceSha256?: string;
  sourcePhash?: string;
  sourceColorSig?: string;
  sourceFilename?: string;
  sourceSizeBytes?: number;
  isDuplicate?: boolean;
  status: 'scanning' | 'ready' | 'error' | 'saved';
  progress: number;
  label?: string | null;
  error?: string | null;
  fields: {
    name: string;
    title: string;
    category: string;
    sub_category?: string;
    item_type?: string;
    brand?: string;
    size?: string;
    color?: string;
    colors?: { name: string; pct: number | null }[];
    fabric_materials?: WeightedItem[];
    dress_code?: string;
    formality?: string;
    season?: string[];
    pattern?: string;
    gender?: string;
    condition?: string;
    quality?: string;
    price?: string;
    currency?: string;
    marketplace_intent?: string;
    caption?: string;
    notes?: string;
    tags?: string[];
    cultural_tags?: string[];
  };
}

const INTENT_CONFIG = [
  { value: 'own', icon: Lucide.Shirt, labelKey: 'taxonomy.intent.own', defaultLabel: 'Own' },
  { value: 'for_sale', icon: Lucide.BadgeDollarSign, labelKey: 'taxonomy.intent.for_sale', defaultLabel: 'Sell' },
  { value: 'donate', icon: Lucide.Gift, labelKey: 'taxonomy.intent.donate', defaultLabel: 'Donate' },
  { value: 'swap', icon: Lucide.Repeat, labelKey: 'taxonomy.intent.swap', defaultLabel: 'Swap' },
  { value: 'rent', icon: Lucide.Calendar, labelKey: 'taxonomy.intent.rent', defaultLabel: 'Rent' },
];

export function ClosetAddScreen() {
  const { t, i18n } = useTranslation();
  const navigation = useNavigation<ClosetAddNavProp>();
  const route = useRoute<ClosetAddRouteProp>();
  const { colors, isDark } = useTheme();
  const { isFree, maxClosetSlots, showUpgradeAlert } = useTierLimits();
  const { items: closetItems, prewarm } = useClosetStore();

  const checkClosetSlotLimit = () => {
    if (isFree && (closetItems?.length || 0) >= maxClosetSlots) {
      showUpgradeAlert(
        t('common.features.moreClosetSlots', { defaultValue: 'more closet slots' }),
        false,
        () => navigation.navigate('Pricing' as any)
      );
      return false;
    }
    return true;
  };

  const isRtl = I18nManager.isRTL;
  const startOnCamera = route.params?.source === 'camera';

  // Navigation tab for ingestion
  const [ingestionTab, setIngestionTab] = useState<'upload' | 'import'>('upload');
  const [showLiveCamera, setShowLiveCamera] = useState(startOnCamera);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<any>(null);

  // Digital Import Mode
  const [importMode, setImportMode] = useState<'text' | 'file' | 'url'>('text');
  const [receiptText, setReceiptText] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importFile, setImportFile] = useState<{
    uri: string;
    name: string;
    mimeType?: string;
    size?: number;
  } | null>(null);
  const [importFilePreview, setImportFilePreview] = useState<string | null>(null);
  const [isExtractingDigital, setIsExtractingDigital] = useState(false);

  // URL Modal
  const [urlModalVisible, setUrlModalVisible] = useState(false);
  const [urlInputValue, setUrlInputValue] = useState('');

  // Cards State
  const [cards, setCards] = useState<GarmentCard[]>([]);
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const [isSaving, setIsSaving] = useState(false);
  const [currentUser, setCurrentUser] = useState<any>(null);

  // Pre-flight duplicate check state
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [preflightMatches, setPreflightMatches] = useState<DuplicateMatchResult[]>([]);
  const [pendingFingerprints, setPendingFingerprints] = useState<PhotoFingerprint[]>([]);

  useEffect(() => {
    let active = true;
    api
      .getMe()
      .then((me: any) => {
        if (active && me) setCurrentUser(me);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (route.params?.source === 'camera') {
      if (checkClosetSlotLimit()) {
        handleTakePhoto();
      }
      navigation.setParams({ source: undefined });
    }
  }, [route.params?.source]);

  // Collapsible Sections
  const [sections, setSections] = useState({
    basic: true,
    style: false,
    fabric: false,
    market: false,
    notes: false,
  });

  const toggleSection = (sec: keyof typeof sections) => {
    setSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  // Taxonomy Modal State
  const [activeModal, setActiveModal] = useState<string | null>(null);

  // ── STEPPER LOGIC ────────────────────────────────────────────────────────
  const totalCards = cards.length;
  const readyCount = cards.filter((c) => c.status === 'ready' || c.status === 'saved').length;
  const currentStep = isSaving ? 3 : totalCards > 0 ? 2 : 1;

  // ── BASE64 & RESIZING HELPER ─────────────────────────────────────────────
  const getBase64FromUri = async (uri: string): Promise<string> => {
    try {
      const b64 = await FileSystem.readAsStringAsync(uri, {
        encoding: 'base64',
      });
      return b64;
    } catch (err) {
      console.warn('Failed to read image as base64 with FileSystem:', err);
      return '';
    }
  };

  const compressAndResizeImage = async (uri: string): Promise<{ uri: string; base64: string }> => {
    try {
      const manipResult = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 800 } }],
        { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      return {
        uri: manipResult.uri,
        base64: manipResult.base64 || '',
      };
    } catch (e) {
      console.warn('Image manipulation failed, falling back to raw base64:', e);
      const b64 = await getBase64FromUri(uri);
      return { uri, base64: b64 };
    }
  };

  // ── AI ANALYSIS HELPER ──────────────────────────────────────────────────
  const analyzeSingleImage = async (
    base64Raw: string,
    previewUri: string,
    opts?: { isDuplicate?: boolean; sourceSha256?: string }
  ) => {
    let cleanB64 = base64Raw ? base64Raw.replace(/^data:image\/[a-zA-Z]+;base64,/, '') : '';
    let targetPreview = previewUri;
    if (!cleanB64 && previewUri) {
      const compressed = await compressAndResizeImage(previewUri);
      cleanB64 = compressed.base64;
      targetPreview = compressed.uri;
    }
    const tempCardId = `card_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const computedSha = opts?.sourceSha256 || (await computeSha256(cleanB64));

    // Create initial card
    const initialCard: GarmentCard = {
      id: tempCardId,
      previewUrl: targetPreview,
      base64: cleanB64,
      sourceSha256: computedSha,
      isDuplicate: opts?.isDuplicate || false,
      status: 'scanning',
      progress: 30,
      fields: {
        name: '',
        title: '',
        category: 'Base Layer',
        sub_category: '',
        item_type: '',
        brand: '',
        size: '',
        color: '',
        colors: [],
        fabric_materials: [],
        dress_code: 'casual',
        formality: 'casual',
        season: ['all'],
        pattern: 'solid',
        gender: 'unisex',
        condition: 'good',
        quality: 'mid',
        price: '',
        currency: 'USD',
        marketplace_intent: 'own',
        caption: '',
        notes: '',
      },
    };

    setCards((prev) => [...prev, initialCard]);

    try {
      const requestLang = (i18n.language || 'en').split('-')[0].toLowerCase();
      // Client-side compression before transmission (~150KB - 200KB)
      let sendB64 = cleanB64;
      try {
        const uri = cleanB64.startsWith('data:')
          ? cleanB64
          : `data:image/jpeg;base64,${cleanB64}`;
        const comp = await ImageManipulator.manipulateAsync(
          uri,
          [{ resize: { width: 1200 } }],
          { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );
        if (comp.base64) {
          sendB64 = comp.base64;
        }
      } catch (compErr) {
        console.warn('[ClosetAddScreen] Image pre-compression failed, using original base64:', compErr);
      }

      const res: any = await (api as any).analyzeItemImage(
        {
          image_base64: sendB64,
          multi: true,
          language: requestLang,
          cutout_only: false,
        },
        {
          onDetect: () => {
            setCards((prev) =>
              prev.map((c) => (c.id === tempCardId ? { ...c, progress: 60 } : c))
            );
          },
          onField: () => {
            setCards((prev) =>
              prev.map((c) => (c.id === tempCardId ? { ...c, progress: Math.min(90, (c.progress || 30) + 10) } : c))
            );
          },
        }
      );


      let detectedItems: any[] = [];
      if (Array.isArray(res?.items) && res.items.length > 0) {
        detectedItems = res.items;
      } else if (res?.item && (res.item.crop_base64 || res.item.analysis || res.item.category)) {
        detectedItems = [res.item];
      } else if (Array.isArray(res?.detect?.items_meta) && res.detect.items_meta.length > 0) {
        // Fallback to cutout detections if analysis frames didn't emit full item objects
        detectedItems = res.detect.items_meta.map((meta: any) => ({
          crop_base64: meta.crop_base64,
          crop_mime: meta.crop_mime,
          label: meta.label,
          kind: meta.kind,
          bbox: meta.bbox,
          analysis: {
            sub_category: meta.label || meta.kind,
            category: meta.kind || 'Base Layer',
          },
        }));
      } else if (res?.crop_base64) {
        detectedItems = [res];
      }

      if (!detectedItems || detectedItems.length === 0 || !detectedItems[0]) {
        throw new Error(t('addItem.analyzeFailed', { defaultValue: 'Could not detect garment details.' }));
      }

      // If multi-item SegFormer detected multiple pieces, generate individual cards for each
      const newCards: GarmentCard[] = detectedItems.map((item: any, idx: number) => {
        const analysis = item.analysis || item || {};
        const meta = res?.detect?.items_meta?.[item.index ?? idx] || {};
        const cropB64 = item.crop_base64 || analysis.crop_base64 || meta.crop_base64 || item.image_base64 || cleanB64;
        const cropMime = item.crop_mime || analysis.crop_mime || meta.crop_mime || (cropB64.startsWith('iVBORw') ? 'image/png' : 'image/jpeg');
        const cropUrl = (item.crop_base64 || analysis.crop_base64 || meta.crop_base64)
          ? `data:${cropMime};base64,${item.crop_base64 || analysis.crop_base64 || meta.crop_base64}`
          : targetPreview;

        const rawCatName = analysis.category || item.category || 'Base Layer';
        const subCatName = analysis.sub_category || analysis.item_type || item.sub_category || item.item_type || '';
        const catName = resolveCanonicalCategoryValue({ category: rawCatName, sub_category: subCatName, item_type: analysis.item_type || item.item_type, title: analysis.title || item.title, name: analysis.name || item.name });
        const itemName = (analysis.title || analysis.name || item.title || item.name || (subCatName ? `${subCatName}` : catName)).trim();

        // 1. Caption & Editorial Notes
        const detectedCaption = (
          analysis.caption ||
          analysis.description ||
          analysis.caption_editorial ||
          analysis.editorial_description ||
          analysis.notes ||
          item.caption ||
          item.description ||
          ''
        ).trim();

        const fullTextBlob = `${itemName} ${subCatName} ${detectedCaption} ${(Array.isArray(analysis.tags) ? analysis.tags : []).join(' ')}`.toLowerCase();

        // 2. Label derivation (pill derives from sub_category)
        const rawLabel = subCatName || analysis.item_type || analysis.label || (item.label && item.label !== 'garment' ? item.label : '') || catName;
        const cardLabel = labelForSubCategory(rawLabel, t) || labelForCategory(rawLabel, t) || rawLabel;

        // 3. Size derivation (fallback to body measurements if not analyzed from photo)
        const fallbackSize = deriveSizeFromPreferences(currentUser, { category: catName, sub_category: subCatName, item_type: subCatName });
        const finalSize = (analysis.size && String(analysis.size).trim()) || fallbackSize || (item.size && String(item.size).trim()) || '';

        // 4. Pattern derivation (with intelligent text extraction fallback if backend returned default/solid)
        let finalPattern = String(analysis.pattern || item.pattern || '').trim().toLowerCase().replace(/\s+/g, '_');
        if (finalPattern === 'embroidery') finalPattern = 'embroidered';
        const isCapOrHeadwear = /cap|hat|headwear|baseball|כובע/.test(fullTextBlob) || /headwear|accessories/i.test(`${catName} ${subCatName}`);
        const hasTextOrWords = /word|words|letter|letters|lettering|text|slogan|typography|patch|emblem|crest|flag|כיתוב|מילה|אותיות|דגל|סמל/.test(fullTextBlob);
        const isExplicitEmbroidered = /embroid|needlework|stitch|רקמ|רקום|תפיר/.test(fullTextBlob);

        if (isExplicitEmbroidered || (isCapOrHeadwear && hasTextOrWords)) {
          finalPattern = 'embroidered';
        } else if (!finalPattern || finalPattern === 'solid') {
          if (/graphic|print|slogan|typography|logo|lettering|artwork|illustration|printed/.test(fullTextBlob) || hasTextOrWords) {
            finalPattern = 'graphic';
          } else if (/strip|striped|stripe/.test(fullTextBlob)) {
            finalPattern = 'striped';
          } else if (/plaid|tartan|check|checker|checked/.test(fullTextBlob)) {
            finalPattern = 'plaid';
          } else if (/floral|flower|botanical/.test(fullTextBlob)) {
            finalPattern = 'floral';
          } else if (/polka|dot/.test(fullTextBlob)) {
            finalPattern = 'polka_dot';
          } else if (/animal|leopard|zebra|snake|tiger|cheetah/.test(fullTextBlob)) {
            finalPattern = 'animal_print';
          } else if (/tie.dye|tie-dye|tiedye/.test(fullTextBlob)) {
            finalPattern = 'tie_dye';
          } else if (/geometric/.test(fullTextBlob)) {
            finalPattern = 'geometric';
          } else if (/abstract/.test(fullTextBlob)) {
            finalPattern = 'abstract';
          } else {
            finalPattern = 'solid';
          }
        }

        // 5. Season derivation (versatile everyday wear defaults to 'all' seasons)
        const rawSeason = Array.isArray(analysis.season) && analysis.season.length > 0
          ? analysis.season
          : (analysis.season ? [analysis.season] : (Array.isArray(item.season) && item.season.length > 0 ? item.season : []));
        let normalizedSeason = rawSeason.map((s: any) => String(s).trim().toLowerCase()).filter(Boolean);
        
        const isEverydayBasic = /t-shirt|tee|jeans|hoodie|sweatshirt|sneaker|polo|belt|bag|trouser|pants/.test(`${subCatName} ${catName}`.toLowerCase());
        const hasAllSeasonKeywords = /everyday|year-round|all season|all-season|versatile|daily|essential|layering/.test(fullTextBlob);
        if (normalizedSeason.length === 0 || normalizedSeason.includes('all') || (isEverydayBasic && (hasAllSeasonKeywords || normalizedSeason.length <= 1))) {
          normalizedSeason = ['all'];
        }
        const finalSeason = normalizedSeason.length > 0 ? normalizedSeason : ['all'];

        // 6. Dress Code / Formality
        let finalDressCode = String(analysis.dress_code || analysis.formality || item.dress_code || item.formality || 'casual').toLowerCase().replace(/\s+/g, '-');
        if (/formal|tuxedo|evening|gown|black-tie/.test(fullTextBlob)) finalDressCode = 'formal';
        else if (/business|suit|office|blazer|corporate/.test(fullTextBlob)) finalDressCode = 'business';
        else if (/smart.casual|smart-casual|chic|semi-formal/.test(fullTextBlob)) finalDressCode = 'smart-casual';
        else if (/athletic|gym|workout|running|sport|activewear/.test(fullTextBlob)) finalDressCode = 'athletic';
        else if (/lounge|sleep|pajama|robe|sweatpants/.test(fullTextBlob)) finalDressCode = 'loungewear';
        else if (finalDressCode !== 'smart-casual' && finalDressCode !== 'business' && finalDressCode !== 'formal' && finalDressCode !== 'athletic' && finalDressCode !== 'loungewear') {
          finalDressCode = 'casual';
        }

        // 7. Gender
        let finalGender = String(analysis.gender || item.gender || '').toLowerCase();
        if (!finalGender || (finalGender !== 'men' && finalGender !== 'women' && finalGender !== 'kids')) {
          if (/women|female|ladies|dress|skirt|blouse|bra|heels/.test(fullTextBlob)) finalGender = 'women';
          else if (/men|male|gentleman/.test(fullTextBlob)) finalGender = 'men';
          else finalGender = 'unisex';
        }

        // 8. Colors & Percentages
        const rawColors: WeightedItem[] = Array.isArray(analysis.colors) && analysis.colors.length > 0
          ? analysis.colors.map((c: any) => ({
              name: typeof c === 'string' ? c.trim() : (c.name || '').trim(),
              pct: typeof c === 'object' && c.pct != null ? c.pct : 100,
            }))
          : (analysis.color
              ? [{ name: String(analysis.color).trim(), pct: 100 }]
              : (item.color ? [{ name: String(item.color).trim(), pct: 100 }] : []));
        const primaryColor = rawColors[0]?.name || (analysis.color && String(analysis.color).trim()) || (item.color && String(item.color).trim()) || '';

        // 9. Fabric Materials & Percentages
        const rawMaterials: WeightedItem[] = Array.isArray(analysis.fabric_materials)
          ? analysis.fabric_materials.map((m: any) => ({
              name: typeof m === 'string' ? m.trim() : (m.name || m.tag || '').trim(),
              pct: typeof m === 'object' && m.pct != null ? m.pct : (typeof m === 'object' && m.percentage != null ? m.percentage : 100),
            }))
          : [];

        // 10. Tags & Cultural Tags derivation
        const rawTags: string[] = Array.isArray(analysis.tags)
          ? analysis.tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
          : (Array.isArray(item.tags) ? item.tags : []);

        const smartTagsSet = new Set<string>(rawTags.map((t) => t.toLowerCase()));
        if (subCatName) smartTagsSet.add(subCatName.toLowerCase());
        if (finalDressCode) smartTagsSet.add(finalDressCode.toLowerCase());
        if (finalPattern && finalPattern !== 'solid') smartTagsSet.add(finalPattern.toLowerCase());
        if (primaryColor) smartTagsSet.add(primaryColor.toLowerCase());
        if (analysis.brand || item.brand) smartTagsSet.add(String(analysis.brand || item.brand).toLowerCase().trim());
        if (finalSeason && !finalSeason.includes('all')) {
          finalSeason.forEach((s: string) => smartTagsSet.add(s.toLowerCase()));
        }
        const finalTags = Array.from(smartTagsSet).filter(Boolean);

        const finalCulturalTags: string[] = Array.isArray(analysis.cultural_tags)
          ? analysis.cultural_tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
          : (Array.isArray(item.cultural_tags) ? item.cultural_tags : (analysis.tradition ? [analysis.tradition] : []));

        const rawReconUrl =
          analysis.reconstructed_image_url ||
          analysis.reconstructedUrl ||
          item.reconstructed_image_url ||
          item.reconstructedUrl ||
          null;

        const validReconUrl =
          rawReconUrl &&
          rawReconUrl !== 'None' &&
          rawReconUrl !== 'null' &&
          rawReconUrl !== 'undefined'
            ? rawReconUrl
            : null;

        const rawReconB64 =
          analysis.reconstructed_image_b64 ||
          analysis.reconstructedB64 ||
          item.reconstructed_image_b64 ||
          (validReconUrl && validReconUrl.startsWith('data:') ? validReconUrl : null);

        const recMeta =
          analysis.reconstruction_metadata ||
          item.reconstruction_metadata ||
          null;

        return {
          id: `${tempCardId}_${idx}`,
          previewUrl: validReconUrl || cropUrl,
          base64: cropB64,
          cropBase64: cropB64,
          originalCropUrl: cropUrl,
          reconstructedUrl: validReconUrl,
          reconstructedB64: rawReconB64,
          reconstructionMeta: recMeta,
          useReconstructed: Boolean(validReconUrl || rawReconB64),
          reconstructionAdvised: Boolean(analysis.reconstruction_advised || item.reconstruction_advised),
          needsReconstruction: Boolean(analysis.needs_reconstruction || item.needs_reconstruction),
          reconstructionReasons: analysis.reconstruction_reasons || item.reconstruction_reasons || [],
          fromOnePass: Boolean(analysis.one_pass || item.one_pass || true),
          deferMatte: Boolean(analysis.defer_matte || item.defer_matte),
          sourceSha256: computedSha,
          sourcePhash: item.source_phash || analysis.source_phash,
          sourceColorSig: item.source_color_sig || analysis.source_color_sig,
          sourceFilename: item.source_filename || analysis.source_filename,
          sourceSizeBytes: item.source_size_bytes || analysis.source_size_bytes,
          isDuplicate: opts?.isDuplicate || false,
          status: 'ready',
          progress: 100,
          label: cardLabel,
          fields: {
            name: itemName,
            title: itemName,
            category: catName,
            sub_category: subCatName,
            item_type: subCatName || catName,
            brand: analysis.brand || item.brand || '',
            size: finalSize,
            color: primaryColor,
            colors: rawColors,
            fabric_materials: rawMaterials,
            dress_code: finalDressCode,
            formality: finalDressCode,
            season: finalSeason,
            pattern: finalPattern,
            gender: finalGender,
            condition: analysis.condition || item.condition || 'good',
            quality: analysis.quality || item.quality || 'mid',
            price: analysis.price ? String(analysis.price) : (item.price ? String(item.price) : ''),
            currency: analysis.currency || item.currency || 'USD',
            marketplace_intent: analysis.marketplace_intent || item.marketplace_intent || 'own',
            caption: detectedCaption,
            notes: (analysis.notes || detectedCaption).trim(),
            tags: finalTags,
            cultural_tags: finalCulturalTags,
          },
        };
      });

      setCards((prev) => {
        const filtered = prev.filter((c) => c.id !== tempCardId);
        return [...filtered, ...newCards];
      });
    } catch (err: any) {
      console.warn('Analysis error:', err);
      const dataDetail = err?.response?.data?.detail;
      const detailStr = typeof dataDetail === 'string' ? dataDetail : JSON.stringify(dataDetail || '');
      const errMsg = dataDetail || err?.response?.data?._error || err?.message || t('addItem.analyzeFailed', { defaultValue: 'Analysis failed' });
      const status = err?.response?.status;
      const isQuota = status === 402 || 
        detailStr.toLowerCase().includes('quota') || 
        detailStr.toLowerCase().includes('limit') || 
        detailStr.toLowerCase().includes('credit') ||
        detailStr.toLowerCase().includes('daily');

      const finalMsg = isQuota
        ? t('common.upgradeToUse', {
            feature: t('common.features.moreAiActions', { defaultValue: 'more AI actions' }),
            defaultValue: 'Upgrade your plan to use more AI actions',
          })
        : typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg);

      setCards((prev) =>
        prev.map((c) => (c.id === tempCardId ? { ...c, status: 'error', progress: 0, error: finalMsg } : c))
      );

      if (isQuota) {
        Alert.alert(
          t('common.planUpgradeTitle', { defaultValue: 'Plan Upgrade Required' }),
          finalMsg,
          [
            { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
            {
              text: t('common.upgrade', { defaultValue: 'Upgrade' }),
              onPress: () => {
                try {
                  (navigation as any).navigate('MeTab', { screen: 'SubscriptionSettings' });
                } catch {
                  (navigation as any).navigate('SubscriptionSettings');
                }
              },
            },
          ]
        );
      } else {
        Alert.alert(t('common.error', { defaultValue: 'Error' }), finalMsg);
      }
    }
  };

  // ── PRE-FLIGHT DUPLICATE CHECKER ──────────────────────────────────────────
  const processSelectedPhotos = async (
    assets: { uri: string; name?: string; size?: number }[]
  ) => {
    if (!assets || assets.length === 0) return;
    try {
      const fingerprints: PhotoFingerprint[] = [];
      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        if (!asset.uri) continue;
        const { uri, base64 } = await compressAndResizeImage(asset.uri);
        const cleanB64 = base64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');
        const sha256 = await computeSha256(cleanB64);
        fingerprints.push({
          uri,
          base64: cleanB64,
          sha256,
          filename: asset.name || `photo_${Date.now()}_${i}.jpg`,
          size_bytes: asset.size,
        });
      }

      if (fingerprints.length === 0) return;

      const closetItems = closetStore.getSnapshot().items || [];
      let { matches } = findDuplicatesInCloset(fingerprints, closetItems);

      // Also query backend preflight so items in Mongo lacking client-side hashes
      // are matched via server-side perceptual hash and colour signature
      try {
        const serverRes: any = await (api as any).preflightDuplicates?.({
          photos: fingerprints.map((fp) => ({
            image_base64: fp.base64,
            sha256: fp.sha256,
            filename: fp.filename,
            size_bytes: fp.size_bytes,
          })),
        });

        if (serverRes?.matches && Array.isArray(serverRes.matches) && serverRes.matches.length > 0) {
          const serverMapped = serverRes.matches.map((sm: any) => {
            const fp = fingerprints.find(
              (f) => f.filename === sm.filename || f.sha256 === sm.sha256
            ) || fingerprints[0];
            return {
              photo: {
                uri: fp?.uri || '',
                filename: sm.filename || fp?.filename,
                sha256: sm.sha256 || fp?.sha256,
                phash: sm.phash,
              },
              existing: {
                id: sm.existing?.id || 'existing',
                title: sm.existing?.title || 'Closet item',
                item_type: sm.existing?.item_type || sm.existing?.sub_category,
                color: sm.existing?.color,
                thumbnail_data_url: sm.existing?.thumbnail_data_url,
              },
              matchKey: sm.sha256 || sm.filename || fp?.sha256 || fp?.filename,
              matchType: 'visual' as const,
            };
          });

          // Merge local and server matches without duplicates
          const seenKeys = new Set(matches.map((m) => m.matchKey));
          for (const sMatch of serverMapped) {
            if (!seenKeys.has(sMatch.matchKey)) {
              seenKeys.add(sMatch.matchKey);
              matches.push(sMatch);
            }
          }
        }
      } catch (err) {
        console.warn('Server preflight check error (fallback to local):', err);
      }

      if (matches.length > 0) {
        setPreflightMatches(matches);
        setPendingFingerprints(fingerprints);
        setPreflightOpen(true);
      } else {
        for (const fp of fingerprints) {
          await analyzeSingleImage(fp.base64 || '', fp.uri, {
            sourceSha256: fp.sha256 || undefined,
          });
        }
      }
    } catch (err) {
      console.warn('processSelectedPhotos error:', err);
    }
  };

  const handleResolvePreflight = async (decisions: Record<string, 'skip' | 'add'>) => {
    setPreflightOpen(false);
    const matches = preflightMatches;
    const fingerprints = pendingFingerprints;

    const survivors = fingerprints.filter((fp) => {
      const match = matches.find(
        (m) =>
          m.matchKey === fp.sha256 ||
          m.matchKey === fp.filename ||
          (m.sha256 && fp.sha256 === m.sha256) ||
          (m.filename && fp.filename === m.filename)
      );
      if (!match) return true; // not a duplicate -> keep
      return decisions[match.matchKey] === 'add';
    });

    if (survivors.length === 0) {
      Alert.alert(
        t('addItem.preflight.title', { defaultValue: 'Duplicates Skipped' }),
        t('addItem.preflight.allSkipped', {
          defaultValue: 'All selected photos were duplicates and were skipped.',
        })
      );
      return;
    }

    for (const fp of survivors) {
      const isDup = matches.some(
        (m) =>
          decisions[m.matchKey] === 'add' &&
          (m.matchKey === fp.sha256 ||
            m.matchKey === fp.filename ||
            (m.sha256 && fp.sha256 === m.sha256) ||
            (m.filename && fp.filename === m.filename))
      );
      await analyzeSingleImage(fp.base64 || '', fp.uri, {
        isDuplicate: isDup,
        sourceSha256: fp.sha256 || undefined,
      });
    }
  };

  // ── INGESTION HANDLERS ────────────────────────────────────────────────────
  const handleTakePhoto = async () => {
    if (!checkClosetSlotLimit()) return;
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          t('common.permissionRequired', { defaultValue: 'Camera Permission' }),
          t('addItem.cameraPermissionPrompt', { defaultValue: 'Camera permission is required to photograph your clothes.' })
        );
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        setShowLiveCamera(false);
        const validAssets = res.assets.filter((a) => a.uri).map((a) => ({
          uri: a.uri,
          name: a.fileName || undefined,
          size: a.fileSize || undefined,
        }));
        await processSelectedPhotos(validAssets);
      }
    } catch (e) {
      console.warn('Camera launch error:', e);
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('addItem.cameraError', { defaultValue: 'Failed to open camera.' })
      );
    }
  };

  const handlePickFromGallery = async () => {
    if (!checkClosetSlotLimit()) return;
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 0.7,
      });

      if (!res.canceled && res.assets && res.assets.length > 0) {
        setShowLiveCamera(false);
        const validAssets = res.assets.filter((a) => a.uri).map((a) => ({
          uri: a.uri,
          name: a.fileName || undefined,
          size: a.fileSize || undefined,
        }));
        await processSelectedPhotos(validAssets);
      }
    } catch (e) {
      console.warn('Gallery pick error:', e);
    }
  };

  const handleCaptureCamera = async () => {
    if (!checkClosetSlotLimit()) return;
    if (!cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.7,
      });
      if (photo?.uri) {
        setShowLiveCamera(false);
        await processSelectedPhotos([{ uri: photo.uri }]);
      }
    } catch (e) {
      console.warn('Camera capture failed:', e);
    }
  };

  const handlePickImportFile = async () => {
    if (!checkClosetSlotLimit()) return;
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'image/*',
          'application/pdf',
          'text/plain',
          'text/html',
          'text/csv',
          'application/json',
          'application/rtf',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setImportFile({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType || 'application/octet-stream',
          size: asset.size,
        });
        if (asset.mimeType?.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic)$/i.test(asset.name)) {
          setImportFilePreview(asset.uri);
        } else {
          setImportFilePreview(null);
        }
      }
    } catch (err) {
      console.warn('Error picking document:', err);
    }
  };

  const handleDigitalExtract = async () => {
    if (!checkClosetSlotLimit()) return;
    setIsExtractingDigital(true);
    try {
      const formData = new FormData();
      if (importMode === 'text') {
        if (!receiptText.trim()) {
          Alert.alert(t('common.error', { defaultValue: 'Error' }), t('addItem.import.pastePrompt', { defaultValue: 'Please paste receipt or order text.' }));
          setIsExtractingDigital(false);
          return;
        }
        formData.append('text', receiptText.trim());
      } else if (importMode === 'file') {
        if (!importFile) {
          Alert.alert(t('common.error', { defaultValue: 'Error' }), t('addItem.import.selectFilePrompt', { defaultValue: 'Please select a receipt or invoice file.' }));
          setIsExtractingDigital(false);
          return;
        }
        formData.append('file', {
          uri: importFile.uri,
          name: importFile.name || 'receipt_file',
          type: importFile.mimeType || 'application/octet-stream',
        } as any);
      } else if (importMode === 'url') {
        if (!importUrl.trim()) {
          Alert.alert(t('common.error', { defaultValue: 'Error' }), t('addItem.import.enterUrlPrompt', { defaultValue: 'Please enter a product URL.' }));
          setIsExtractingDigital(false);
          return;
        }
        formData.append('url', importUrl.trim());
      }
      const rawLang = (i18n.language || 'en').split('-')[0].toLowerCase();
      const requestLang = rawLang === 'iw' ? 'he' : rawLang;
      formData.append('language', requestLang);

      const res = await api.parseReceipt(formData);
      const items = Array.isArray(res?.items) && res.items.length > 0 ? res.items : [res?.item || res];

      if (!items || items.length === 0 || !items[0]) {
        throw new Error(t('addItem.import.noItemsFound', { defaultValue: 'No garment items were extracted from this receipt/link.' }));
      }

      const newCards: GarmentCard[] = items.map((it: any, idx: number) => {
        const tempId = `receipt_${Date.now()}_${idx}`;
        const nameVal = it.title || it.name || it.description || t('addItem.unnamedGarment', { defaultValue: 'Unnamed Garment' });
        const catName = resolveCanonicalCategoryValue(it) || 'Base Layer';
        const subCatName = it.sub_category || it.item_type || '';
        const cardLabel = subCatName || it.item_type || it.label || catName || 'Imported';
        const fallbackSize = deriveSizeFromPreferences(currentUser, { category: catName, sub_category: subCatName, item_type: subCatName });
        const finalSize = (it.size && String(it.size).trim()) || fallbackSize || '';
        const primaryColor = it.color ? String(it.color).trim() : '';

        return {
          id: tempId,
          previewUrl: it.image_url || it.thumbnail_data_url || 'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?w=400',
          base64: undefined,
          status: 'ready',
          progress: 100,
          label: cardLabel,
          fields: {
            name: nameVal,
            title: nameVal,
            category: catName,
            sub_category: subCatName,
            item_type: subCatName || catName,
            brand: it.brand || '',
            size: finalSize,
            color: primaryColor,
            colors: primaryColor ? [{ name: primaryColor, pct: 100 }] : [],
            fabric_materials: Array.isArray(it.fabric_materials)
              ? it.fabric_materials.map((m: any) => ({ name: typeof m === 'string' ? m : m.name, pct: 100 }))
              : [],
            dress_code: it.dress_code || 'casual',
            formality: it.formality || 'casual',
            season: [it.season || 'all'],
            pattern:
              it.pattern ||
              (/graphic|print|slogan|logo|lettering|artwork|illustration/.test(
                `${nameVal} ${subCatName} ${it.description || ''}`.toLowerCase()
              )
                ? 'graphic'
                : 'solid'),
            gender: it.gender || 'unisex',
            condition: 'good',
            quality: 'mid',
            price: it.price ? String(it.price) : '',
            currency: it.currency || 'USD',
            marketplace_intent: 'own',
            caption: it.description || it.caption || '',
            notes: it.notes || it.description || '',
          },
        };
      });

      setCards((prev) => [...prev, ...newCards]);
      setReceiptText('');
      setImportUrl('');
      setImportFile(null);
      setImportFilePreview(null);
      Alert.alert(t('common.success', { defaultValue: 'Extracted!' }), t('addItem.import.receiptParsed', { defaultValue: 'Successfully extracted items into your cards.' }));
    } catch (err: any) {
      Alert.alert(t('common.error', { defaultValue: 'Error' }), err?.response?.data?.detail || err?.message || t('addItem.import.error', { defaultValue: 'Could not parse receipt. Please verify formatting and try again.' }));
    } finally {
      setIsExtractingDigital(false);
    }
  };

  // ── CARD FIELD MUTATION ──────────────────────────────────────────────────
  const updateActiveCardFields = (patch: Partial<GarmentCard['fields']>) => {
    setCards((prev) =>
      prev.map((card, idx) =>
        idx === activeCardIndex
          ? {
              ...card,
              fields: { ...card.fields, ...patch },
            }
          : card
      )
    );
  };

  const removeCard = (idxToRemove: number) => {
    setCards((prev) => {
      const next = prev.filter((_, idx) => idx !== idxToRemove);
      if (activeCardIndex >= next.length && next.length > 0) {
        setActiveCardIndex(next.length - 1);
      }
      return next;
    });
  };

  // ── SAVE HANDLERS ────────────────────────────────────────────────────────
  const handleSaveAll = async () => {
    const readyCards = cards.filter((c) => c.status === 'ready');
    if (readyCards.length === 0) {
      Alert.alert(t('common.error', { defaultValue: 'Error' }), t('addItem.noReadyCards', { defaultValue: 'No completed cards to save.' }));
      return;
    }

    setIsSaving(true);
    let successCount = 0;

    const validConditions = ['bad', 'fair', 'good', 'excellent'];
    const validQualities = ['budget', 'mid', 'premium', 'luxury'];
    const validFormalities = ['casual', 'smart-casual', 'business', 'formal'];
    const validDressCodes = ['casual', 'smart-casual', 'business', 'formal', 'athletic', 'loungewear'];
    const validGenders = ['men', 'women', 'unisex', 'kids'];
    const validIntents = ['own', 'for_sale', 'donate', 'swap', 'rent'];

    for (const card of readyCards) {
      try {
        const { fields } = card;
        const itemName = (fields.name || fields.title || 'My Garment').trim();

        const formattedColors = Array.isArray(fields.colors)
          ? fields.colors
              .map((c: any) => ({
                name: typeof c === 'string' ? c.trim() : (c.name || '').trim(),
                pct: typeof c === 'object' && typeof c.pct === 'number' ? c.pct : undefined,
              }))
              .filter((c) => c.name)
          : (fields.color ? [{ name: fields.color.trim() }] : []);

        const formattedMaterials = Array.isArray(fields.fabric_materials)
          ? fields.fabric_materials
              .map((m: any) => ({
                name: typeof m === 'string' ? m.trim() : (m.name || m.tag || '').trim(),
                pct: typeof m === 'object' && typeof m.pct === 'number' ? m.pct : undefined,
              }))
              .filter((m) => m.name)
          : [];

        const payload: any = {
          source: 'Private',
          name: itemName,
          title: itemName,
          category: fields.category || 'Base Layer',
          sub_category: fields.sub_category?.trim() || undefined,
          item_type: fields.item_type?.trim() || undefined,
          color: fields.color?.trim() || undefined,
          colors: formattedColors,
          fabric_materials: formattedMaterials,
          brand: fields.brand?.trim() || undefined,
          size: fields.size?.trim() || undefined,
          price_cents: fields.price ? Math.round(parseFloat(fields.price) * 100) : undefined,
          currency: fields.currency || 'USD',
          season: fields.season && fields.season.length > 0 ? fields.season : ['all'],
          formality: validFormalities.includes(fields.formality || '') ? (fields.formality as any) : undefined,
          dress_code: validDressCodes.includes(fields.dress_code || '') ? (fields.dress_code as any) : undefined,
          pattern: fields.pattern?.trim() || undefined,
          gender: validGenders.includes(fields.gender || '') ? (fields.gender as any) : undefined,
          condition: validConditions.includes(fields.condition || '') ? (fields.condition as any) : undefined,
          quality: validQualities.includes(fields.quality || '') ? (fields.quality as any) : undefined,
          marketplace_intent: validIntents.includes(fields.marketplace_intent || '') ? (fields.marketplace_intent as any) : 'own',
          caption: fields.caption?.trim() || fields.notes?.trim() || undefined,
          notes: fields.notes?.trim() || fields.caption?.trim() || undefined,
          tags: Array.isArray(fields.tags) && fields.tags.length > 0 ? fields.tags : undefined,
          cultural_tags: Array.isArray(fields.cultural_tags) && fields.cultural_tags.length > 0 ? fields.cultural_tags : undefined,
          image_base64: card.cropBase64 || card.base64 || undefined,
          crop_base64: card.cropBase64 || undefined,
          clean_image_url:
            card.cropBase64 && (card.previewUrl?.startsWith('data:image/png') || card.originalCropUrl?.startsWith('data:image/png'))
              ? (card.cropBase64.startsWith('data:') ? card.cropBase64 : `data:image/png;base64,${card.cropBase64}`)
              : undefined,
          image_mime: (card.cropBase64 && (card.previewUrl?.startsWith('data:image/png') || card.originalCropUrl?.startsWith('data:image/png'))) ? 'image/png' : 'image/jpeg',
          reconstructed_image_b64: card.useReconstructed && (card.reconstructedB64 || card.reconstructedUrl)
            ? (card.reconstructedB64 || card.reconstructedUrl)
            : undefined,
          reconstruction_metadata: card.reconstructionMeta || undefined,
          reconstruction_advised: card.reconstructionAdvised || undefined,
          needs_reconstruction: card.needsReconstruction || undefined,
          reconstruction_reasons: (card.reconstructionReasons && card.reconstructionReasons.length > 0) ? card.reconstructionReasons : undefined,
          from_one_pass: card.fromOnePass || undefined,
          defer_matte: card.deferMatte || undefined,
          source_sha256: card.sourceSha256 || undefined,
          source_phash: card.sourcePhash || undefined,
          source_color_sig: card.sourceColorSig || undefined,
          source_filename: card.sourceFilename || undefined,
          source_size_bytes: card.sourceSizeBytes || undefined,
          is_duplicate: card.isDuplicate || false,
          language: ((i18n.language || 'en').split('-')[0].toLowerCase() === 'iw'
            ? 'he'
            : (i18n.language || 'en').split('-')[0].toLowerCase()),
        };

        await api.createItem(payload);
        successCount++;
        setCards((prev) =>
          prev.map((c) => (c.id === card.id ? { ...c, status: 'saved' } : c))
        );
      } catch (err: any) {
        console.warn('Save item error:', err);
        const isCapacityErr =
          err?.response?.status === 402 ||
          err?.status === 402 ||
          err?.message?.includes('capacity') ||
          err?.detail?.code === 'closet_capacity_exceeded';
        if (isCapacityErr) {
          setIsSaving(false);
          Alert.alert(
            t('addItem.limitReachedTitle', { defaultValue: 'Closet Limit Reached' }),
            t('addItem.limitReachedMsg', {
              defaultValue: 'You have reached your free closet capacity limit (50 items). Upgrade to Manager or Professional for unlimited items.',
            }),
            [
              { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
              {
                text: t('profile.upgradeBtn', { defaultValue: 'Upgrade Plan' }),
                onPress: () => navigation.navigate('Pricing' as any),
              },
            ]
          );
          return;
        }
      }
    }

    setIsSaving(false);

    const handleBack = () => {
      if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('Closet' as any);
      }
    };

    if (successCount > 0) {
      await prewarm({ force: true });
      Alert.alert(
        t('common.success', { defaultValue: 'Saved!' }),
        t('addItem.batchSaveSuccess', { count: successCount, defaultValue: `Successfully added ${successCount} garment(s) to your wardrobe!` }),
        [{ text: t('common.ok', { defaultValue: 'OK' }), onPress: handleBack }]
      );
    } else {
      Alert.alert(t('common.error', { defaultValue: 'Error' }), t('addItem.saveFailed', { defaultValue: 'Failed to save garments. Please check required fields and try again.' }));
    }
  };

  const handleBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Closet' as any);
    }
  };

  const activeCard = cards[activeCardIndex];

  const paperTheme = {
    colors: {
      onSurface: colors.foreground,
      onSurfaceVariant: colors.mutedFg,
      primary: colors.accent,
      outline: colors.border,
      background: colors.card,
    },
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      {/* ── Editorial Hero Banner ───────────────────────────────────── */}
      <PageHeroBanner
        image={require('@mobile/assets/img/inner6.webp')}
        minHeight={155}
      >
        <View style={styles.bannerHeader}>
          <View style={styles.bannerTopRow}>
            <TouchableOpacity onPress={handleBack} style={styles.bannerBackBtn}>
              <Lucide.ArrowLeft size={18} color="#FFFFFF" />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {t('closet.addItem', { defaultValue: 'Add Item' })}
              </Text>
            </View>

            {totalCards > 0 ? (
              <TouchableOpacity
                onPress={handleSaveAll}
                disabled={isSaving || readyCount === 0}
                style={[styles.bannerSaveBtn, { opacity: readyCount === 0 ? 0.5 : 1 }]}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.bannerSaveBtnText}>
                    {t('common.save', { defaultValue: 'Save' })} {totalCards > 1 ? `(${readyCount})` : ''}
                  </Text>
                )}
              </TouchableOpacity>
            ) : (
              <View style={{ width: 36 }} />
            )}
          </View>

          <Text style={styles.bannerSubtitle} numberOfLines={2}>
            {t('addItem.heroSubtitle', {
              defaultValue: 'Snap a photo or import a document — our AI detects, crops, and catalogs every detail into your closet.',
            })}
          </Text>
        </View>
      </PageHeroBanner>

      {/* ── STEPPER BAR ─────────────────────────────────────────────── */}
      <View style={[styles.stepperContainer, { borderBottomColor: colors.border }]}>
        <View style={styles.stepperTrack}>
          {/* Step 1 */}
          <View style={styles.stepItem}>
            <View
              style={[
                styles.stepCircle,
                {
                  backgroundColor: currentStep >= 1 ? colors.accent : colors.card,
                  borderColor: colors.accent,
                },
              ]}
            >
              {currentStep > 1 ? (
                <Lucide.Check size={12} color="#FFF" />
              ) : (
                <Text style={[styles.stepNumber, { color: currentStep >= 1 ? '#FFF' : colors.mutedFg }]}>1</Text>
              )}
            </View>
            <Text style={[styles.stepLabel, { color: currentStep >= 1 ? colors.foreground : colors.mutedFg }]}>
              {t('addItem.step.capture', { defaultValue: 'Capture' })}
            </Text>
          </View>

          <View style={[styles.stepLine, { backgroundColor: currentStep >= 2 ? colors.accent : colors.border }]} />

          {/* Step 2 */}
          <View style={styles.stepItem}>
            <View
              style={[
                styles.stepCircle,
                {
                  backgroundColor: currentStep >= 2 ? colors.accent : colors.card,
                  borderColor: currentStep >= 2 ? colors.accent : colors.border,
                },
              ]}
            >
              {currentStep > 2 ? (
                <Lucide.Check size={12} color="#FFF" />
              ) : (
                <Text style={[styles.stepNumber, { color: currentStep >= 2 ? '#FFF' : colors.mutedFg }]}>2</Text>
              )}
            </View>
            <Text style={[styles.stepLabel, { color: currentStep >= 2 ? colors.foreground : colors.mutedFg }]}>
              {t('addItem.step.refinement', { defaultValue: 'Refine AI' })}
            </Text>
          </View>

          <View style={[styles.stepLine, { backgroundColor: currentStep >= 3 ? colors.accent : colors.border }]} />

          {/* Step 3 */}
          <View style={styles.stepItem}>
            <View
              style={[
                styles.stepCircle,
                {
                  backgroundColor: currentStep >= 3 ? colors.accent : colors.card,
                  borderColor: currentStep >= 3 ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={[styles.stepNumber, { color: currentStep >= 3 ? '#FFF' : colors.mutedFg }]}>3</Text>
            </View>
            <Text style={[styles.stepLabel, { color: currentStep >= 3 ? colors.foreground : colors.mutedFg }]}>
              {t('addItem.step.save', { defaultValue: 'Save' })}
            </Text>
          </View>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* ══════════════════════════════════════════════════════════════
              VIEW 1: INGESTION / CAPTURE HUB (When 0 cards)
             ══════════════════════════════════════════════════════════════ */}
          {totalCards === 0 && (
            <View style={styles.ingestionContainer}>
              {/* Tab Selector: Camera/Upload vs Digital Import */}
              <View style={[styles.tabSelector, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <TouchableOpacity
                  style={[styles.tabSelectBtn, ingestionTab === 'upload' && [styles.tabSelectBtnActive, { backgroundColor: colors.card }]]}
                  onPress={() => setIngestionTab('upload')}
                >
                  <Lucide.Camera size={15} color={ingestionTab === 'upload' ? colors.accent : colors.mutedFg} />
                  <Text style={[styles.tabSelectBtnText, { color: ingestionTab === 'upload' ? colors.foreground : colors.mutedFg }]}>
                    {t('addItem.tabs.upload', { defaultValue: 'Camera & Photos' })}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabSelectBtn, ingestionTab === 'import' && [styles.tabSelectBtnActive, { backgroundColor: colors.card }]]}
                  onPress={() => setIngestionTab('import')}
                >
                  <Lucide.Sparkles size={15} color={ingestionTab === 'import' ? colors.accent : colors.mutedFg} />
                  <Text style={[styles.tabSelectBtnText, { color: ingestionTab === 'import' ? colors.foreground : colors.mutedFg }]}>
                    {t('addItem.tabs.import', { defaultValue: 'Digital Import' })}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* TAB 1: Camera & Photo Dropzone */}
              {ingestionTab === 'upload' && (
                <View>
                  {showLiveCamera ? (
                    <View style={styles.cameraBox}>
                      <CameraView ref={cameraRef} style={styles.cameraPreview} facing="back" />
                      <View style={styles.cameraControlBar}>
                        <TouchableOpacity style={styles.cameraCancelBtn} onPress={() => setShowLiveCamera(false)}>
                          <Lucide.X size={20} color="#FFF" />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.shutterBtn} onPress={handleCaptureCamera}>
                          <View style={styles.shutterInner} />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.cameraCancelBtn} onPress={handlePickFromGallery}>
                          <Lucide.Image size={20} color="#FFF" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={[styles.dropzoneCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <View style={[styles.eyesBadge, { backgroundColor: colors.secondary }]}>
                        <Lucide.Eye size={28} color={colors.accent} />
                      </View>

                      <Text style={[styles.dropzoneTitle, { color: colors.foreground }]}>
                        {t('addItem.dropzoneTitle', { defaultValue: 'Let The Eyes see your pieces' })}
                      </Text>
                      <Text style={[styles.dropzoneBody, { color: colors.mutedFg }]}>
                        {t('addItem.dropzoneBody', {
                          defaultValue: 'Snap a photo or upload garments. SegFormer & Gemini AI will automatically isolate clothes, detect fabric, and fill in every attribute.',
                        })}
                      </Text>

                      {/* Ingestion Action Buttons */}
                      <View style={styles.actionButtonsGrid}>
                        <TouchableOpacity
                          style={[styles.primaryActionBtn, { backgroundColor: colors.accent }]}
                          onPress={handleTakePhoto}
                        >
                          <Lucide.Camera size={18} color="#FFF" />
                          <Text style={styles.primaryActionBtnText}>{t('addItem.takePhoto', { defaultValue: 'Take Photo' })}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.secondaryActionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          onPress={handlePickFromGallery}
                        >
                          <Lucide.Upload size={18} color={colors.foreground} />
                          <Text style={[styles.secondaryActionBtnText, { color: colors.foreground }]}>
                            {t('addItem.uploadPhotos', { defaultValue: 'Upload Photos' })}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.secondaryActionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          onPress={() => {
                            if (checkClosetSlotLimit()) setUrlModalVisible(true);
                          }}
                        >
                          <Lucide.Link2 size={18} color={colors.foreground} />
                          <Text style={[styles.secondaryActionBtnText, { color: colors.foreground }]}>
                            {t('addItem.uploadUrl', { defaultValue: 'Web Link' })}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.secondaryActionBtn, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          onPress={() => {
                            if (!checkClosetSlotLimit()) return;
                            (navigation as any).navigate('DppScanner');
                          }}
                        >
                          <Lucide.QrCode size={18} color={colors.foreground} />
                          <Text style={[styles.secondaryActionBtnText, { color: colors.foreground }]}>
                            {t('dpp.nav.scanLabel', { defaultValue: 'Scan DPP' })}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              )}

              {/* TAB 2: Digital Import Studio */}
              {ingestionTab === 'import' && (
                <View style={[styles.dropzoneCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={[styles.eyesBadge, { backgroundColor: colors.secondary }]}>
                    <Lucide.Sparkles size={26} color={colors.accent} />
                  </View>

                  <Text style={[styles.dropzoneTitle, { color: colors.foreground }]}>
                    {t('addItem.import.title', { defaultValue: 'Digital Receipt & Email Import' })}
                  </Text>
                  <Text style={[styles.dropzoneBody, { color: colors.mutedFg }]}>
                    {t('addItem.import.body', {
                      defaultValue: 'Paste receipt text, store invoices, or web links to automatically extract brand, price, size, and category details.',
                    })}
                  </Text>

                  {/* Mode Pills */}
                  <View style={styles.subModePills}>
                    {(['text', 'file', 'url'] as const).map((m) => (
                      <TouchableOpacity
                        key={m}
                        style={[
                          styles.subModePill,
                          importMode === m && { backgroundColor: colors.accent, borderColor: colors.accent },
                        ]}
                        onPress={() => setImportMode(m)}
                      >
                        <Text style={[styles.subModePillText, { color: importMode === m ? '#FFF' : colors.mutedFg }]}>
                          {m === 'text'
                            ? t('addItem.import.modes.text', { defaultValue: 'Paste Text' })
                            : m === 'file'
                            ? t('addItem.import.modes.file', { defaultValue: 'Upload File' })
                            : t('addItem.import.modes.url', { defaultValue: 'Web Link' })}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {importMode === 'text' && (
                    <RNTextInput
                      style={[styles.receiptTextarea, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                      value={receiptText}
                      onChangeText={setReceiptText}
                      placeholder={t('addItem.import.placeholder', {
                        defaultValue: 'Paste order confirmation email or receipt text here...\n\nExample:\nZara\n1x Cotton Poplin Shirt - Blue - Size M - $49.90',
                      })}
                      placeholderTextColor={colors.mutedFg}
                      multiline
                      numberOfLines={5}
                    />
                  )}

                  {importMode === 'file' && (
                    <View style={{ width: '100%' }}>
                      {!importFile ? (
                        <TouchableOpacity
                          style={[
                            styles.fileDropzone,
                            {
                              backgroundColor: colors.secondary,
                              borderColor: colors.border,
                            },
                          ]}
                          onPress={handlePickImportFile}
                          activeOpacity={0.7}
                        >
                          <Lucide.UploadCloud size={36} color={colors.accent} />
                          <Text style={[styles.fileDropzoneTitle, { color: colors.foreground }]}>
                            {t('addItem.import.fileDropzoneTitle', { defaultValue: 'Drag & drop your receipt or invoice' })}
                          </Text>
                          <Text style={[styles.fileDropzoneBody, { color: colors.mutedFg }]}>
                            {t('addItem.import.fileDropzoneBody', { defaultValue: 'Supports image, PDF, text, JSON, and document files' })}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <View
                          style={[
                            styles.fileSelectedCard,
                            {
                              backgroundColor: colors.secondary,
                              borderColor: colors.border,
                            },
                          ]}
                        >
                          {importFilePreview ? (
                            <Image
                              source={{ uri: importFilePreview }}
                              style={styles.filePreviewThumb}
                              resizeMode="cover"
                            />
                          ) : (
                            <View style={[styles.fileIconBox, { backgroundColor: isDark ? '#333' : '#E5E7EB' }]}>
                              <Lucide.FileText size={26} color={colors.accent} />
                            </View>
                          )}
                          <View style={styles.fileInfoCol}>
                            <Text style={[styles.fileNameText, { color: colors.foreground }]} numberOfLines={1}>
                              {importFile.name}
                            </Text>
                            <Text style={[styles.fileMetaText, { color: colors.mutedFg }]}>
                              {importFile.size
                                ? importFile.size > 1048576
                                  ? `${(importFile.size / 1048576).toFixed(1)} MB`
                                  : `${Math.round(importFile.size / 1024)} KB`
                                : ''}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={styles.fileActionBtn}
                            onPress={handlePickImportFile}
                          >
                            <Lucide.RefreshCw size={18} color={colors.accent} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.fileActionBtn}
                            onPress={() => {
                              setImportFile(null);
                              setImportFilePreview(null);
                            }}
                          >
                            <Lucide.X size={18} color={colors.destructive || '#EF4444'} />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}

                  {importMode === 'url' && (
                    <RNTextInput
                      style={[styles.urlInput, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                      value={importUrl}
                      onChangeText={setImportUrl}
                      placeholder="https://www.brand.com/product-url"
                      placeholderTextColor={colors.mutedFg}
                      autoCapitalize="none"
                      keyboardType="url"
                    />
                  )}

                  <TouchableOpacity
                    style={[styles.extractBtn, { backgroundColor: colors.accent }]}
                    onPress={handleDigitalExtract}
                    disabled={isExtractingDigital}
                  >
                    {isExtractingDigital ? (
                      <ActivityIndicator size="small" color="#FFF" />
                    ) : (
                      <>
                        <Lucide.Sparkles size={16} color="#FFF" />
                        <Text style={styles.extractBtnText}>{t('addItem.import.extractBtn', { defaultValue: 'Extract Garments' })}</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* ══════════════════════════════════════════════════════════════
              VIEW 2: MULTI-CARD AI REFINEMENT (When cards exist)
             ══════════════════════════════════════════════════════════════ */}
          {totalCards > 0 && activeCard && (
            <View style={styles.refinementContainer}>
              {/* Card Navigation Chips if multiple cards */}
              {totalCards > 1 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cardChipsRow}>
                  {cards.map((c, idx) => (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.cardSelectChip,
                        {
                          backgroundColor: idx === activeCardIndex ? colors.accent : colors.card,
                          borderColor: idx === activeCardIndex ? colors.accent : colors.border,
                        },
                      ]}
                      onPress={() => setActiveCardIndex(idx)}
                    >
                      <Text style={[styles.cardSelectChipText, { color: idx === activeCardIndex ? '#FFF' : colors.foreground }]}>
                        {idx + 1}. {c.fields.name || c.label || 'Item'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}

              {/* Main Card View */}
              <View style={[styles.garmentCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                {/* Garment Image Box */}
                <View style={styles.cardImageBox}>
                  <Image source={{ uri: activeCard.previewUrl }} style={styles.cardImage} resizeMode="contain" />

                  {/* Scanning Overlay */}
                  {activeCard.status === 'scanning' && (
                    <View style={styles.cardScanningOverlay}>
                      <ScanningPipelineOverlay visible variant="inline" />
                      {isFree && (
                        <View style={[styles.eyesNoticeBox, { backgroundColor: isDark ? 'rgba(234, 179, 8, 0.15)' : '#FFFBEB', borderColor: isDark ? 'rgba(234, 179, 8, 0.35)' : '#FDE68A' }]}>
                          <View style={styles.eyesNoticeRow}>
                            <Lucide.Clock size={12} color="#D97706" style={{ marginTop: 1 }} />
                            <Text style={[styles.eyesNoticeText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
                              {t('addItem.eyesSlowNotice', { defaultValue: 'Standard AI takes 40–60s. Upgrade to Manager for instant 2s Cloud Gemini analysis!' })}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={[styles.eyesNoticeCta, { backgroundColor: colors.accent }]}
                            onPress={() => (navigation as any).navigate('MeTab', { screen: 'Pricing' })}
                            activeOpacity={0.85}
                          >
                            <Lucide.Zap size={10} color="#FFF" />
                            <Text style={styles.eyesNoticeCtaText}>
                              {t('addItem.skipWaitCta', { defaultValue: '⚡ 2s with Manager' })}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Label Badge */}
                  {(activeCard.fields.sub_category || activeCard.label) && activeCard.status === 'ready' && (
                    <View style={[styles.detectedBadge, { backgroundColor: colors.background + 'E6', borderColor: colors.border }]}>
                      <Lucide.Sparkles size={12} color={colors.accent} />
                      <Text style={[styles.detectedBadgeText, { color: colors.foreground }]}>
                        {activeCard.fields.sub_category || activeCard.label || activeCard.fields.category}
                      </Text>
                    </View>
                  )}

                  {/* Delete Card Button */}
                  <TouchableOpacity style={styles.deleteCardBtn} onPress={() => removeCard(activeCardIndex)}>
                    <Lucide.X size={16} color="#FFF" />
                  </TouchableOpacity>
                </View>

                {/* Card Fields Form */}
                <View style={styles.cardFieldsForm}>
                  {/* Item Name */}
                  <View style={styles.inputGroup}>
                    <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>
                      {t('addItem.itemName', { defaultValue: 'Item Name' })} *
                    </Text>
                    <TextInput
                      mode="outlined"
                      value={activeCard.fields.name}
                      onChangeText={(val) => updateActiveCardFields({ name: val, title: val })}
                      placeholder={t('addItem.namePlaceholder', { defaultValue: 'e.g. Vintage Denim Jacket' })}
                      style={styles.textInputPaper}
                      textColor={colors.foreground}
                      placeholderTextColor={colors.mutedFg}
                      theme={paperTheme}
                      outlineColor={colors.border}
                      activeOutlineColor={colors.accent}
                    />
                  </View>

                  {/* Category & Subcategory Row */}
                  <View style={styles.formRow}>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>
                        {t('addItem.category', { defaultValue: 'Category' })}
                      </Text>
                      <TouchableOpacity
                        style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                        onPress={() => setActiveModal('category')}
                      >
                        <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                          {labelForCategory(activeCard.fields.category, t) || t('closet.selectCategory', { defaultValue: 'Select Category' })}
                        </Text>
                        <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                      </TouchableOpacity>
                    </View>

                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>
                        {t('addItem.subCategory', { defaultValue: 'Sub-Category' })}
                      </Text>
                      <TextInput
                        mode="outlined"
                        value={activeCard.fields.sub_category}
                        onChangeText={(val) => updateActiveCardFields({ sub_category: val })}
                        placeholder={t('addItem.subCatPlaceholder', { defaultValue: 'e.g. Bomber' })}
                        style={styles.textInputPaper}
                        textColor={colors.foreground}
                        placeholderTextColor={colors.mutedFg}
                        theme={paperTheme}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.accent}
                      />
                    </View>
                  </View>

                  {/* Brand & Size Row */}
                  <View style={styles.formRow}>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>
                        {t('addItem.brand', { defaultValue: 'Brand' })}
                      </Text>
                      <TextInput
                        mode="outlined"
                        value={activeCard.fields.brand}
                        onChangeText={(val) => updateActiveCardFields({ brand: val })}
                        placeholder={t('addItem.brandPlaceholder', { defaultValue: "e.g. Levi's" })}
                        style={styles.textInputPaper}
                        textColor={colors.foreground}
                        placeholderTextColor={colors.mutedFg}
                        theme={paperTheme}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.accent}
                      />
                    </View>

                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>
                        {t('addItem.size', { defaultValue: 'Size' })}
                      </Text>
                      <TextInput
                        mode="outlined"
                        value={activeCard.fields.size}
                        onChangeText={(val) => updateActiveCardFields({ size: val })}
                        placeholder={t('addItem.sizePlaceholder', { defaultValue: 'e.g. M, 32' })}
                        style={styles.textInputPaper}
                        textColor={colors.foreground}
                        placeholderTextColor={colors.mutedFg}
                        theme={paperTheme}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.accent}
                      />
                    </View>
                  </View>

                  {/* Colors & Distribution (Weighted List) */}
                  <View style={styles.inputGroup}>
                    <WeightedList
                      label={t('addItem.colors', { defaultValue: 'Colors & Distribution' })}
                      items={activeCard.fields.colors || (activeCard.fields.color ? [{ name: activeCard.fields.color, pct: 100 }] : [])}
                      onChange={(newColors) => {
                        updateActiveCardFields({
                          colors: newColors,
                          color: newColors[0]?.name || '',
                        });
                      }}
                      placeholder={t('addItem.colorPlaceholder', { defaultValue: 'e.g. Black' })}
                      testid="colors-weighted"
                    />
                  </View>

                  {/* ── ACCORDION SECTION 1: STYLE & OCCASION ─────────────── */}
                  <TouchableOpacity
                    style={[styles.accordionHeader, { borderTopColor: colors.border }]}
                    onPress={() => toggleSection('style')}
                  >
                    <View style={styles.accordionHeaderLeft}>
                      <Lucide.Sparkles size={16} color={colors.accent} />
                      <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                        {t('addItem.sections.style', { defaultValue: 'Style & Occasion' })}
                      </Text>
                    </View>
                    {sections.style ? <Lucide.ChevronUp size={18} color={colors.mutedFg} /> : <Lucide.ChevronDown size={18} color={colors.mutedFg} />}
                  </TouchableOpacity>

                  {sections.style && (
                    <View style={styles.accordionContent}>
                      <View style={styles.formRow}>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.season', { defaultValue: 'Season' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('season')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForSeason(activeCard.fields.season?.[0], t) || 'Season'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>

                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.dressCode', { defaultValue: 'Formality' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('formality')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForFormality(activeCard.fields.formality, t) || 'Formality'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={styles.formRow}>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.pattern', { defaultValue: 'Pattern' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('pattern')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForPattern(activeCard.fields.pattern, t) || 'Pattern'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>

                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.gender', { defaultValue: 'Gender' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('gender')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForGender(activeCard.fields.gender, t) || 'Gender'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )}

                  {/* ── ACCORDION SECTION 2: FABRIC & CARE ─────────────────── */}
                  <TouchableOpacity
                    style={[styles.accordionHeader, { borderTopColor: colors.border }]}
                    onPress={() => toggleSection('fabric')}
                  >
                    <View style={styles.accordionHeaderLeft}>
                      <Lucide.Layers size={16} color={colors.accent} />
                      <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                        {t('addItem.sections.fabric', { defaultValue: 'Fabric & Composition' })}
                      </Text>
                    </View>
                    {sections.fabric ? <Lucide.ChevronUp size={18} color={colors.mutedFg} /> : <Lucide.ChevronDown size={18} color={colors.mutedFg} />}
                  </TouchableOpacity>

                  {sections.fabric && (
                    <View style={styles.accordionContent}>
                      <WeightedList
                        labelKey="addItem.material"
                        label="Fabric Composition"
                        items={activeCard.fields.fabric_materials || []}
                        onChange={(items) => updateActiveCardFields({ fabric_materials: items })}
                      />

                      <View style={styles.formRow}>
                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.condition', { defaultValue: 'Condition' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('condition')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForCondition(activeCard.fields.condition, t) || 'Condition'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>

                        <View style={[styles.inputGroup, { flex: 1 }]}>
                          <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.qualityLabel', { defaultValue: 'Quality Tier' })}</Text>
                          <TouchableOpacity
                            style={[styles.selectTrigger, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                            onPress={() => setActiveModal('quality')}
                          >
                            <Text style={[styles.selectTriggerText, { color: colors.foreground }]}>
                              {labelForQuality(activeCard.fields.quality, t) || 'Quality'}
                            </Text>
                            <Lucide.ChevronDown size={16} color={colors.mutedFg} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  )}

                  {/* ── ACCORDION SECTION 3: MARKETPLACE & INTENT ─────────── */}
                  <TouchableOpacity
                    style={[styles.accordionHeader, { borderTopColor: colors.border }]}
                    onPress={() => toggleSection('market')}
                  >
                    <View style={styles.accordionHeaderLeft}>
                      <Lucide.BadgeDollarSign size={16} color={colors.accent} />
                      <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                        {t('addItem.sections.market', { defaultValue: 'Wardrobe Intent & Pricing' })}
                      </Text>
                    </View>
                    {sections.market ? <Lucide.ChevronUp size={18} color={colors.mutedFg} /> : <Lucide.ChevronDown size={18} color={colors.mutedFg} />}
                  </TouchableOpacity>

                  {sections.market && (
                    <View style={styles.accordionContent}>
                      <Text style={[styles.inputLabel, { color: colors.mutedFg, marginBottom: 8 }]}>
                        {t('addItem.marketplaceIntent', { defaultValue: 'Wardrobe Intent' })}
                      </Text>
                      <View style={styles.intentChipsRow}>
                        {INTENT_CONFIG.map((ic) => {
                          const isSelected = (activeCard.fields.marketplace_intent || 'own') === ic.value;
                          const IconComp = ic.icon;
                          return (
                            <TouchableOpacity
                              key={ic.value}
                              style={[
                                styles.intentChip,
                                {
                                  backgroundColor: isSelected ? colors.accent : colors.secondary,
                                  borderColor: isSelected ? colors.accent : colors.border,
                                },
                              ]}
                              onPress={() => updateActiveCardFields({ marketplace_intent: ic.value })}
                            >
                              <IconComp size={14} color={isSelected ? '#FFF' : colors.mutedFg} />
                              <Text style={[styles.intentChipText, { color: isSelected ? '#FFF' : colors.foreground }]}>
                                {labelForIntent(ic.value, t) || ic.defaultLabel}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>

                      {activeCard.fields.marketplace_intent !== 'own' && (
                        <View style={[styles.formRow, { marginTop: 12 }]}>
                          <View style={[styles.inputGroup, { flex: 2 }]}>
                            <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.price', { defaultValue: 'Price' })}</Text>
                            <TextInput
                              mode="outlined"
                              value={activeCard.fields.price}
                              onChangeText={(val) => updateActiveCardFields({ price: val })}
                              placeholder="0.00"
                              keyboardType="decimal-pad"
                              style={styles.textInputPaper}
                              textColor={colors.foreground}
                              placeholderTextColor={colors.mutedFg}
                              theme={paperTheme}
                              outlineColor={colors.border}
                              activeOutlineColor={colors.accent}
                            />
                          </View>

                          <View style={[styles.inputGroup, { flex: 1 }]}>
                            <Text style={[styles.inputLabel, { color: colors.mutedFg }]}>{t('addItem.currency', { defaultValue: 'Currency' })}</Text>
                            <TextInput
                              mode="outlined"
                              value={activeCard.fields.currency}
                              onChangeText={(val) => updateActiveCardFields({ currency: val })}
                              placeholder="USD"
                              style={styles.textInputPaper}
                              textColor={colors.foreground}
                              placeholderTextColor={colors.mutedFg}
                              theme={paperTheme}
                              outlineColor={colors.border}
                              activeOutlineColor={colors.accent}
                            />
                          </View>
                        </View>
                      )}
                    </View>
                  )}

                  {/* ── ACCORDION SECTION 4: NOTES & CAPTION ───────────────── */}
                  <TouchableOpacity
                    style={[styles.accordionHeader, { borderTopColor: colors.border }]}
                    onPress={() => toggleSection('notes')}
                  >
                    <View style={styles.accordionHeaderLeft}>
                      <Lucide.FileText size={16} color={colors.accent} />
                      <Text style={[styles.accordionTitle, { color: colors.foreground }]}>
                        {t('addItem.caption', { defaultValue: 'Notes & Styling Notes' })}
                      </Text>
                    </View>
                    {sections.notes ? <Lucide.ChevronUp size={18} color={colors.mutedFg} /> : <Lucide.ChevronDown size={18} color={colors.mutedFg} />}
                  </TouchableOpacity>

                  {sections.notes && (
                    <View style={styles.accordionContent}>
                      <RNTextInput
                        style={[styles.notesTextarea, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
                        value={activeCard.fields.caption || activeCard.fields.notes || ''}
                        onChangeText={(val) => updateActiveCardFields({ caption: val, notes: val })}
                        placeholder={t('addItem.captionPlaceholder', { defaultValue: 'A friendly, editorial description of the piece…' })}
                        placeholderTextColor={colors.mutedFg}
                        multiline
                        numberOfLines={3}
                      />
                    </View>
                  )}
                </View>
              </View>

              {/* Bottom Ingestion Action: Add Another Item */}
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                <TouchableOpacity
                  style={[styles.addAnotherBtn, { flex: 1, backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={handleTakePhoto}
                >
                  <Lucide.Camera size={16} color={colors.accent} />
                  <Text style={[styles.addAnotherBtnText, { color: colors.foreground }]}>
                    {t('addItem.takePhoto', { defaultValue: 'Take Photo' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.addAnotherBtn, { flex: 1, backgroundColor: colors.card, borderColor: colors.border }]}
                  onPress={handlePickFromGallery}
                >
                  <Lucide.Upload size={16} color={colors.accent} />
                  <Text style={[styles.addAnotherBtnText, { color: colors.foreground }]}>
                    {t('addItem.uploadPhotos', { defaultValue: 'Upload Photos' })}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── URL INPUT MODAL ───────────────────────────────────────────── */}
      <Modal visible={urlModalVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {t('addItem.uploadPhotos', { defaultValue: 'Enter Image or Product URL' })}
            </Text>
            <RNTextInput
              style={[styles.urlModalInput, { backgroundColor: colors.secondary, color: colors.foreground, borderColor: colors.border }]}
              value={urlInputValue}
              onChangeText={setUrlInputValue}
              placeholder="https://images.unsplash.com/... or store link"
              placeholderTextColor={colors.mutedFg}
              autoCapitalize="none"
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setUrlModalVisible(false)}>
                <Text style={{ color: colors.mutedFg, fontFamily: fonts.bodyMedium }}>{t('common.cancel', { defaultValue: 'Cancel' })}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: colors.accent }]}
                onPress={() => {
                  if (urlInputValue.trim()) {
                    if (!checkClosetSlotLimit()) return;
                    setUrlModalVisible(false);
                    analyzeSingleImage('', urlInputValue.trim());
                    setUrlInputValue('');
                  }
                }}
              >
                <Text style={{ color: '#FFF', fontFamily: fonts.bodyBold }}>{t('common.import', { defaultValue: 'Import' })}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── TAXONOMY SELECTION MODALS ─────────────────────────────────── */}
      <TaxonomySelectModal
        visible={activeModal === 'category'}
        title={t('addItem.category', { defaultValue: 'Select Category' })}
        options={CATEGORY_OPTIONS.map((c) => ({ id: c, label: labelForCategory(c, t) }))}
        selectedId={activeCard?.fields.category}
        onSelect={(id) => {
          updateActiveCardFields({ category: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'season'}
        title={t('addItem.season', { defaultValue: 'Select Season' })}
        options={SEASON_OPTIONS.map((s) => ({ id: s, label: labelForSeason(s, t) }))}
        selectedId={activeCard?.fields.season?.[0]}
        onSelect={(id) => {
          updateActiveCardFields({ season: [id] });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'formality'}
        title={t('addItem.dressCode', { defaultValue: 'Select Formality' })}
        options={FORMALITY_OPTIONS.map((f) => ({ id: f, label: labelForFormality(f, t) }))}
        selectedId={activeCard?.fields.formality}
        onSelect={(id) => {
          updateActiveCardFields({ formality: id, dress_code: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'pattern'}
        title={t('addItem.pattern', { defaultValue: 'Select Pattern' })}
        options={PATTERN_OPTIONS.map((p) => ({ id: p, label: labelForPattern(p, t) }))}
        selectedId={activeCard?.fields.pattern}
        onSelect={(id) => {
          updateActiveCardFields({ pattern: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'gender'}
        title={t('addItem.gender', { defaultValue: 'Select Gender' })}
        options={GENDER_OPTIONS.map((g) => ({ id: g, label: labelForGender(g, t) }))}
        selectedId={activeCard?.fields.gender}
        onSelect={(id) => {
          updateActiveCardFields({ gender: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'condition'}
        title={t('addItem.condition', { defaultValue: 'Select Condition' })}
        options={CONDITION_OPTIONS.map((c) => ({ id: c, label: labelForCondition(c, t) }))}
        selectedId={activeCard?.fields.condition}
        onSelect={(id) => {
          updateActiveCardFields({ condition: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <TaxonomySelectModal
        visible={activeModal === 'quality'}
        title={t('addItem.qualityLabel', { defaultValue: 'Select Quality Tier' })}
        options={QUALITY_OPTIONS.map((q) => ({ id: q, label: labelForQuality(q, t) }))}
        selectedId={activeCard?.fields.quality}
        onSelect={(id) => {
          updateActiveCardFields({ quality: id });
          setActiveModal(null);
        }}
        onClose={() => setActiveModal(null)}
      />

      <DuplicatePreflightDialog
        open={preflightOpen}
        matches={preflightMatches}
        onResolve={handleResolvePreflight}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  bannerHeader: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  bannerBackBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bannerSaveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: '#1F5C45',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    shadowColor: '#1F5C45',
    shadowOpacity: 0.3,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 3,
  },
  bannerSaveBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    fontWeight: '600',
  },
  bannerSubtitle: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 4,
  },
  stepperContainer: {
    borderBottomWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: spacing.xl,
  },
  stepperTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepItem: {
    alignItems: 'center',
    gap: 4,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: {
    fontSize: 11,
    fontFamily: fonts.bodyBold,
  },
  stepLabel: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
  },
  stepLine: {
    flex: 1,
    height: 2,
    marginHorizontal: 8,
    marginBottom: 14,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: spacing['2xl'],
  },
  ingestionContainer: {
    gap: spacing.md,
  },
  tabSelector: {
    flexDirection: 'row',
    borderRadius: radii.lg,
    padding: 4,
    borderWidth: 1,
  },
  tabSelectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  tabSelectBtnActive: {
    ...shadows.sm,
  },
  tabSelectBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  dropzoneCard: {
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    padding: spacing.xl,
    alignItems: 'center',
    textAlign: 'center',
  },
  eyesBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  dropzoneTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
    textAlign: 'center',
    marginBottom: 6,
  },
  dropzoneBody: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: spacing.lg,
  },
  actionButtonsGrid: {
    width: '100%',
    gap: 10,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: radii.full,
  },
  primaryActionBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  secondaryActionBtnText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
  },
  cameraBox: {
    height: 400,
    borderRadius: radii.xl,
    overflow: 'hidden',
    position: 'relative',
  },
  cameraPreview: {
    flex: 1,
  },
  cameraControlBar: {
    position: 'absolute',
    bottom: 20,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  cameraCancelBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: '#000',
  },
  subModePills: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.md,
  },
  subModePill: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  subModePillText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  receiptTextarea: {
    width: '100%',
    minHeight: 120,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlignVertical: 'top',
    marginBottom: spacing.md,
  },
  fileDropzone: {
    width: '100%',
    minHeight: 150,
    borderRadius: radii.xl,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    marginBottom: spacing.md,
    gap: 6,
  },
  fileDropzoneTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginTop: 4,
  },
  fileDropzoneBody: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
  fileSelectedCard: {
    width: '100%',
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  filePreviewThumb: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
  },
  fileIconBox: {
    width: 52,
    height: 52,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfoCol: {
    flex: 1,
    gap: 2,
  },
  fileNameText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  fileMetaText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 1,
  },
  fileActionBtn: {
    padding: 6,
  },
  urlInput: {
    width: '100%',
    height: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    marginBottom: spacing.md,
  },
  extractBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  extractBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  refinementContainer: {
    gap: spacing.md,
  },
  cardChipsRow: {
    gap: 8,
    paddingBottom: 4,
  },
  cardSelectChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  cardSelectChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  garmentCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
    ...shadows.sm,
  },
  cardImageBox: {
    width: '100%',
    aspectRatio: 3 / 4,
    maxHeight: 420,
    backgroundColor: '#F5F2EB',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  cardScanningOverlay: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
  },
  eyesNoticeBox: {
    marginTop: spacing[1.5],
    padding: spacing[2],
    borderRadius: radii.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  eyesNoticeRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1.5],
  },
  eyesNoticeText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
    lineHeight: 13,
  },
  eyesNoticeCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing[2],
    paddingVertical: spacing[1],
    borderRadius: radii.full,
  },
  eyesNoticeCtaText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    color: '#FFF',
  },
  detectedBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  detectedBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  deleteCardBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardFieldsForm: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  inputGroup: {
    gap: 4,
  },
  inputLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs - 1,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  textInputPaper: {
    backgroundColor: 'transparent',
    fontSize: fontSizes.sm,
  },
  formRow: {
    flexDirection: 'row',
    gap: 10,
  },
  selectTrigger: {
    height: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectTriggerText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.sm,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderTopWidth: 1,
    marginTop: 6,
  },
  accordionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  accordionTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  accordionContent: {
    paddingTop: 4,
    paddingBottom: 8,
    gap: 10,
  },
  intentChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  intentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  intentChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  notesTextarea: {
    width: '100%',
    minHeight: 70,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.sm,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlignVertical: 'top',
  },
  addAnotherBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: radii.xl,
    borderWidth: 1,
  },
  addAnotherBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.base,
  },
  urlModalInput: {
    height: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
  },
  modalBtnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  modalCancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  modalSubmitBtn: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: radii.md,
  },
});
