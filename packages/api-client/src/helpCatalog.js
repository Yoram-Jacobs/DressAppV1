/**
 * Canonical Help Catalog & WikiLoader seam for DressApp Web and Mobile (ADR-0021).
 *
 * Single source of truth for help groups, topics, route-to-topic mapping,
 * and cached wiki guide loading over `/api/v1/wiki/{lang}/{topic}`.
 */

export const HELP_TOPIC_GROUPS = [
  { id: 'getting-started', labelKey: 'help.group_getting_started', defaultLabel: 'Getting Started' },
  { id: 'your-closet', labelKey: 'help.group_your_closet', defaultLabel: 'Building Your Closet' },
  { id: 'styling-planning', labelKey: 'help.group_styling_planning', defaultLabel: 'Styling & Planning' },
  { id: 'shopping-community', labelKey: 'help.group_shopping_community', defaultLabel: 'Shopping & Community' },
  { id: 'experts-plans', labelKey: 'help.group_experts_plans', defaultLabel: 'Experts & Plans' },
  { id: 'guides-support', labelKey: 'help.group_guides_support', defaultLabel: 'Guides & Support' },
];

export const HELP_TOPICS = [
  { id: 'overview', group: 'getting-started', labelKey: 'help.overview_title', defaultLabel: 'Overview', iconName: 'BookOpen', wiki: 'overview', routeNames: ['Home', 'Welcome'] },
  { id: 'prerequisites', group: 'getting-started', labelKey: 'help.prereq_title', defaultLabel: 'Prerequisites', iconName: 'ClipboardList', wiki: 'prerequisites' },
  { id: 'profile-matters', group: 'getting-started', labelKey: 'help.profile_title', defaultLabel: 'Your Profile', iconName: 'User', wiki: 'profile_management', routeNames: ['Profile', 'Me', 'MeTab', 'AvatarSettings'] },
  { id: 'adding-clothes', group: 'your-closet', labelKey: 'help.add_clothes_title', defaultLabel: 'Adding Clothes', iconName: 'Camera', wiki: 'adding_clothes', routeNames: ['ClosetAdd', 'Scanner', 'DppScanner'] },
  { id: 'import-wardrobe', group: 'your-closet', labelKey: 'help.import_wardrobe_title', defaultLabel: 'Import Wardrobe', iconName: 'Search', wiki: 'import_wardrobe' },
  { id: 'closet-page', group: 'your-closet', labelKey: 'help.closet_page_title', defaultLabel: 'Your Closet', iconName: 'Grid', wiki: 'closet_management', routeNames: ['Closet', 'ClosetStudio', 'ItemDetail', 'ClosetTab'] },
  { id: 'wardrobe-stats', group: 'your-closet', labelKey: 'help.stats_title', defaultLabel: 'Wardrobe Insights', iconName: 'BarChart4', wiki: 'wardrobe_insights', routeNames: ['WardrobeInsights', 'Stats'] },
  { id: 'ai-stylist', group: 'styling-planning', labelKey: 'help.stylist_title', defaultLabel: 'AI Stylist', iconName: 'Mic', wiki: 'ai_stylist', routeNames: ['Stylist', 'StylistTab', 'StylistChat'] },
  { id: 'dress-up', group: 'styling-planning', labelKey: 'help.planner_title', defaultLabel: 'Outfit Planner', iconName: 'Layers', wiki: 'outfit_planner', routeNames: ['OutfitCanvas', 'Planner', 'OutfitPlanner'] },
  { id: '3d-dressing-room', group: 'styling-planning', labelKey: 'help.dressing3d_title', defaultLabel: '3D Try-On Dressing Room', iconName: 'Shirt', wiki: 'dressing_room_3d', routeNames: ['TryOn', 'TryOn3D', 'DressingRoom3D'] },
  { id: 'scheduler-push', group: 'styling-planning', labelKey: 'help.scheduler_push_title', defaultLabel: 'Daily Suggestions', iconName: 'Bell', wiki: 'scheduler', routeNames: ['DailyLook', 'Scheduler'] },
  { id: 'suitcase', group: 'styling-planning', labelKey: 'help.suitcase_title', defaultLabel: 'Suitcase Packing', iconName: 'MapPin', wiki: 'suitcase_packing', routeNames: ['Suitcase', 'TripPlanner'] },
  { id: 'trend-scout', group: 'shopping-community', labelKey: 'help.trend_scout_title', defaultLabel: 'Trend Scout', iconName: 'TrendingUp', wiki: 'trend_scout', routeNames: ['TrendScout'] },
  { id: 'shopping-assistant', group: 'shopping-community', labelKey: 'help.shopping_assistant_title', defaultLabel: 'Shopping Assistant', iconName: 'Globe', wiki: 'shopping-assistant', routeNames: ['ShoppingHub', 'ShoppingAssistant', 'ShareTarget'] },
  { id: 'marketplace', group: 'shopping-community', labelKey: 'help.market_title', defaultLabel: 'Marketplace', iconName: 'ShoppingBag', wiki: 'marketplace_listing', routeNames: ['Market', 'MarketTab', 'CreateListing', 'SandboxRoom'] },
  { id: 'experts', group: 'experts-plans', labelKey: 'help.experts_title', defaultLabel: 'Stylists & Experts', iconName: 'UserRound', wiki: 'experts_registry', routeNames: ['Experts', 'Professionals'] },
  { id: 'campaigns', group: 'experts-plans', labelKey: 'help.campaigns_help_title', defaultLabel: 'Campaigns & Ads', iconName: 'Megaphone', wiki: 'campaigns' },
  { id: 'tiers', group: 'experts-plans', labelKey: 'help.tiers_title', defaultLabel: 'Subscription Tiers & Credits', iconName: 'Wallet', wiki: 'monetization', routeNames: ['Subscription', 'Pricing'] },
  { id: 'best-practice', group: 'guides-support', labelKey: 'help.best_practice_title', defaultLabel: 'Best Practices', iconName: 'CheckCircle2', wiki: 'best-practice' },
  { id: 'qa', group: 'guides-support', labelKey: 'help.qa_title', defaultLabel: 'Q&A & FAQ', iconName: 'HelpCircle', wiki: 'Q&A' },
  { id: 'troubleshooting', group: 'guides-support', labelKey: 'help.trouble_title', defaultLabel: 'Troubleshooting', iconName: 'HelpCircle', wiki: 'troubleshooting', routeNames: ['Troubleshooting', 'Admin'] },
];

