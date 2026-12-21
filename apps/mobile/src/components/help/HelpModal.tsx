import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  I18nManager,
  Dimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { useHelpStore } from '@mobile/lib/stores/helpStore';
import { HELP_TOPICS, HELP_TOPIC_GROUPS } from '@mobile/lib/helpTopics';
import { SimpleMarkdownView } from './SimpleMarkdownView';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

function renderTopicIcon(iconName: string, size = 20, color = '#2F7972') {
  const IconComponent = (Lucide as any)[iconName] || Lucide.HelpCircle;
  return <IconComponent size={size} color={color} />;
}

function renderFormattedText(rawStr: string): React.ReactNode {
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
    return renderFormattedText(str);
  }
  const label = str.slice(0, colonIdx + 1);
  const rest = str.slice(colonIdx + 1);
  return (
    <>
      <Text style={{ fontFamily: fonts.bodyBold, fontWeight: '700', color: accentColor }}>
        {label}
      </Text>
      {renderFormattedText(rest)}
    </>
  );
}

export function HelpModal() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const isRtl = I18nManager.isRTL;
  const rowDir = isRtl ? 'row-reverse' : 'row';
  const textAlign = isRtl ? 'right' : 'left';

  const {
    isOpen,
    activeTopic,
    viewingGuide,
    guideContent,
    loadingGuide,
    closeHelp,
    setTopic,
    setViewingGuide,
    loadGuide,
  } = useHelpStore();

  const [topicDropdownOpen, setTopicDropdownOpen] = useState(false);

  if (!isOpen) return null;

  const currentTopic = HELP_TOPICS.find((item) => item.id === activeTopic) || HELP_TOPICS[0];

  const handleTopicSelect = (topicId: string) => {
    setTopic(topicId);
    setTopicDropdownOpen(false);
  };

  const handleLearnMore = () => {
    loadGuide(currentTopic.id, i18n.language || 'en');
  };

  const renderNumberedCards = (intro: string | null, steps: string[]) => (
    <View style={styles.layer1Content}>
      {intro ? (
        <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
          {renderFormattedText(intro)}
        </Text>
      ) : null}
      <View style={styles.stepsContainer}>
        {steps.map((step, idx) => (
          <View
            key={idx}
            style={[
              styles.stepCard,
              { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: rowDir },
            ]}
          >
            <View style={[styles.stepBadge, { backgroundColor: colors.primary }]}>
              <Text style={styles.stepBadgeText}>{idx + 1}</Text>
            </View>
            <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(step)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );

  const renderFeatureCards = (
    intro: string,
    items: Array<{ title: string; desc: string; prefixWhy?: boolean }>,
  ) => (
    <View style={styles.layer1Content}>
      <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
        {renderFormattedText(intro)}
      </Text>
      <View style={styles.stepsContainer}>
        {items.map((item, idx) => (
          <View key={idx} style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(item.title)}
            </Text>
            <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
              {item.prefixWhy ? (
                <Text style={{ fontFamily: fonts.bodyBold, fontWeight: '700', color: colors.primary }}>
                  {t('help.whyItMatters', { defaultValue: 'Why it matters:' })}{' '}
                </Text>
              ) : null}
              {renderFormattedText(item.desc)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );

  const renderLayer1Cards = () => {
    switch (currentTopic.id) {
      case 'overview':
        return (
          <View style={styles.layer1Content}>
            <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(
                t('help.overview_p1', {
                  defaultValue: 'Welcome to DressApp! DressApp is your smart digital wardrobe and personal style assistant.',
                }),
              )}
            </Text>
            <Text style={[styles.bodyText, { color: colors.mutedFg, textAlign }]}>
              {renderFormattedText(
                t('help.overview_p2', {
                  defaultValue:
                    'Take or upload pictures of your clothes to organize your closet in seconds. Your Stylist checks your wardrobe and local weather to help you pick what to wear.',
                }),
              )}
            </Text>
            <Text style={[styles.bodyText, { color: colors.mutedFg, textAlign }]}>
              {renderFormattedText(
                t('help.overview_p3', {
                  defaultValue:
                    "You can also try on outfits on your personal avatar, pack for trips, track your wardrobe's value, and buy, sell, or swap clothes with the community.",
                }),
              )}
            </Text>
            <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.primary }]}>
              <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                {t('help.launchGrandTourTitle', { defaultValue: 'Interactive Getting Started Grand Tour' })}
              </Text>
              <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                {renderFormattedText(
                  t('help.overview_onboarding', {
                    defaultValue:
                      'Setup takes under a minute: choose your style preferences, set your avatar measurements, and pick 4+ starter pieces to see your first outfit.',
                  }),
                )}
              </Text>
            </View>
          </View>
        );

      case 'best-practice':
        return renderNumberedCards(
          t('help.best_practice_p1', {
            defaultValue: 'Follow these habits to keep your closet accurate, make the most of your credits, and get daily outfit ideas.',
          }),
          [
            t('help.best_practice_step1', { defaultValue: 'Step 1' }),
            t('help.best_practice_step2', { defaultValue: 'Step 2' }),
            t('help.best_practice_step3', { defaultValue: 'Step 3' }),
            t('help.best_practice_step4', { defaultValue: 'Step 4' }),
            t('help.best_practice_step5', { defaultValue: 'Step 5' }),
            t('help.best_practice_step6', { defaultValue: 'Step 6' }),
          ],
        );

      case 'qa':
        return renderNumberedCards(
          t('help.qa_p1', {
            defaultValue: 'Quick answers to the most common questions about getting started, managing your credits, digitizing your wardrobe, and styling outfits.',
          }),
          [
            t('help.qa_step1', { defaultValue: 'Q1' }),
            t('help.qa_step2', { defaultValue: 'Q2' }),
            t('help.qa_step3', { defaultValue: 'Q3' }),
            t('help.qa_step4', { defaultValue: 'Q4' }),
            t('help.qa_step5', { defaultValue: 'Q5' }),
            t('help.qa_step6', { defaultValue: 'Q6' }),
          ],
        );

      case 'prerequisites':
        return renderNumberedCards(
          t('help.prereq_p1', { defaultValue: 'To get started with DressApp, all you need is:' }),
          [
            t('help.prereq_item1', { defaultValue: 'A phone, tablet, or computer with a modern web browser and an internet connection.' }),
            t('help.prereq_item2', { defaultValue: 'A camera or saved photos on your device to add your clothes.' }),
            t('help.prereq_item3', { defaultValue: 'A microphone if you want to speak out loud with your Stylist.' }),
            t('help.prereq_item4', { defaultValue: 'No technical setup required. Every account works right out of the box.' }),
          ],
        );

      case 'closet-page':
        return renderFeatureCards(
          t('help.closet_page_p1', { defaultValue: 'Browse, organize, and manage all your clothes in one clean view:' }),
          [
            {
              title: t('help.closet_view_title', { defaultValue: 'Browse & Filter' }),
              desc: t('help.closet_view_desc', { defaultValue: 'View all your clothes in a visual grid. Filter by layer, color, season, or search.' }),
            },
            {
              title: t('help.closet_select_title', { defaultValue: 'Select Multiple Items' }),
              desc: t('help.closet_select_desc', { defaultValue: 'Turn on selection mode to pick several items at once for group tagging or deleting clothes.' }),
            },
            {
              title: t('help.closet_group_title', { defaultValue: 'Matched Sets & Similar Items' }),
              desc: t('help.closet_group_desc', { defaultValue: 'Link pieces that belong together so they are styled together, or stack similar items.' }),
            },
            {
              title: t('help.closet_edit_title', { defaultValue: 'Edit Item Details' }),
              desc: t('help.closet_edit_desc', { defaultValue: 'Tap any item to update its category, colors, fabric, season, brand, size, or price.' }),
            },
          ],
        );

      case 'adding-clothes':
        return renderNumberedCards(
          t('help.add_clothes_p1', {
            defaultValue: 'Add clothes to DressApp in a few taps, whether you photograph one item, a full outfit you are wearing, or a shelf or pile in your closet.',
          }),
          [
            t('help.add_clothes_step1', { defaultValue: 'Open DressApp and tap the **Add Item** button.' }),
            t('help.add_clothes_step2', { defaultValue: 'Choose **Take Photo** or **Upload Photos**.' }),
            t('help.add_clothes_step3', { defaultValue: 'Multi-item closet photos split up to 15 garments from a single shot.' }),
            t('help.add_clothes_step4', { defaultValue: 'Review multi-item photo tips before saving.' }),
            t('help.add_clothes_step5', { defaultValue: 'Check the detected details and edit anything you like.' }),
            t('help.add_clothes_step6', { defaultValue: 'Tap **Save** to add the items to your digital closet!' }),
          ],
        );

      case 'ai-stylist':
        return renderNumberedCards(
          t('help.stylist_p1', { defaultValue: 'Your Stylist helps you decide what to wear for any occasion. You can type or talk to it like a friend.' }),
          [
            t('help.stylist_step1', { defaultValue: 'Open the **Stylist** tab from the main menu.' }),
            t('help.stylist_step2', { defaultValue: 'Tap the **Microphone** button to speak, or type your question in the chat box.' }),
            t('help.stylist_step3', { defaultValue: 'Ask any styling question.' }),
            t('help.stylist_step4', { defaultValue: 'Your words appear on the screen as you speak, and your request is sent to the Stylist.' }),
            t('help.stylist_step5', { defaultValue: 'The Stylist checks the local weather, your calendar, and your closet to put together a complete outfit.' }),
            t('help.stylist_step6', { defaultValue: "Listen to the Stylist's advice, tap **Play Reply** to hear it again, or save the outfit. On any **Daily Look** or saved outfit, tap **Edit** to rename it, update its notes, or circle items to swap for free in **Outfit Planner**." }),
          ],
        );

      case 'scheduler-push':
        return renderNumberedCards(
          t('help.scheduler_push_p1', { defaultValue: 'Wake up to an outfit suggestion matched to your weather and schedule:' }),
          [
            t('help.scheduler_push_step1', { defaultValue: 'Open your **Profile** settings and scroll to **Morning Outfit Alerts**.' }),
            t('help.scheduler_push_step2', { defaultValue: 'Turn on the daily reminder switch and pick the days and time.' }),
            t('help.scheduler_push_step3', { defaultValue: 'Choose your preferred daily style.' }),
            t('help.scheduler_push_step4', { defaultValue: 'Allow notifications when prompted so alerts can reach your device.' }),
            t('help.scheduler_push_step5', { defaultValue: 'Connect your calendar and location so the Stylist knows your plans and local weather.' }),
            t('help.scheduler_push_step6', { defaultValue: 'Tap your morning notification to view the outfit. Tap **Wear Today** to use it as is, or tap **Edit** to update its details or circle items to swap for free in **Outfit Planner**.' }),
          ],
        );

      case 'profile-matters':
        return renderFeatureCards(
          t('help.profile_p1', { defaultValue: 'Your Profile lets you personalize how DressApp fits, styles, and speaks to you:' }),
          [
            { title: t('help.profile_item1_title'), desc: t('help.profile_item1_desc'), prefixWhy: true },
            { title: t('help.profile_item2_title'), desc: t('help.profile_item2_desc'), prefixWhy: true },
            { title: t('help.profile_item3_title'), desc: t('help.profile_item3_desc'), prefixWhy: true },
            { title: t('help.profile_item4_title'), desc: t('help.profile_item4_desc'), prefixWhy: true },
            { title: t('help.profile_item5_title'), desc: t('help.profile_item5_desc'), prefixWhy: true },
            { title: t('help.profile_item6_title'), desc: t('help.profile_item6_desc'), prefixWhy: true },
            { title: t('help.profile_item7_title'), desc: t('help.profile_item7_desc'), prefixWhy: true },
            { title: t('help.profile_item8_title'), desc: t('help.profile_item8_desc'), prefixWhy: true },
            { title: t('help.profile_item9_title'), desc: t('help.profile_item9_desc'), prefixWhy: true },
            { title: t('help.profile_item10_title'), desc: t('help.profile_item10_desc'), prefixWhy: true },
            { title: t('help.profile_item11_title'), desc: t('help.profile_item11_desc'), prefixWhy: true },
            { title: t('help.profile_item12_title'), desc: t('help.profile_item12_desc'), prefixWhy: true },
          ],
        );

      case 'wardrobe-stats':
        return (
          <View style={styles.layer1Content}>
            <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(
                t('help.stats_p1', { defaultValue: 'Understand the value of your closet, see what you wear most, and shop smarter:' }),
              )}
            </Text>
            <View style={styles.stepsContainer}>
              {[
                t('help.stats_worth', { defaultValue: 'Closet Value: The total value of all the clothes in your wardrobe.' }),
                t('help.stats_util', { defaultValue: 'Wardrobe Use: The percentage of your clothes that you have worn at least once.' }),
                t('help.stats_cpw', { defaultValue: 'Cost per Wear: How much value you get from each item based on its price and how often you wear it.' }),
                t('help.stats_palette', { defaultValue: 'Colors & Categories: Visual charts showing your most common colors, fabrics, and clothing types.' }),
              ].map((text, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.bulletCard,
                    { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: rowDir },
                  ]}
                >
                  <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
                  <Text style={[styles.bulletText, { color: colors.foreground, textAlign }]}>
                    {renderColonBoldText(text, colors.primary)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        );

      case 'dress-up':
        return renderNumberedCards(
          t('help.planner_p1', {
            defaultValue: 'Mix, match, layer, and preview complete outfits tailored to your schedule, weather, and personal style:',
          }),
          [
            t('help.planner_step1', { defaultValue: 'Open **AI Stylist** and switch to **Outfit Planner**. To edit a **Daily Look** or saved outfit, tap **Edit**: add pieces with **Add Item** (extra items in a layer append for cold-weather layering), remove pieces with **×** or **Remove Selected** (keeping at least one item), or circle pieces and tap **Swap Selected** to open only those layers in the planner.' }),
            t('help.planner_step2', { defaultValue: "Filter garments by **Tag** or **Style**, turn on **Google Calendar** under **Today's Agenda**, or check the **7-Day Planner**." }),
            t('help.planner_step3', { defaultValue: 'Choose **Separates** or **Full Body**, then swipe or tap and **Lock** the 5 slots on mobile.' }),
            t('help.planner_step4', { defaultValue: "Tap **Auto** (1 AI credit) to let your Stylist build a weather- and calendar-ready outfit with **Stylist's Advice**." }),
            t('help.planner_step5', { defaultValue: 'Check any **Needs Attention** warmth or layering tip and compare **With Outerwear** and **Without Outerwear** views.' }),
            t('help.planner_step6', { defaultValue: 'Tap **Save Outfit** to keep a new look, **Share** it, or open **3D Try-On**. When editing inline, tap **Save** to keep your changes (or **Cancel** to discard them); in the planner, tap **Update Daily Look** or **Update Outfit** to save in place, or **Save as New** to keep the original.' }),
          ],
        );

      case '3d-dressing-room':
        return renderNumberedCards(
          t('help.dressing3d_p1', {
            defaultValue: 'Inspect single garments up close in 3D or try on complete layered outfits on your personal 3D avatar from every angle:',
          }),
          [
            t('help.dressing3d_step1', { defaultValue: 'Tap **3D Try-On** in the **Outfit Planner**, Saved Outfits, AI Stylist, or **Closet**.' }),
            t('help.dressing3d_step2', { defaultValue: 'Drag anywhere to spin 360°, pinch or scroll to zoom, and tap camera buttons for instant angles.' }),
            t('help.dressing3d_step3', { defaultValue: 'In **3D View**, tap **Show Avatar** anytime to see fit on your 3D model, or **Garment Only**.' }),
            t('help.dressing3d_step4', { defaultValue: 'Open **Outfit Layers** to hide or show any layer with the **Eye** icon.' }),
            t('help.dressing3d_step5', { defaultValue: 'Use smart switches when shown and turn on **Needs Attention** to check layering conflicts.' }),
            t('help.dressing3d_step6', { defaultValue: 'Link front, back, and side photos using **Item Groups** for multi-angle 3D detail.' }),
          ],
        );

      case 'suitcase':
        return renderNumberedCards(
          null,
          [
            t('help.suitcase_step1', { defaultValue: 'Open the **Suitcase** page and enter your destination, travel dates, and planned activities.' }),
            t('help.suitcase_step2', { defaultValue: 'Your Stylist checks the forecast at your destination and builds a day-by-day packing list from your closet.' }),
            t('help.suitcase_step3', { defaultValue: 'If rain or cold weather is expected, the Stylist reminds you to pack essentials like a raincoat or umbrella.' }),
            t('help.suitcase_step4', { defaultValue: 'Use the chat box to ask for changes anytime.' }),
            t('help.suitcase_step5', { defaultValue: 'Tap **Approve Suitcase** to save your packing list and check off items as you pack!' }),
          ],
        );

      case 'marketplace':
        return (
          <View style={styles.layer1Content}>
            <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(
                t('help.market_p1', { defaultValue: 'Buy, sell, rent, swap, or donate pre-loved clothes within the DressApp community:' }),
              )}
            </Text>
            <View style={styles.stepsContainer}>
              {[
                t('help.market_step1', { defaultValue: 'List an Item: Open any item in your closet, tap Edit Listing, and choose For Sale, Rent, Swap, or Donate.' }),
                t('help.market_step2', { defaultValue: 'Virtual Try-On: Shoppers can test how your item looks on their own avatar alongside their existing clothes before buying or swapping.' }),
              ].map((step, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.stepCard,
                    { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: rowDir },
                  ]}
                >
                  <View style={[styles.stepBadge, { backgroundColor: colors.primary }]}>
                    <Text style={styles.stepBadgeText}>{idx + 1}</Text>
                  </View>
                  <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
                    {renderColonBoldText(step, colors.primary)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        );

      case 'shopping-assistant':
        return renderNumberedCards(
          t('help.shopping_assistant_p1', {
            defaultValue: 'Find your best size when shopping online by comparing store size charts with your body measurements:',
          }),
          [
            t('help.shopping_assistant_step1', { defaultValue: 'Install the **DressApp Chrome Extension** on your computer, or open **Shopping Hub** on your phone.' }),
            t('help.shopping_assistant_step2', { defaultValue: 'Make sure your body measurements are saved in your Profile.' }),
            t('help.shopping_assistant_step3', { defaultValue: 'Visit your favorite online clothing store and open any product page that has a size chart.' }),
            t('help.shopping_assistant_step4', { defaultValue: 'On mobile, browse directly inside **Shopping Hub** with the floating assistant, or tap **Share → DressApp**.' }),
            t('help.shopping_assistant_step5', { defaultValue: 'If a store uses a custom size chart layout, simply drag a box around the size chart on screen.' }),
            t('help.shopping_assistant_step6', { defaultValue: 'View your recommended size, fit confidence, and sizing advice!' }),
          ],
        );

      case 'import-wardrobe':
        return renderNumberedCards(
          t('help.import_wardrobe_p1', {
            defaultValue: 'Already use another digital closet app or have online shopping receipts? On **Manager** and **Professional** plans, you can bring your existing wardrobe into DressApp in minutes:',
          }),
          [
            t('help.import_wardrobe_step1', { defaultValue: 'Open the **Wardrobe Migration Agent** from your **Profile** settings.' }),
            t('help.import_wardrobe_step2', { defaultValue: 'Select the closet app you are importing from, or choose a store link or digital receipt.' }),
            t('help.import_wardrobe_step3', { defaultValue: 'Follow the simple on-screen guide to share your items with DressApp.' }),
            t('help.import_wardrobe_step4', { defaultValue: 'DressApp removes backgrounds and sorts your clothes by color, category, and season.' }),
            t('help.import_wardrobe_step5', { defaultValue: 'Duplicate items are skipped automatically so your closet stays clean.' }),
            t('help.import_wardrobe_step6', { defaultValue: 'Once complete, all your imported clothes and saved outfits are ready in your closet!' }),
          ],
        );

      case 'trend-scout':
        return renderFeatureCards(
          t('help.trend_scout_p1', { defaultValue: 'Stay inspired with a daily fashion feed matched to your style:' }),
          [
            {
              title: t('help.trend_feed_title', { defaultValue: 'Personalized Daily Feed' }),
              desc: t('help.trend_feed_desc', { defaultValue: 'Browse daily outfit ideas, seasonal trends, and style articles matched to your profile preferences.' }),
            },
            {
              title: t('help.trend_buckets_title', { defaultValue: 'Fashion Categories' }),
              desc: t('help.trend_buckets_desc', { defaultValue: 'Browse Runway Highlights, Style News, Sustainable Fashion, and Creator Inspiration.' }),
            },
            {
              title: t('help.trend_closet_title', { defaultValue: '1-Tap "Style with My Closet"' }),
              desc: t('help.trend_closet_desc', { defaultValue: 'Tap the button on any trend card to match its colors and silhouette to clothes already in your closet.' }),
            },
            {
              title: t('help.trend_personalization_title', { defaultValue: 'Personalization & Social Feeds' }),
              desc: t('help.trend_personalization_desc', { defaultValue: 'Customize style aesthetics, connect social accounts, and view your automated closet profile.' }),
            },
            {
              title: t('help.trend_gender_title', { defaultValue: 'Gender Targeting & Live Refresh' }),
              desc: t('help.trend_gender_desc', { defaultValue: "Switch between Women's and Men's fashion, read articles on Vogue or GQ, and tap Refresh for the latest stories." }),
            },
          ],
        );

      case 'experts':
        return renderFeatureCards(
          t('help.experts_p1', { defaultValue: 'Connect with certified fashion stylists and wardrobe consultants directly inside DressApp:' }),
          [
            {
              title: t('help.experts_dir_title', { defaultValue: 'Verified Stylist Directory' }),
              desc: t('help.experts_dir_desc', { defaultValue: 'Browse profiles of professional stylists, personal shoppers, and image consultants.' }),
            },
            {
              title: t('help.experts_search_title', { defaultValue: 'Find Your Match' }),
              desc: t('help.experts_search_desc', { defaultValue: 'Filter experts by location, language, or specialty to find the right advisor.' }),
            },
            {
              title: t('help.experts_contact_title', { defaultValue: 'Direct Booking & Contact' }),
              desc: t('help.experts_contact_desc', { defaultValue: 'View portfolios and reach out directly by phone, email, or booking link.' }),
            },
          ],
        );

      case 'campaigns':
        return renderFeatureCards(
          t('help.campaigns_help_p1', { defaultValue: 'Find exclusive sales, stylist events, and local fashion offers in your area:' }),
          [
            {
              title: t('help.campaigns_feed_help_title', { defaultValue: 'Local Offers Feed' }),
              desc: t('help.campaigns_feed_help_desc', { defaultValue: 'Browse promotional campaigns published by verified fashion experts near your city or region.' }),
            },
            {
              title: t('help.campaigns_maps_help_title', { defaultValue: 'Map & Store Location' }),
              desc: t('help.campaigns_maps_help_desc', { defaultValue: 'Click any offer to view its details, copy discount codes, and locate the boutique or stylist on the map.' }),
            },
            {
              title: t('help.campaigns_save_help_title', { defaultValue: 'Save & Share Offers' }),
              desc: t('help.campaigns_save_help_desc', { defaultValue: 'Bookmark your favorite local deals to view later, or share them with friends.' }),
            },
          ],
        );

      case 'tiers':
        return (
          <View style={styles.layer1Content}>
            <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(
                t('help.tiers_p1', { defaultValue: 'DressApp offers plans for every closet size and styling routine:' }),
              )}
            </Text>
            <View style={styles.stepsContainer}>
              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {t('help.tiers_free_title', { defaultValue: 'Free Plan' })}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                  {renderFormattedText(
                    t('help.tiers_free_desc', {
                      defaultValue:
                        'Up to 100 items (150 with friend invites), 10 daily credits (up to 300 over 30 days), and 5 bonus photo credits.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {t('help.tiers_manager_title', { defaultValue: 'Manager Plan' })}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                  {renderFormattedText(
                    t('help.tiers_manager_desc', {
                      defaultValue:
                        'Costs $10/month (or $100/year). Gives you unlimited closet space, multi-item closet photos, 100 monthly photo credits, morning outfit alerts, calendar sync, marketplace selling, and full Trend Scout access.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.primary + '15', borderColor: colors.primary }]}>
                <Text style={[styles.featureTitle, { color: colors.primary, textAlign }]}>
                  {t('help.tiers_pro_title', { defaultValue: 'Professional Plan' })}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, textAlign }]}>
                  {renderFormattedText(
                    t('help.tiers_pro_desc', {
                      defaultValue:
                        'Costs $15/month (or $150/year). Built for stylists and creators. Includes everything in Manager plus listing in the Stylist Directory, ad campaigns, priority support, and 100 monthly photo credits.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: '#fef2f2', borderColor: '#fecaca' }]}>
                <Text style={[styles.featureTitle, { color: '#991b1b', textAlign }]}>
                  {t('help.tiers_demotion_title', { defaultValue: 'Demotion Warning & 100-Item Retention' })}
                </Text>
                <Text style={[styles.featureDesc, { color: '#7f1d1d', textAlign }]}>
                  {renderFormattedText(
                    t('help.tiers_demotion_desc', {
                      defaultValue:
                        'Manager and Professional users who demote to the Free plan lose their extra closet slots, leaving only the last 100 added items in their closet.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {t('help.tiers_how_to_upgrade_title', { defaultValue: 'How to upgrade:' })}
                </Text>
                <View style={styles.subStepsList}>
                  {[
                    t('help.tiers_step1', { defaultValue: 'Open your Profile settings page.' }),
                    t('help.tiers_step2', { defaultValue: 'Scroll to the Subscription & Closet Limits section.' }),
                    t('help.tiers_step3', { defaultValue: 'Click the Upgrade or Pricing link.' }),
                    t('help.tiers_step4', { defaultValue: 'Choose your preferred plan and complete checkout securely.' }),
                  ].map((step, idx) => (
                    <View key={idx} style={[styles.subStepRow, { flexDirection: rowDir }]}>
                      <View style={[styles.stepBadge, { backgroundColor: colors.primary }]}>
                        <Text style={styles.stepBadgeText}>{idx + 1}</Text>
                      </View>
                      <Text style={[styles.stepText, { color: colors.foreground, textAlign }]}>
                        {renderFormattedText(step)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </View>
        );

      case 'troubleshooting':
        return (
          <View style={styles.layer1Content}>
            <View style={styles.stepsContainer}>
              <View style={[styles.featureCard, { backgroundColor: '#fef3c720', borderColor: '#f59e0b' }]}>
                <Text style={[styles.featureTitle, { color: '#d97706', textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_full_q', { defaultValue: "My closet is full and I can't add more clothes!" }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_full_why', {
                      defaultValue: 'Why it happens: Free accounts start with 100 item slots (and can grow up to 150 slots with friend referrals).',
                    }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.foreground, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_full_fix', {
                      defaultValue: 'Easy fix: Share your invite link with friends from your Profile to get +10 free slots per friend, or upgrade to Manager or Professional.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_cam_q', { defaultValue: "My camera or microphone won't turn on!" }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_cam_why', {
                      defaultValue: 'Why it happens: Your browser or device needs permission to use your camera or microphone.',
                    }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.foreground, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_cam_fix', {
                      defaultValue: 'Easy fix: Allow camera and microphone access in settings, then retry.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_slow_q', { defaultValue: 'Adding several photos at once takes a moment to finish!' }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.mutedFg, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_slow_why', {
                      defaultValue: 'Why it happens: DressApp cleans up the background and reads the details of every item in your photo.',
                    }),
                  )}
                </Text>
                <Text style={[styles.featureDesc, { color: colors.foreground, marginTop: 4, textAlign }]}>
                  {renderFormattedText(
                    t('help.trouble_slow_fix', {
                      defaultValue: 'Easy fix: Photos upload and scan in the background, so you can keep browsing while DressApp finishes adding them.',
                    }),
                  )}
                </Text>
              </View>

              <View style={[styles.featureCard, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.featureTitle, { color: colors.foreground, textAlign }]}>
                  {t('help.limit_title', { defaultValue: 'Helpful Tips' })}
                </Text>
                <View style={styles.subStepsList}>
                  {[
                    t('help.limit_item1', { defaultValue: 'Voice chat works best in modern browsers like Chrome, Safari, or Edge.' }),
                    t('help.limit_item2', { defaultValue: 'For the cleanest cutouts, take photos in good lighting and avoid overlapping clothes.' }),
                  ].map((tip, idx) => (
                    <View key={idx} style={[styles.subStepRow, { flexDirection: rowDir }]}>
                      <View style={[styles.bulletDot, { backgroundColor: colors.primary }]} />
                      <Text style={[styles.bulletText, { color: colors.mutedFg, textAlign }]}>
                        {renderFormattedText(tip)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </View>
        );

      default:
        return (
          <View style={styles.layer1Content}>
            <Text style={[styles.introText, { color: colors.foreground, textAlign }]}>
              {renderFormattedText(
                t('help.overview_p3', {
                  defaultValue:
                    "You can also try on outfits on your personal avatar, pack for trips, track your wardrobe's value, and buy, sell, or swap clothes with the community.",
                }),
              )}
            </Text>
          </View>
        );
    }
  };

  return (
    <Modal visible={isOpen} animationType="slide" transparent onRequestClose={closeHelp}>
      <View style={styles.backdrop}>
        <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.headerRow, { borderBottomColor: colors.border, flexDirection: rowDir }]}>
            <TouchableOpacity
              style={[
                styles.topicDropdownBtn,
                { backgroundColor: colors.secondary, borderColor: colors.primary, flexDirection: rowDir },
              ]}
              onPress={() => setTopicDropdownOpen(!topicDropdownOpen)}
              activeOpacity={0.8}
            accessibilityRole="button" >
              <Text style={[styles.topicDropdownText, { color: colors.foreground, textAlign }]} numberOfLines={1}>
                {t(currentTopic.labelKey, { defaultValue: currentTopic.defaultLabel })}
              </Text>
              <View style={styles.dropdownIcons}>
                <Lucide.ChevronDown size={18} color={colors.mutedFg} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity onPress={closeHelp} style={styles.closeBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Close" >
              <Lucide.X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          {topicDropdownOpen && (
            <View style={[styles.dropdownMenu, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ScrollView style={styles.dropdownScroll} showsVerticalScrollIndicator={true}>
                {HELP_TOPIC_GROUPS.map((group, groupIdx) => {
                  const groupTopics = HELP_TOPICS.filter((item) => item.group === group.id);
                  if (groupTopics.length === 0) return null;
                  return (
                    <View key={group.id}>
                      <View
                        style={[
                          styles.dropdownGroupHeader,
                          groupIdx > 0 && [styles.dropdownGroupHeaderDivider, { borderTopColor: colors.border }],
                        ]}
                      >
                        <Text style={[styles.dropdownGroupHeaderText, { color: colors.mutedFg, textAlign }]}>
                          {t(group.labelKey, { defaultValue: group.defaultLabel })}
                        </Text>
                      </View>
                      {groupTopics.map((item) => {
                        const isSelected = item.id === currentTopic.id;
                        return (
                          <TouchableOpacity
                            key={item.id}
                            style={[
                              styles.dropdownItem,
                              isSelected && { backgroundColor: colors.secondary },
                              { flexDirection: rowDir },
                            ]}
                            onPress={() => handleTopicSelect(item.id)}
                          accessibilityRole="button" >
                            {renderTopicIcon(item.iconName, 16, isSelected ? colors.primary : colors.mutedFg)}
                            <Text
                              style={[
                                styles.dropdownItemText,
                                { color: isSelected ? colors.primary : colors.foreground, textAlign },
                                isSelected && { fontFamily: fonts.bodyBold },
                              ]}
                            >
                              {t(item.labelKey, { defaultValue: item.defaultLabel })}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )}

          <ScrollView style={styles.scrollBody} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {viewingGuide ? (
              <View style={styles.guideContainer}>
                <TouchableOpacity
                  style={[styles.backBtn, { backgroundColor: colors.secondary, borderColor: colors.border, flexDirection: rowDir }]}
                  onPress={() => setViewingGuide(false)}
                  activeOpacity={0.7}
                accessibilityRole="button" >
                  <Lucide.ArrowLeft size={16} color={colors.foreground} />
                  <Text style={[styles.backBtnText, { color: colors.foreground }]}>
                    {t('help.backToSummary', { defaultValue: 'Back to Summary' })}
                  </Text>
                </TouchableOpacity>

                {loadingGuide ? (
                  <View style={styles.loadingBox}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={[styles.loadingText, { color: colors.mutedFg }]}>
                      {t('common.loading', { defaultValue: 'Loading…' })}
                    </Text>
                  </View>
                ) : (
                  <SimpleMarkdownView markdown={guideContent} />
                )}
              </View>
            ) : (
              <View style={styles.summaryContainer}>
                <View style={[styles.topicTitleRow, { flexDirection: rowDir }]}>
                  {renderTopicIcon(currentTopic.iconName, 22, colors.foreground)}
                  <Text style={[styles.topicHeading, { color: colors.foreground, textAlign }]}>
                    {t(currentTopic.labelKey, { defaultValue: currentTopic.defaultLabel })}
                  </Text>
                </View>

                {renderLayer1Cards()}

                <View style={[styles.footerRow, isRtl ? { justifyContent: 'flex-start' } : { justifyContent: 'flex-end' }]}>
                  <TouchableOpacity style={[styles.learnMoreBtn, { flexDirection: rowDir }]} onPress={handleLearnMore} disabled={loadingGuide} activeOpacity={0.7} accessibilityRole="button" >
                    {loadingGuide ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <>
                        <Text style={[styles.learnMoreText, { color: colors.primary }]}>
                          {t('help.learnMore', { defaultValue: 'Learn more' })}
                        </Text>
                        <Lucide.ArrowRight size={14} color={colors.primary} />
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: { height: SCREEN_HEIGHT * 0.85, borderTopLeftRadius: radii['2xl'], borderTopRightRadius: radii['2xl'], borderTopWidth: 1, overflow: 'hidden' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, borderBottomWidth: 1, gap: spacing.sm },
  topicDropdownBtn: { flex: 1, height: 40, borderRadius: radii.full, borderWidth: 2, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  topicDropdownText: { fontFamily: fonts.bodyBold, fontSize: fontSizes.sm, flex: 1 },
  dropdownIcons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  closeBtn: { padding: spacing.xs },
  dropdownMenu: { position: 'absolute', top: 56, left: spacing.md, right: spacing.md, maxHeight: 340, borderRadius: radii.xl, borderWidth: 1, zIndex: 999, ...shadows.md },
  dropdownScroll: { padding: spacing.xs },
  dropdownGroupHeader: { paddingHorizontal: spacing.md, paddingTop: spacing.xs + 2, paddingBottom: spacing.xs },
  dropdownGroupHeaderDivider: { marginTop: spacing.xs, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  dropdownGroupHeaderText: { fontFamily: fonts.bodyBold, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 },
  dropdownItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 1, borderRadius: radii.lg },
  dropdownItemText: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  scrollBody: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: spacing['2xl'] },
  summaryContainer: { gap: spacing.md },
  topicTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  topicHeading: { fontFamily: fonts.displayBold, fontSize: fontSizes.xl, flex: 1 },
  layer1Content: { gap: spacing.md },
  introText: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: 22 },
  bodyText: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: 18 },
  stepsContainer: { gap: spacing.sm },
  stepCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radii.xl, borderWidth: 1 },
  stepBadge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepBadgeText: { color: '#FFF', fontFamily: fonts.bodyBold, fontSize: fontSizes.xs },
  stepText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.xs + 1, lineHeight: 18 },
  featureCard: { padding: spacing.md, borderRadius: radii.xl, borderWidth: 1, gap: 4 },
  featureTitle: { fontFamily: fonts.bodyBold, fontSize: fontSizes.sm },
  featureDesc: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: 18 },
  subStepsList: { marginTop: spacing.xs, gap: spacing.sm },
  subStepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  bulletCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radii.xl, borderWidth: 1 },
  bulletDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  bulletText: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.xs + 1, lineHeight: 18 },
  footerRow: { marginTop: spacing.sm, paddingTop: spacing.sm },
  learnMoreBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs },
  learnMoreText: { fontFamily: fonts.bodyBold, fontSize: fontSizes.sm },
  guideContainer: { gap: spacing.md },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: radii.full, borderWidth: 1 },
  backBtnText: { fontFamily: fonts.bodyBold, fontSize: fontSizes.xs },
  loadingBox: { padding: spacing['2xl'], alignItems: 'center', gap: spacing.sm },
  loadingText: { fontFamily: fonts.body, fontSize: fontSizes.xs },
});
