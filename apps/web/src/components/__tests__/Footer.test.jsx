/* global describe, test, expect */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { Footer } from '../Footer';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 'u1' } }),
}));

jest.mock('@/components/BrandLogo', () => ({
  BrandLogo: () => <span data-testid="brand-logo">DressApp</span>,
}));

jest.mock('@/components/HelpMenu', () => () => null);

jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }) => (open ? <div>{children}</div> : null),
  DialogContent: ({ children }) => <div>{children}</div>,
}));

describe('Footer Contact Us link', () => {
  test('renders Contact Us mailto link to dev@dressapp.co instead of Account Settings', () => {
    render(<Footer />);
    const link = screen.getByTestId('footer-contact-us');
    expect(link).toHaveAttribute('href', 'mailto:dev@dressapp.co');
    expect(link).toHaveTextContent('Contact Us');
    expect(screen.queryByText('Account Settings')).not.toBeInTheDocument();
  });

  test('defines footer.contactUs across all 13 locales in packages/i18n and apps/web', () => {
    const langs = ['ar', 'de', 'en', 'es', 'fr', 'he', 'hi', 'it', 'ja', 'nl', 'pt', 'ru', 'zh'];
    const roots = [
      path.resolve(__dirname, '../../../../../packages/i18n/locales'),
      path.resolve(__dirname, '../../locales'),
    ];
    for (const root of roots) {
      for (const lang of langs) {
        const data = JSON.parse(fs.readFileSync(path.join(root, `${lang}.json`), 'utf8'));
        expect(typeof data.footer?.contactUs).toBe('string');
        expect(data.footer.contactUs.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