/**
 * Maps an active screen or route name to the appropriate help topic ID.
 * @param {string} [routeName]
 * @returns {string}
 */
export function mapRouteToTopic(routeName) {
  if (!routeName) return 'overview';
  const clean = String(routeName).trim();

  for (const topic of HELP_TOPICS) {
    if (topic.routeNames && topic.routeNames.includes(clean)) {
      return topic.id;
    }
  }

  const lower = clean.toLowerCase();
  if (lower.includes('closet') || lower.includes('item')) return 'closet-page';
  if (lower.includes('stylist') || lower.includes('daily')) return 'ai-stylist';
  if (lower.includes('scan') || lower.includes('add') || lower.includes('photo')) return 'adding-clothes';
  if (lower.includes('3d') || lower.includes('dressing') || lower.includes('tryon')) return '3d-dressing-room';
  if (lower.includes('outfit') || lower.includes('planner') || lower.includes('canvas')) return 'dress-up';
  if (lower.includes('suitcase') || lower.includes('trip') || lower.includes('pack')) return 'suitcase';
  if (lower.includes('shopping') || lower.includes('sharetarget')) return 'shopping-assistant';
  if (lower.includes('market') || lower.includes('listing')) return 'marketplace';
  if (lower.includes('profile') || lower.includes('avatar') || lower.includes('me') || lower.includes('setting')) return 'profile-matters';
  if (lower.includes('stat') || lower.includes('insight')) return 'wardrobe-stats';
  if (lower.includes('trend')) return 'trend-scout';
  if (lower.includes('expert')) return 'experts';
  if (lower.includes('trouble') || lower.includes('admin')) return 'troubleshooting';

  return 'overview';
}

/**
 * Create a cached, fallback-aware wiki loader over any async `fetchDoc(lang, slug)` port.
 * @param {{ fetchDoc: (lang: string, slug: string) => Promise<string | null | undefined>, fallbackLang?: string }} options
 */
export function createWikiLoader({ fetchDoc, fallbackLang = 'en' }) {
  const cache = new Map();

  const normalizeLang = (lang) => {
    const base = String(lang || fallbackLang).trim().toLowerCase().split('-')[0];
    return base === 'iw' ? 'he' : (base || fallbackLang);
  };

  return {
    /**
     * Load wiki markdown for `(lang, slug)` with in-memory cache and fallbackLang retry.
     * @param {string} lang
     * @param {string} slug
     * @returns {Promise<string | null>}
     */
    async load(lang, slug) {
      const l = normalizeLang(lang);
      const s = String(slug || '').trim();
      if (!s) return null;
      const cacheKey = `${l}:${s}`;
      if (cache.has(cacheKey)) return cache.get(cacheKey);

      let doc = null;
      try {
        doc = await fetchDoc(l, s);
      } catch {
        doc = null;
      }
      if (!doc && l !== fallbackLang) {
        const fbKey = `${fallbackLang}:${s}`;
        if (cache.has(fbKey)) {
          doc = cache.get(fbKey);
        } else {
          try {
            doc = await fetchDoc(fallbackLang, s);
          } catch {
            doc = null;
          }
          if (doc) cache.set(fbKey, doc);
        }
      }
      if (doc) {
        cache.set(cacheKey, doc);
        return doc;
      }
      return null;
    },
    clearCache() {
      cache.clear();
    },
  };
}
