/**
 * apps/mobile/src/components/HelpMenu.tsx
 *
 * Full two-layer Help Menu modal with 13-language i18next localization.
 * Parity with apps/web/src/components/HelpMenu.jsx:
 *   - Layer 1: Friendly, step-by-step summary guides with maximum 6 steps and structured cards.
 *   - Layer 2: Detailed "Learn More" guide integration via helpStore.
 *   - Supports all 21 topics: Overview, Best Practices, Q&A & FAQ, Prerequisites,
 *     Adding Clothes, Your Closet, AI Stylist, Daily Suggestions, Your Profile,
 *     Wardrobe Insights, Outfit Planner, 3D Try-On Dressing Room, Travel Packing,
 *     Marketplace, Shopping Assistant, Import Wardrobe, Trend Scout,
 *     Stylists & Experts, Local Campaigns, Subscription Plans, Troubleshooting.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  I18nManager,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { helpStore } from '@mobile/lib/stores/helpStore';

interface FeatureCardItem {
  titleKey: string;
  fallbackTitle: string;
  descKey: string;
  fallbackDesc: string;
  prefixWhy?: boolean;
  variant?: 'default' | 'accent' | 'warning';
}

interface QaCardItem {
  qKey: string;
  fallbackQ: string;
  whyKey: string;
  fallbackWhy: string;
  fixKey: string;
  fallbackFix: string;
  variant?: 'default' | 'warning';
}

interface TextItem {
  key: string;
  fallback: string;
}

interface HelpSection {
  id: string;
  titleKey: string;
  fallbackTitle: string;
  icon: any;
  p1Key?: string;
  fallbackP1?: string;
  p2Key?: string;
  fallbackP2?: string;
  p3Key?: string;
  fallbackP3?: string;
  callout?: {
    titleKey: string;
    fallbackTitle: string;
    bodyKey: string;
    fallbackBody: string;
  };
  stepsCount?: number;
  stepPrefix?: string;
  colonSteps?: TextItem[];
  colonBullets?: TextItem[];
  featureCards?: FeatureCardItem[];
  subSteps?: {
    titleKey: string;
    fallbackTitle: string;
    items: TextItem[];
  };
  qaCards?: QaCardItem[];
  tipsBox?: {
    titleKey: string;
    fallbackTitle: string;
    items: TextItem[];
  };
}

const PROFILE_FEATURE_CARDS: FeatureCardItem[] = [
  {
    titleKey: 'help.profile_item1_title',
    fallbackTitle: '1. Photos & 3D Personal Avatar',
    descKey: 'help.profile_item1_desc',
    fallbackDesc: 'Customize your realistic 3D Dynamic Avatar or upload a full-body photo for personal try-ons.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item2_title',
    fallbackTitle: '2. Style Preferences',
    descKey: 'help.profile_item2_desc',
    fallbackDesc: 'Tell the Stylist your favorite styles, preferred colors, items to avoid, and modesty preference.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item3_title',
    fallbackTitle: '3. Personal & Contact Details',
    descKey: 'help.profile_item3_desc',
    fallbackDesc: 'Add your name, phone number for notifications, and home address.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item4_title',
    fallbackTitle: '4. Body Measurements & Sizes',
    descKey: 'help.profile_item4_desc',
    fallbackDesc: 'Enter four basic measurements and DressApp estimates the rest of your body measurements for fit.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item5_title',
    fallbackTitle: '5. Lifestyle & Occupation',
    descKey: 'help.profile_item5_desc',
    fallbackDesc: 'Share your daily routine and occupation so outfit suggestions match your everyday life.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item6_title',
    fallbackTitle: '6. Measurement Units',
    descKey: 'help.profile_item6_desc',
    fallbackDesc: 'Switch anytime between metric (cm / kg) and imperial (in / lb) units.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item7_title',
    fallbackTitle: '7. Professional Stylist Directory',
    descKey: 'help.profile_item7_desc',
    fallbackDesc: 'Register your business profile to appear in the Stylist Directory and launch local promotions.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item8_title',
    fallbackTitle: '8. Payout Settings',
    descKey: 'help.profile_item8_desc',
    fallbackDesc: 'Add your PayPal email to receive earnings when you sell items in the Marketplace.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item9_title',
    fallbackTitle: '9. Plan & Credits',
    descKey: 'help.profile_item9_desc',
    fallbackDesc: 'Check your current plan, daily credits, and photo credits in your Profile.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item10_title',
    fallbackTitle: '10. Subscription & Closet Space',
    descKey: 'help.profile_item10_desc',
    fallbackDesc: 'Check your available closet space or share your referral link to earn +10 free item slots per friend (up to 150 items on Free).',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item11_title',
    fallbackTitle: '11. Morning Outfit Alerts & Calendar',
    descKey: 'help.profile_item11_desc',
    fallbackDesc: 'Schedule daily morning outfit notifications and connect your calendar for event-aware looks.',
    prefixWhy: true,
  },
  {
    titleKey: 'help.profile_item12_title',
    fallbackTitle: '12. Language, Voice & Location',
    descKey: 'help.profile_item12_desc',
    fallbackDesc: 'Choose from 13 supported languages, pick your Stylist voice, and enable local weather.',
    prefixWhy: true,
  },
];

const SECTIONS: HelpSection[] = [
  {
    id: 'overview',
    titleKey: 'help.overview_title',
    fallbackTitle: 'What is DressApp?',
    icon: Lucide.BookOpen,
    p1Key: 'help.overview_p1',
    fallbackP1: 'Welcome to DressApp! DressApp is your smart digital wardrobe and personal style assistant.',
    p2Key: 'help.overview_p2',
    fallbackP2: 'Take or upload pictures of your clothes to organize your closet in seconds. Your Stylist checks your wardrobe and local weather to help you pick what to wear.',
    p3Key: 'help.overview_p3',
    fallbackP3: "You can also try on outfits on your personal avatar, pack for trips, track your wardrobe's value, and buy, sell, or swap clothes with the community.",
    callout: {
      titleKey: 'help.launchGrandTourTitle',
      fallbackTitle: 'Interactive Getting Started Grand Tour',
      bodyKey: 'help.overview_onboarding',
      fallbackBody: 'Setup takes under a minute: choose your style preferences, set your avatar measurements, and pick 4+ starter pieces to see your first outfit.',
    },
  },
  {
    id: 'prerequisites',
    titleKey: 'help.prereq_title',
    fallbackTitle: 'What You Need',
    icon: Lucide.ClipboardList,
    p1Key: 'help.prereq_p1',
    fallbackP1: 'To get started with DressApp, all you need is:',
    stepsCount: 4,
    stepPrefix: 'help.prereq_item',
  },
  {
    id: 'profile-matters',
    titleKey: 'help.profile_title',
    fallbackTitle: 'Managing Your Profile',
    icon: Lucide.User,
    p1Key: 'help.profile_p1',
    fallbackP1: 'Your Profile lets you personalize how DressApp fits, styles, and speaks to you:',
    featureCards: PROFILE_FEATURE_CARDS,
  },
  {
    id: 'adding-clothes',
    titleKey: 'help.add_clothes_title',
    fallbackTitle: 'Adding Clothes to Your Closet',
    icon: Lucide.Camera,
    p1Key: 'help.add_clothes_p1',
    fallbackP1: 'Add clothes to DressApp in a few taps, whether you photograph one item, a full outfit you are wearing, or a shelf or pile in your closet.',
    stepsCount: 6,
    stepPrefix: 'help.add_clothes_step',
  },
  {
    id: 'import-wardrobe',
    titleKey: 'help.import_wardrobe_title',
    fallbackTitle: 'Importing Your Existing Wardrobe',
    icon: Lucide.Search,
    p1Key: 'help.import_wardrobe_p1',
    fallbackP1: 'Already use another digital closet app or have online shopping receipts? On **Manager** and **Professional** plans, you can bring your existing wardrobe into DressApp in minutes:',
    stepsCount: 6,
    stepPrefix: 'help.import_wardrobe_step',
  },
  {
    id: 'closet-page',
    titleKey: 'help.closet_page_title',
    fallbackTitle: 'Your Closet',
    icon: Lucide.Grid,
    p1Key: 'help.closet_page_p1',
    fallbackP1: 'Browse, organize, and manage all your clothes in one clean view:',
    featureCards: [
      {
        titleKey: 'help.closet_view_title',
        fallbackTitle: 'Browse & Filter',
        descKey: 'help.closet_view_desc',
        fallbackDesc: 'View all your base layers, mid layers, outer layers / shells, bottoms, dresses, and shoes in a visual grid. Filter by layer, color, season, or search.',
      },
      {
        titleKey: 'help.closet_select_title',
        fallbackTitle: 'Select Multiple Items',
        descKey: 'help.closet_select_desc',
        fallbackDesc: 'Turn on selection mode to pick several items at once for group tagging or deleting clothes you no longer own.',
      },
      {
        titleKey: 'help.closet_group_title',
        fallbackTitle: 'Matched Sets & Similar Items',
        descKey: 'help.closet_group_desc',
        fallbackDesc: 'Link pieces that belong together (like a suit or workout set) so they are styled together, or stack similar items to keep your closet tidy.',
      },
      {
        titleKey: 'help.closet_edit_title',
        fallbackTitle: 'Edit Item Details',
        descKey: 'help.closet_edit_desc',
        fallbackDesc: 'Tap any item to update its category, colors, fabric, season, brand, size, or price, or touch up the photo.',
      },
    ],
  },
  {
    id: 'wardrobe-stats',
    titleKey: 'help.stats_title',
    fallbackTitle: 'Checking Your Wardrobe Stats',
    icon: Lucide.BarChart4,
    p1Key: 'help.stats_p1',
    fallbackP1: 'Understand the value of your closet, see what you wear most, and shop smarter:',
    colonBullets: [
      {
        key: 'help.stats_worth',
        fallback: 'Closet Value: The total value of all the clothes in your wardrobe.',
      },
      {
        key: 'help.stats_util',
        fallback: 'Wardrobe Use: The percentage of your clothes that you have worn at least once.',
      },
      {
        key: 'help.stats_cpw',
        fallback: 'Cost per Wear: How much value you get from each item based on its price and how often you wear it.',
      },
      {
        key: 'help.stats_palette',
        fallback: 'Colors & Categories: Visual charts showing your most common colors, fabrics, and clothing types.',
      },
    ],
  },
  {
    id: 'ai-stylist',
    titleKey: 'help.stylist_title',
    fallbackTitle: 'Talking to Your Stylist',
    icon: Lucide.Sparkles,
    p1Key: 'help.stylist_p1',
    fallbackP1: 'Your Stylist helps you decide what to wear for any occasion. You can type or talk to it like a friend.',
    stepsCount: 6,
    stepPrefix: 'help.stylist_step',
  },
  {
    id: 'dress-up',
    titleKey: 'help.planner_title',
    fallbackTitle: 'Outfit Planner',
    icon: Lucide.Layers,
    p1Key: 'help.planner_p1',
    fallbackP1: 'Mix, match, layer, and preview complete outfits tailored to your schedule, weather, and personal style:',
    stepsCount: 6,
    stepPrefix: 'help.planner_step',
  },
  {
    id: '3d-dressing-room',
    titleKey: 'help.dressing3d_title',
    fallbackTitle: '3D Try-On Dressing Room',
    icon: Lucide.Shirt,
    p1Key: 'help.dressing3d_p1',
    fallbackP1: 'Inspect single garments up close in 3D or try on complete layered outfits on your personal 3D avatar from every angle:',
    stepsCount: 6,
    stepPrefix: 'help.dressing3d_step',
  },
  {
    id: 'scheduler-push',
    titleKey: 'help.scheduler_push_title',
    fallbackTitle: 'Morning Outfit Alerts',
    icon: Lucide.Bell,
    p1Key: 'help.scheduler_push_p1',
    fallbackP1: 'Wake up to an outfit suggestion matched to your weather and schedule:',
    stepsCount: 6,
    stepPrefix: 'help.scheduler_push_step',
  },
  {
    id: 'suitcase',
    titleKey: 'help.suitcase_title',
    fallbackTitle: 'Travel Suitcase Assistant',
    icon: Lucide.MapPin,
    stepsCount: 5,
    stepPrefix: 'help.suitcase_step',
  },
  {
    id: 'trend-scout',
    titleKey: 'help.trend_scout_title',
    fallbackTitle: 'Trend Scout',
    icon: Lucide.TrendingUp,
    p1Key: 'help.trend_scout_p1',
    fallbackP1: 'Stay inspired with a daily fashion feed matched to your style:',
    featureCards: [
      {
        titleKey: 'help.trend_feed_title',
        fallbackTitle: 'Personalized Daily Feed',
        descKey: 'help.trend_feed_desc',
        fallbackDesc: 'Browse daily outfit ideas, seasonal trends, and style articles matched to your profile preferences.',
      },
      {
        titleKey: 'help.trend_buckets_title',
        fallbackTitle: 'Fashion Categories',
        descKey: 'help.trend_buckets_desc',
        fallbackDesc: 'Browse Runway Highlights, Style News, Sustainable Fashion, and Creator Inspiration, and tap "Style with My Closet" to recreate any look with your own clothes.',
      },
      {
        titleKey: 'help.trend_closet_title',
        fallbackTitle: '1-Tap "Style with My Closet"',
        descKey: 'help.trend_closet_desc',
        fallbackDesc: 'Tap the button on any trend card to match its colors and silhouette to clothes already in your closet.',
      },
      {
        titleKey: 'help.trend_personalization_title',
        fallbackTitle: 'Personalization & Social Feeds',
        descKey: 'help.trend_personalization_desc',
        fallbackDesc: 'Customize style aesthetics, connect social accounts, and view your automated closet profile.',
      },
      {
        titleKey: 'help.trend_gender_title',
        fallbackTitle: 'Gender Targeting & Live Refresh',
        descKey: 'help.trend_gender_desc',
        fallbackDesc: "Switch between Women's and Men's fashion, read original articles on Vogue or GQ, and tap Refresh for the latest stories.",
      },
    ],
  },
  {
    id: 'shopping-assistant',
    titleKey: 'help.shopping_assistant_title',
    fallbackTitle: 'Online Shopping Size Assistant',
    icon: Lucide.Globe,
    p1Key: 'help.shopping_assistant_p1',
    fallbackP1: 'Find your best size when shopping online by comparing store size charts with your body measurements:',
    stepsCount: 6,
    stepPrefix: 'help.shopping_assistant_step',
  },
  {
    id: 'marketplace',
    titleKey: 'help.market_title',
    fallbackTitle: 'Swap & Sell Marketplace',
    icon: Lucide.ShoppingBag,
    p1Key: 'help.market_p1',
    fallbackP1: 'Buy, sell, rent, swap, or donate pre-loved clothes within the DressApp community:',
    colonSteps: [
      {
        key: 'help.market_step1',
        fallback: 'List an Item: Open any item in your closet, tap Edit Listing, and choose For Sale, Rent, Swap, or Donate.',
      },
      {
        key: 'help.market_step2',
        fallback: 'Style with my Wardrobe (Free): Open any listing and mix and match it with your closet items in the 2D Outfit Canvas preview (uses 0 AI credits).',
      },
      {
        key: 'help.market_step3',
        fallback: 'Complete The Look (AI): Generate 3 rule-checked outfit ideas from your closet around the listing (uses 3 AI credits on Free — 1 per suggestion, never photo credits; unlimited on Manager & Professional).',
      },
    ],
  },
  {
    id: 'experts',
    titleKey: 'help.experts_title',
    fallbackTitle: 'Ask a Professional Stylist',
    icon: Lucide.UserRound,
    p1Key: 'help.experts_p1',
    fallbackP1: 'Connect with certified fashion stylists and wardrobe consultants directly inside DressApp:',
    featureCards: [
      {
        titleKey: 'help.experts_dir_title',
        fallbackTitle: 'Verified Stylist Directory',
        descKey: 'help.experts_dir_desc',
        fallbackDesc: 'Browse profiles of professional stylists, personal shoppers, and image consultants.',
      },
      {
        titleKey: 'help.experts_search_title',
        fallbackTitle: 'Find Your Match',
        descKey: 'help.experts_search_desc',
        fallbackDesc: 'Filter experts by location, language, or specialty to find the right advisor for your occasion.',
      },
      {
        titleKey: 'help.experts_contact_title',
        fallbackTitle: 'Direct Booking & Contact',
        descKey: 'help.experts_contact_desc',
        fallbackDesc: 'View portfolios and reach out directly by phone, email, or booking link for a personal consultation.',
      },
    ],
  },
  {
    id: 'campaigns',
    titleKey: 'help.campaigns_help_title',
    fallbackTitle: 'Local Fashion Campaigns',
    icon: Lucide.Megaphone,
    p1Key: 'help.campaigns_help_p1',
    fallbackP1: 'Find exclusive sales, stylist events, and local fashion offers in your area:',
    featureCards: [
      {
        titleKey: 'help.campaigns_feed_help_title',
        fallbackTitle: 'Local Offers Feed',
        descKey: 'help.campaigns_feed_help_desc',
        fallbackDesc: 'Browse promotional campaigns published by verified fashion experts near your city or region.',
      },
      {
        titleKey: 'help.campaigns_maps_help_title',
        fallbackTitle: 'Map & Store Location',
        descKey: 'help.campaigns_maps_help_desc',
        fallbackDesc: 'Click any offer to view its details, copy discount codes, and locate the boutique or stylist on the map.',
      },
      {
        titleKey: 'help.campaigns_save_help_title',
        fallbackTitle: 'Save & Share Offers',
        descKey: 'help.campaigns_save_help_desc',
        fallbackDesc: 'Bookmark your favorite local deals to view later, or share them with friends.',
      },
    ],
  },
  {
    id: 'tiers',
    titleKey: 'help.tiers_title',
    fallbackTitle: 'Subscription Plans',
    icon: Lucide.Wallet,
    p1Key: 'help.tiers_p1',
    fallbackP1: 'DressApp offers plans for every closet size and styling routine:',
    featureCards: [
      {
        titleKey: 'help.tiers_free_title',
        fallbackTitle: 'Free Plan',
        descKey: 'help.tiers_free_desc',
        fallbackDesc: 'Up to 100 items (150 with friend invites), 10 daily credits (up to 300 over 30 days), and 5 bonus photo credits. Buy credit packs (15+ credits) for multi-item closet photos.',
      },
      {
        titleKey: 'help.tiers_manager_title',
        fallbackTitle: 'Manager Plan',
        descKey: 'help.tiers_manager_desc',
        fallbackDesc: 'Costs $10/month (or $100/year). Gives you unlimited closet space, multi-item closet photos, 100 monthly photo credits, morning outfit alerts, calendar sync, marketplace selling, and full Trend Scout access.',
      },
      {
        titleKey: 'help.tiers_pro_title',
        fallbackTitle: 'Professional Plan',
        descKey: 'help.tiers_pro_desc',
        fallbackDesc: 'Costs $15/month (or $150/year). Built for stylists and creators. Includes everything in Manager plus listing in the Stylist Directory, ad campaigns, priority support, and 100 monthly photo credits.',
        variant: 'accent',
      },
      {
        titleKey: 'help.tiers_demotion_title',
        fallbackTitle: 'Demotion Warning & 100-Item Retention',
        descKey: 'help.tiers_demotion_desc',
        fallbackDesc: 'Manager and Professional users who demote to the Free plan lose their extra closet slots, leaving only the last 100 added items in their closet.',
        variant: 'warning',
      },
    ],
    subSteps: {
      titleKey: 'help.tiers_how_to_upgrade_title',
      fallbackTitle: 'How to upgrade:',
      items: [
        { key: 'help.tiers_step1', fallback: 'Open your Profile settings page.' },
        { key: 'help.tiers_step2', fallback: 'Scroll to the Subscription & Closet Limits section.' },
        { key: 'help.tiers_step3', fallback: 'Click the Upgrade or Pricing link.' },
        { key: 'help.tiers_step4', fallback: 'Choose your preferred plan and complete checkout securely.' },
      ],
    },
  },
  {
    id: 'best-practice',
    titleKey: 'help.best_practice_title',
    fallbackTitle: 'Best Practices',
    icon: Lucide.CheckCircle2,
    p1Key: 'help.best_practice_p1',
    fallbackP1: 'Follow these habits to keep your closet accurate, make the most of your credits, and get daily outfit ideas.',
    stepsCount: 6,
    stepPrefix: 'help.best_practice_step',
  },
  {
    id: 'qa',
    titleKey: 'help.qa_title',
    fallbackTitle: 'Q&A & FAQ',
    icon: Lucide.HelpCircle,
    p1Key: 'help.qa_p1',
    fallbackP1: 'Quick answers to the most common questions about getting started, managing your credits, digitizing your wardrobe, and styling outfits.',
    stepsCount: 6,
    stepPrefix: 'help.qa_step',
  },
  {
    id: 'troubleshooting',
    titleKey: 'help.trouble_title',
    fallbackTitle: 'Troubleshooting & Quick Fixes',
    icon: Lucide.AlertTriangle,
    qaCards: [
      {
        qKey: 'help.trouble_full_q',
        fallbackQ: "My closet is full and I can't add more clothes!",
        whyKey: 'help.trouble_full_why',
        fallbackWhy: 'Why it happens: Free accounts start with 100 item slots (and can grow up to 150 slots with friend referrals).',
        fixKey: 'help.trouble_full_fix',
        fallbackFix: 'Easy fix: Share your invite link with friends from your Profile to get +10 free slots per friend, or upgrade to the Manager or Professional plan for unlimited closet space.',
        variant: 'warning',
      },
      {
        qKey: 'help.trouble_cam_q',
        fallbackQ: "My camera or microphone won't turn on!",
        whyKey: 'help.trouble_cam_why',
        fallbackWhy: 'Why it happens: Your web browser needs permission to use your camera or microphone.',
        fixKey: 'help.trouble_cam_fix',
        fallbackFix: 'Easy fix: Allow camera and microphone access in your browser settings, then refresh the page.',
      },
      {
        qKey: 'help.trouble_slow_q',
        fallbackQ: 'Adding several photos at once takes a moment to finish!',
        whyKey: 'help.trouble_slow_why',
        fallbackWhy: 'Why it happens: DressApp cleans up the background and reads the details of every item in your photo.',
        fixKey: 'help.trouble_slow_fix',
        fallbackFix: 'Easy fix: Photos upload and scan in the background, so you can keep browsing while DressApp finishes adding them.',
      },
    ],
    tipsBox: {
      titleKey: 'help.limit_title',
      fallbackTitle: 'Helpful Tips',
      items: [
        { key: 'help.limit_item1', fallback: 'Voice chat works best in modern browsers like Chrome, Safari, or Edge.' },
        { key: 'help.limit_item2', fallback: 'For the cleanest cutouts, take photos in good lighting and avoid overlapping clothes.' },
      ],
    },
  },
];

function renderBoldText(rawStr: string): React.ReactNode {
  const str = String(rawStr ?? '');
  const regex = /(\*\*.*?\*\*|\*[^\s*](?:[^*\n]*?[^\s*])?\*)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(str)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={`t-${keyIdx++}`}>
          {str.slice(lastIndex, match.index)}
        </React.Fragment>,
      );
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <Text key={`b-${keyIdx++}`} style={{ fontFamily: fonts.bodyBold, fontWeight: '700' }}>
          {token.slice(2, -2)}
        </Text>,
      );
    } else {
      parts.push(
        <Text key={`i-${keyIdx++}`} style={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </Text>,
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < str.length) {
    parts.push(
      <React.Fragment key={`e-${keyIdx++}`}>
        {str.slice(lastIndex)}
      </React.Fragment>,
    );
  }

  return parts.length > 0 ? parts : str;
}

function renderColonBoldText(rawStr: string, accentColor: string): React.ReactNode {
  const str = String(rawStr ?? '');
  const asciiIdx = str.indexOf(':');
  const fullIdx = str.indexOf('：');
  const colonIdx = asciiIdx > 0 && (fullIdx < 0 || asciiIdx < fullIdx) ? asciiIdx : fullIdx;
  if (colonIdx <= 0) {
    return renderBoldText(str);
  }
  const label = str.slice(0, colonIdx + 1);
  const rest = str.slice(colonIdx + 1);
  return (
    <>
      <Text style={{ fontFamily: fonts.bodyBold, fontWeight: '700', color: accentColor }}>
        {label}
      </Text>
      {renderBoldText(rest)}
    </>
  );
}

interface HelpMenuProps {
  visible: boolean;
  onClose: () => void;
}

export function HelpMenuModal({ visible, onClose }: HelpMenuProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = I18nManager.isRTL;
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const [selectedSection, setSelectedSection] = useState<HelpSection>(SECTIONS[0]);

  const handleLearnMore = () => {
    onClose();
    helpStore.openHelp(selectedSection.id);
    helpStore.loadGuide(selectedSection.id, i18n.language || 'en');
  };

  const renderNumberedSteps = (items: string[]) => (
    <View style={styles.stepsContainer}>
      <Text style={[styles.stepsTitle, { color: colors.foreground, textAlign }]}>
        {t('help.steps_title', { defaultValue: 'Step-by-Step Instructions' })}
      </Text>
      {items.map((stepText, idx) => (
        <View key={idx} style={[styles.stepRow, { flexDirection: rowDir }]}>
          <View style={[styles.stepBadge, { backgroundColor: colors.accent }]}>
            <Text style={styles.stepBadgeText}>{idx + 1}</Text>
          </View>
          <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
            {renderBoldText(stepText)}
          </Text>
        </View>
      ))}
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.border, flexDirection: rowDir }]}>
          <View style={[styles.headerTitleRow, { flexDirection: rowDir }]}>
            <Lucide.HelpCircle size={22} color={colors.accent} />
            <Text style={[styles.headerTitle, { color: colors.foreground }]}>
              {t('help.title', { defaultValue: 'DressApp: My DressApp Closet Book' })}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.secondary }]}>
            <Lucide.X size={20} color={colors.foreground} />
          </TouchableOpacity>
        </View>

        {/* Section Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillsScroll}
          style={[styles.pillsRow, { borderBottomColor: colors.border }]}
        >
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const isSelected = selectedSection.id === sec.id;
            return (
              <TouchableOpacity
                key={sec.id}
                onPress={() => setSelectedSection(sec)}
                style={[
                  styles.pill,
                  {
                    backgroundColor: isSelected ? colors.primary : colors.card,
                    borderColor: isSelected ? colors.primary : colors.border,
                    flexDirection: rowDir,
                  },
                ]}
              >
                <Icon size={14} color={isSelected ? colors.primaryFg : colors.foreground} />
                <Text
                  style={[
                    styles.pillText,
                    { color: isSelected ? colors.primaryFg : colors.foreground },
                  ]}
                >
                  {t(sec.titleKey, { defaultValue: sec.fallbackTitle })}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Content Body */}
        <ScrollView contentContainerStyle={styles.contentScroll} showsVerticalScrollIndicator={false}>
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.cardHeaderRow, { flexDirection: rowDir }]}>
              {React.createElement(selectedSection.icon, { size: 24, color: colors.accent })}
              <Text style={[styles.cardTitle, { color: colors.foreground, textAlign }]}>
                {t(selectedSection.titleKey, { defaultValue: selectedSection.fallbackTitle })}
              </Text>
            </View>

            {selectedSection.p1Key ? (
              <Text style={[styles.paragraph, { color: colors.mutedFg, textAlign }]}>
                {renderBoldText(t(selectedSection.p1Key, { defaultValue: selectedSection.fallbackP1 }))}
              </Text>
            ) : null}

            {selectedSection.p2Key ? (
              <Text style={[styles.paragraph, { color: colors.mutedFg, marginTop: spacing[2], textAlign }]}>
                {renderBoldText(t(selectedSection.p2Key, { defaultValue: selectedSection.fallbackP2 }))}
              </Text>
            ) : null}

            {selectedSection.p3Key ? (
              <Text style={[styles.paragraph, { color: colors.mutedFg, marginTop: spacing[2], textAlign }]}>
                {renderBoldText(t(selectedSection.p3Key, { defaultValue: selectedSection.fallbackP3 }))}
              </Text>
            ) : null}

            {/* Overview onboarding callout */}
            {selectedSection.callout ? (
              <View style={[styles.calloutBox, { backgroundColor: colors.secondary, borderColor: colors.primary }]}>
                <View style={[styles.calloutTitleRow, { flexDirection: rowDir }]}>
                  <Lucide.Compass size={16} color={colors.primary} />
                  <Text style={[styles.calloutTitle, { color: colors.foreground, textAlign }]}>
                    {renderBoldText(
                      t(selectedSection.callout.titleKey, {
                        defaultValue: selectedSection.callout.fallbackTitle,
                      }),
                    )}
                  </Text>
                </View>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                  {renderBoldText(
                    t(selectedSection.callout.bodyKey, {
                      defaultValue: selectedSection.callout.fallbackBody,
                    }),
                  )}
                </Text>
              </View>
            ) : null}

            {/* Numbered steps */}
            {selectedSection.stepsCount && selectedSection.stepPrefix
              ? renderNumberedSteps(
                  Array.from({ length: selectedSection.stepsCount }, (_, idx) => {
                    const stepNum = idx + 1;
                    const stepKey = `${selectedSection.stepPrefix}${stepNum}`;
                    return t(stepKey, { defaultValue: `Step ${stepNum}` });
                  }),
                )
              : null}

            {/* Colon-bolded numbered steps (e.g. Marketplace) */}
            {selectedSection.colonSteps ? (
              <View style={styles.stepsContainer}>
                {selectedSection.colonSteps.map((item, idx) => (
                  <View key={item.key} style={[styles.stepRow, { flexDirection: rowDir }]}>
                    <View style={[styles.stepBadge, { backgroundColor: colors.accent }]}>
                      <Text style={styles.stepBadgeText}>{idx + 1}</Text>
                    </View>
                    <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
                      {renderColonBoldText(
                        t(item.key, { defaultValue: item.fallback }),
                        colors.primary,
                      )}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Colon-bolded bullets (e.g. Wardrobe Stats) */}
            {selectedSection.colonBullets ? (
              <View style={styles.stepsContainer}>
                {selectedSection.colonBullets.map((item) => (
                  <View
                    key={item.key}
                    style={[
                      styles.featureCard,
                      { backgroundColor: colors.secondary, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
                      {renderColonBoldText(
                        t(item.key, { defaultValue: item.fallback }),
                        colors.primary,
                      )}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* Feature cards (Closet, Profile, Trend Scout, Experts, Campaigns, Tiers) */}
            {selectedSection.featureCards ? (
              <View style={styles.stepsContainer}>
                {selectedSection.featureCards.map((card) => {
                  const isWarning = card.variant === 'warning';
                  const isAccent = card.variant === 'accent';
                  const cardBg = isWarning
                    ? '#fef2f2'
                    : isAccent
                      ? '#fffbeb'
                      : colors.secondary;
                  const cardBorder = isWarning
                    ? '#fecaca'
                    : isAccent
                      ? '#fde68a'
                      : colors.border;
                  const titleColor = isWarning
                    ? '#991b1b'
                    : isAccent
                      ? colors.primary
                      : colors.foreground;
                  const descColor = isWarning ? '#7f1d1d' : colors.mutedFg;

                  const descText = t(card.descKey, { defaultValue: card.fallbackDesc });

                  return (
                    <View
                      key={card.titleKey}
                      style={[styles.featureCard, { backgroundColor: cardBg, borderColor: cardBorder }]}
                    >
                      <Text style={[styles.featureTitle, { color: titleColor, textAlign }]}>
                        {renderBoldText(t(card.titleKey, { defaultValue: card.fallbackTitle }))}
                      </Text>
                      <Text style={[styles.featureDesc, { color: descColor, textAlign }]}>
                        {card.prefixWhy ? (
                          <Text style={{ fontFamily: fonts.bodyBold, fontWeight: '700', color: colors.primary }}>
                            {t('help.whyItMatters', { defaultValue: 'Why it matters:' })}{' '}
                          </Text>
                        ) : null}
                        {renderBoldText(descText)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Sub-steps card (e.g. Tiers how to upgrade) */}
            {selectedSection.subSteps ? (
              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {renderBoldText(
                    t(selectedSection.subSteps.titleKey, {
                      defaultValue: selectedSection.subSteps.fallbackTitle,
                    }),
                  )}
                </Text>
                <View style={styles.subStepsList}>
                  {selectedSection.subSteps.items.map((step, idx) => (
                    <View key={step.key} style={[styles.stepRow, { flexDirection: rowDir }]}>
                      <View style={[styles.stepBadge, { backgroundColor: colors.accent }]}>
                        <Text style={styles.stepBadgeText}>{idx + 1}</Text>
                      </View>
                      <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
                        {renderBoldText(t(step.key, { defaultValue: step.fallback }))}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Troubleshooting Q&A cards */}
            {selectedSection.qaCards ? (
              <View style={styles.stepsContainer}>
                {selectedSection.qaCards.map((qa) => {
                  const isWarning = qa.variant === 'warning';
                  return (
                    <View
                      key={qa.qKey}
                      style={[
                        styles.featureCard,
                        {
                          backgroundColor: isWarning ? '#fef3c720' : colors.secondary,
                          borderColor: isWarning ? '#f59e0b' : colors.border,
                        },
                      ]}
                    >
                      <View style={[styles.calloutTitleRow, { flexDirection: rowDir }]}>
                        {isWarning ? (
                          <Lucide.ShieldAlert size={16} color="#d97706" />
                        ) : (
                          <Lucide.HelpCircle size={16} color={colors.primary} />
                        )}
                        <Text
                          style={[
                            styles.featureTitle,
                            { color: isWarning ? '#d97706' : colors.foreground, flex: 1, textAlign },
                          ]}
                        >
                          {renderBoldText(t(qa.qKey, { defaultValue: qa.fallbackQ }))}
                        </Text>
                      </View>
                      <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                        {renderBoldText(t(qa.whyKey, { defaultValue: qa.fallbackWhy }))}
                      </Text>
                      <Text style={[styles.featureDesc, { color: colors.foreground, textAlign }]}>
                        {renderBoldText(t(qa.fixKey, { defaultValue: qa.fallbackFix }))}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Troubleshooting tips box */}
            {selectedSection.tipsBox ? (
              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {renderBoldText(
                    t(selectedSection.tipsBox.titleKey, {
                      defaultValue: selectedSection.tipsBox.fallbackTitle,
                    }),
                  )}
                </Text>
                <View style={styles.subStepsList}>
                  {selectedSection.tipsBox.items.map((tip) => (
                    <View key={tip.key} style={[styles.bulletRow, { flexDirection: rowDir }]}>
                      <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
                      <Text style={[styles.featureDesc, { color: colors.mutedFg, flex: 1, textAlign }]}>
                        {renderBoldText(t(tip.key, { defaultValue: tip.fallback }))}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Learn More Button */}
            <TouchableOpacity
              style={[styles.learnMoreBtn, { borderColor: colors.primary, flexDirection: rowDir }]}
              onPress={handleLearnMore}
              activeOpacity={0.7}
            >
              <Text style={[styles.learnMoreText, { color: colors.primary }]}>
                {t('help.learnMore', { defaultValue: 'Learn more' })}
              </Text>
              <Lucide.ArrowRight size={16} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    flex: 1,
  },
  headerTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
    flexShrink: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillsRow: {
    maxHeight: 52,
    borderBottomWidth: 1,
  },
  pillsScroll: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    gap: spacing[2],
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1.5],
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1.5],
    borderRadius: radii.full,
    borderWidth: 1,
  },
  pillText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  contentScroll: {
    padding: spacing[4],
    paddingBottom: spacing[8],
  },
  card: {
    padding: spacing[4],
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: spacing[3],
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  cardTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.base,
    flex: 1,
  },
  paragraph: {
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: 20,
  },
  calloutBox: {
    padding: spacing[3],
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing[1.5],
    marginTop: spacing[1],
  },
  calloutTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1.5],
  },
  calloutTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    flex: 1,
  },
  stepsContainer: {
    marginTop: spacing[2],
    gap: spacing[2],
  },
  stepsTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing[1],
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[2.5],
  },
  stepBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepBadgeText: {
    color: '#FFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs - 1,
  },
  stepText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs + 1,
    lineHeight: 18,
  },
  featureCard: {
    padding: spacing[3],
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing[1],
  },
  featureTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  featureDesc: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs + 1,
    lineHeight: 18,
  },
  subStepsList: {
    marginTop: spacing[1.5],
    gap: spacing[2],
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[2],
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6,
  },
  learnMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: spacing[3],
    paddingVertical: spacing[2.5],
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  learnMoreText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
});
