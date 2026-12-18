/* global describe, test, expect, beforeEach */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import {
  formatUserCountry,
  formatUserLanguage,
  formatUserGender,
} from '@/lib/adminUserFormatters';
import { UsersSection } from '../Admin';

const mockAdminState = {
  users: [],
  usersTotal: 0,
  usersQuery: '',
};

jest.mock('react-router-dom', () => ({
  Navigate: () => null,
  Link: ({ children, ...props }) => <a {...props}>{children}</a>,
}));

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children, ...props }) => <div {...props}>{children}</div>,
  DialogTitle: ({ children }) => <div>{children}</div>,
  DialogDescription: ({ children }) => <div>{children}</div>,
  DialogHeader: ({ children }) => <div>{children}</div>,
  DialogFooter: ({ children }) => <div>{children}</div>,
}));

jest.mock('@/components/ui/tabs', () => ({
  Tabs: ({ children }) => <div>{children}</div>,
  TabsList: ({ children }) => <div>{children}</div>,
  TabsTrigger: ({ children }) => <button type="button">{children}</button>,
  TabsContent: ({ children }) => <div>{children}</div>,
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }) => <button type="button" {...props}>{children}</button>,
}));

jest.mock('@/components/ExploreBackButton', () => ({
  ExploreBackButton: () => null,
}));

jest.mock('@/lib/i18n', () => ({
  SUPPORTED_LANGUAGES: [
    { code: 'en', nativeName: 'English', englishName: 'English', dir: 'ltr' },
    { code: 'he', nativeName: 'עברית', englishName: 'Hebrew', dir: 'rtl' },
    { code: 'fr', nativeName: 'Français', englishName: 'French', dir: 'ltr' },
  ],
  RTL_LANGUAGES: new Set(['he', 'ar']),
  isRtl: (c) => c === 'he' || c === 'ar',
  default: { language: 'en' },
}));

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('@/lib/adminStore', () => ({
  useAdminStore: () => mockAdminState,
  adminStore: {
    loadUsers: jest.fn(() => Promise.resolve({ items: [], total: 0 })),
  },
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 'admin-1', roles: ['admin'] } }),
}));

jest.mock('../../assets/img/inner6.webp', () => 'banner.webp');

describe('Admin user demographic columns', () => {
  beforeEach(() => {
    mockAdminState.users = [];
    mockAdminState.usersTotal = 0;
  });

  test('formatUserCountry resolves codes, nested addresses, and empty values', () => {
    expect(formatUserCountry({ country: 'IL' }, 'en')).toContain('Israel');
    expect(formatUserCountry({ address: { country: 'United States' } }, 'en')).toContain('United States');
    expect(formatUserCountry({ home_location: { country: 'FR' } }, 'en')).toContain('France');
    expect(formatUserCountry({}, 'en')).toBe('—');
  });

  test('formatUserLanguage formats known language codes and locales', () => {
    expect(formatUserLanguage({ language: 'he' })).toBe('עברית (HE)');
    expect(formatUserLanguage({ preferred_language: 'fr' })).toBe('Français (FR)');
    expect(formatUserLanguage({ locale: 'en-US' })).toBe('English (EN)');
    expect(formatUserLanguage({})).toBe('—');
  });

  test('formatUserGender formats male, female, and empty values', () => {
    const t = (_k, opts) => opts?.defaultValue || _k;
    expect(formatUserGender({ gender: 'male' }, t)).toBe('Male');
    expect(formatUserGender({ sex: 'female' }, t)).toBe('Female');
    expect(formatUserGender({}, t)).toBe('—');
  });

  test('UsersSection renders Country, Language, and Gender headers and user cells', () => {
    mockAdminState.users = [
      {
        id: 'u-1',
        email: 'dana@dressapp.co',
        display_name: 'Dana',
        country: 'IL',
        preferred_language: 'he',
        sex: 'female',
        roles: ['user'],
      },
      {
        id: 'u-2',
        email: 'alex@dressapp.co',
        display_name: 'Alex',
        home_location: { country: 'US' },
        locale: 'en-US',
        gender: 'male',
        roles: ['user'],
      },
      {
        id: 'u-3',
        email: 'empty@dressapp.co',
        display_name: 'NoMeta',
        roles: ['user'],
      },
    ];
    mockAdminState.usersTotal = 3;

    render(<UsersSection />);

    expect(screen.getByTestId('admin-users-col-country')).toHaveTextContent('Country');
    expect(screen.getByTestId('admin-users-col-language')).toHaveTextContent('Language');
    expect(screen.getByTestId('admin-users-col-gender')).toHaveTextContent('Gender');

    const countries = screen.getAllByTestId('admin-users-cell-country');
    const languages = screen.getAllByTestId('admin-users-cell-language');
    const genders = screen.getAllByTestId('admin-users-cell-gender');

    expect(countries[0]).toHaveTextContent('Israel');
    expect(countries[1]).toHaveTextContent('United States');
    expect(countries[2]).toHaveTextContent('—');

    expect(languages[0]).toHaveTextContent('עברית (HE)');
    expect(languages[1]).toHaveTextContent('English (EN)');
    expect(languages[2]).toHaveTextContent('—');

    expect(genders[0]).toHaveTextContent('Female');
    expect(genders[1]).toHaveTextContent('Male');
    expect(genders[2]).toHaveTextContent('—');
  });
});
