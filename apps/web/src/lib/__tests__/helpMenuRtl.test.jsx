import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import HelpMenu from '../../components/HelpMenu';

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/closet', search: '' }),
  useNavigate: () => jest.fn(),
}));

jest.mock('../../components/ui/scroll-area', () => ({
  ScrollArea: ({ children, ...props }) => (
    <div data-testid="help-scroll-area" {...props}>
      {children}
    </div>
  ),
}));

jest.mock('../../lib/auth', () => ({
  useAuth: () => ({
    user: {
      id: 'he-user-1',
      subscription: { plan_type: 'free' },
    },
  }),
}));

const HE_STRINGS = {
  'help.tableOfContents': 'תוכן עניינים',
  'help.group_getting_started': 'תחילת העבודה',
  'help.group_your_closet': 'בניית הארון',
  'help.group_styling_planning': 'סטיילינג ותכנון',
  'help.group_shopping_community': 'קניות וקהילה',
  'help.group_experts_plans': 'מומחים ומסלולים',
  'help.group_guides_support': 'מדריכים ותמיכה',
  'help.overview_title': 'מהי DressApp?',
  'help.overview_p1': 'ברוכים הבאים אל ש-DressApp עוזרת ב-5 ימים לבנות ארון.',
  'help.overview_p2': 'תוכנית ההתחלה ב-5 ימים מתאימה גם למסלול החינמי (+ צילומי ארון).',
  'help.overview_p3': 'חישוב מידות (כולל אורך כף רגל). DressApp מתאימה הופעות.',
  'help.overview_onboarding': 'ההגדרה לוקחת פחות מדקה.',
  'help.learnMore': 'למידע נוסף',
  'help.backToSummary': 'חזרה לתקציר',
  'help.closet_page_title': 'עמוד הארון',
  'help.best_practice_title': 'שיטות עבודה מומלצות',
  'help.qa_title': 'שאלות ותשובות',
  'help.prereq_title': 'מה צריך כדי להתחיל',
  'help.add_clothes_title': 'הוספת בגדים',
  'help.stylist_title': 'שיחה עם הסטייליסט',
  'help.scheduler_push_title': 'התראות בוקר',
  'help.profile_title': 'ניהול הפרופיל',
  'help.stats_title': 'תובנות ארון',
  'help.planner_title': 'מתכנן לוקים',
  'help.dressing3d_title': 'מדידה בתלת-ממד',
  'help.suitcase_title': 'אריזת מזוודה',
  'help.market_title': 'זירת המסחר',
  'help.shopping_assistant_title': 'עוזר הקניות',
  'help.import_wardrobe_title': 'ייבוא מלתחה',
  'help.trend_scout_title': 'סייר הטרנדים',
  'help.experts_title': 'מומחים',
  'help.campaigns_help_title': 'קמפיינים',
  'help.tiers_title': 'מסלולי מנוי',
  'help.trouble_title': 'פתרון בעיות',
};

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key, opts) => {
      if (Object.prototype.hasOwnProperty.call(HE_STRINGS, key)) {
        return HE_STRINGS[key];
      }
      if (opts && Object.prototype.hasOwnProperty.call(opts, 'defaultValue')) {
        return opts.defaultValue || key;
      }
      return key;
    },
    i18n: {
      language: 'he',
      dir: () => 'rtl',
    },
  }),
}));

const HE_MARKDOWN = `# מדריך ראשי

## 1. תחילת העבודה

### ש: מה כדאי...?

| תכונה | המסלול החינמי |
| :--- | :--- |
| תכונות כלולות | ארון דיגיטלי (+ צילומי ארון) |

השלימו את הארון ב-5 ימים בקלות.
ודאו ש-DressApp מזהה את כל הפרטים.
מדדו אורך כף רגל). DressApp תציע מידות תואמות.
`;

describe('HelpMenu Hebrew RTL & BiDi isolation', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn(() =>
      Promise.resolve({
        ok: true,
        text: () => Promise.resolve(HE_MARKDOWN),
      }),
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('renders Layer 1 & Layer 2 with dir="rtl", flipped Learn more arrow, and clean BiDi <bdi> boundaries', async () => {
    const { container } = render(<HelpMenu initialTab="overview" onClose={() => {}} />);

    // Both Radix ScrollArea wrappers receive dir="rtl"
    const scrollAreas = screen.getAllByTestId('help-scroll-area');
    expect(scrollAreas).toHaveLength(2);
    scrollAreas.forEach((sa) => {
      expect(sa).toHaveAttribute('dir', 'rtl');
    });

    // Sidebar buttons receive dir="rtl"
    const sidebarButtons = container.querySelectorAll('nav button');
    expect(sidebarButtons.length).toBeGreaterThan(5);
    sidebarButtons.forEach((btn) => {
      expect(btn).toHaveAttribute('dir', 'rtl');
    });

    // Learn more button uses left arrow in RTL
    const learnMoreBtn = screen.getByRole('button', { name: /למידע נוסף/ });
    const arrowIcon = learnMoreBtn.querySelector('i');
    expect(arrowIcon).toHaveClass('fa-solid', 'fa-arrow-left');
    expect(arrowIcon).not.toHaveClass('fa-arrow-right');

    // Open Layer 2 markdown guide
    fireEvent.click(learnMoreBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /חזרה לתקציר/ })).toBeInTheDocument();
    });

    // Back to Summary button and wrapper have dir="rtl"
    const backBtn = screen.getByRole('button', { name: /חזרה לתקציר/ });
    expect(backBtn).toHaveAttribute('dir', 'rtl');
    expect(backBtn.parentElement).toHaveAttribute('dir', 'rtl');

    // Layer 2 headings have dir="rtl" and text-right
    const h1 = container.querySelector('h1');
    const h2 = container.querySelector('h2');
    const h3 = container.querySelector('h3');
    expect(h1).toHaveAttribute('dir', 'rtl');
    expect(h1).toHaveClass('text-right');
    expect(h2).toHaveAttribute('dir', 'rtl');
    expect(h2).toHaveClass('text-right');
    expect(h3).toHaveAttribute('dir', 'rtl');
    expect(h3).toHaveClass('text-right');
    expect(h2.textContent).toContain('תחילת העבודה');
    expect(h3.textContent).toContain('ש: מה כדאי...?');

    // Layer 2 table, th, td have dir="rtl"
    const table = container.querySelector('table');
    expect(table).toHaveAttribute('dir', 'rtl');
    container.querySelectorAll('th, td').forEach((cell) => {
      expect(cell).toHaveAttribute('dir', 'rtl');
    });

    // BiDi checks in Layer 2 paragraphs & table cells
    const paragraphs = Array.from(container.querySelectorAll('p'));

    const daysP = paragraphs.find((p) => p.textContent.includes('ב-5 ימים'));
    expect(daysP).toBeTruthy();
    expect(daysP.textContent).toContain('ב-5 ימים');
    const daysBdis = Array.from(daysP.querySelectorAll('bdi')).map((b) => b.textContent);
    expect(daysBdis).toContain('5');
    expect(daysBdis.some((txt) => txt.includes('ב-') || txt.includes('-5'))).toBe(false);

    const sheP = paragraphs.find((p) => p.textContent.includes('ש-DressApp'));
    expect(sheP).toBeTruthy();
    const sheBdis = Array.from(sheP.querySelectorAll('bdi')).map((b) => b.textContent);
    expect(sheBdis).toContain('DressApp');
    expect(sheBdis.some((txt) => txt.includes('ש-') || txt.includes('-DressApp'))).toBe(false);

    const footP = paragraphs.find((p) => p.textContent.includes('רגל). DressApp'));
    expect(footP).toBeTruthy();
    const footBdis = Array.from(footP.querySelectorAll('bdi')).map((b) => b.textContent);
    expect(footBdis).toContain('DressApp');
    expect(footBdis.some((txt) => txt.includes('רגל') || txt.includes(').'))).toBe(false);

    const plusCell = Array.from(container.querySelectorAll('td')).find((td) =>
      td.textContent.includes('(+ צילומי ארון)'),
    );
    expect(plusCell).toBeTruthy();
    const plusBdis = Array.from(plusCell.querySelectorAll('bdi')).map((b) => b.textContent);
    expect(plusBdis.some((txt) => txt.includes('+'))).toBe(false);
  });

  test('renders grouped section headers, canonical fluent topic order, and optgroups', () => {
    const { container } = render(<HelpMenu initialTab="overview" onClose={() => {}} />);

    const expectedGroups = [
      { id: 'getting-started', label: 'תחילת העבודה' },
      { id: 'your-closet', label: 'בניית הארון' },
      { id: 'styling-planning', label: 'סטיילינג ותכנון' },
      { id: 'shopping-community', label: 'קניות וקהילה' },
      { id: 'experts-plans', label: 'מומחים ומסלולים' },
      { id: 'guides-support', label: 'מדריכים ותמיכה' },
    ];

    const groupHeaders = Array.from(container.querySelectorAll('nav [data-help-group]'));
    expect(groupHeaders.map((el) => el.getAttribute('data-help-group'))).toEqual(
      expectedGroups.map((g) => g.id),
    );
    groupHeaders.forEach((el, idx) => {
      expect(el).toHaveAttribute('dir', 'rtl');
      expect(el).toHaveClass('text-right');
      expect(el.textContent).toBe(expectedGroups[idx].label);
    });

    const expectedTopics = [
      'overview',
      'prerequisites',
      'profile-matters',
      'adding-clothes',
      'import-wardrobe',
      'closet-page',
      'wardrobe-stats',
      'ai-stylist',
      'dress-up',
      '3d-dressing-room',
      'scheduler-push',
      'suitcase',
      'trend-scout',
      'shopping-assistant',
      'marketplace',
      'experts',
      'campaigns',
      'tiers',
      'best-practice',
      'qa',
      'troubleshooting',
    ];

    const topicButtons = Array.from(container.querySelectorAll('nav button[data-help-topic]'));
    expect(topicButtons.map((btn) => btn.getAttribute('data-help-topic'))).toEqual(expectedTopics);
    expect(expectedTopics.indexOf('profile-matters')).toBeLessThan(expectedTopics.indexOf('adding-clothes'));
    expect(expectedTopics.indexOf('import-wardrobe')).toBe(expectedTopics.indexOf('adding-clothes') + 1);
    expect(expectedTopics.slice(-3)).toEqual(['best-practice', 'qa', 'troubleshooting']);

    const optgroups = Array.from(container.querySelectorAll('select optgroup'));
    expect(optgroups.map((og) => og.getAttribute('label'))).toEqual(expectedGroups.map((g) => g.label));
  });
});
