/* global describe, test, expect, beforeEach, afterEach */
import '@testing-library/jest-dom';
import { render, fireEvent, act } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { ScrollToTop } from '../ScrollToTop';

jest.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({
    t: (key, options) => (options && options.defaultValue) || key,
    i18n: { language: 'en' },
  }),
}));

describe('ScrollToTop fast-scroll-up green button', () => {
  let originalScrollY;
  let originalScrollTo;

  beforeEach(() => {
    originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    originalScrollTo = window.scrollTo;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 0,
    });
    window.scrollTo = jest.fn();
  });

  afterEach(() => {
    if (originalScrollY) {
      Object.defineProperty(window, 'scrollY', originalScrollY);
    } else {
      delete window.scrollY;
    }
    window.scrollTo = originalScrollTo;
    document.body.innerHTML = '';
  });

  test('stays visible on mobile viewports (no max-[480px]:hidden), clears BottomTabs, and smooth-scrolls window to top', () => {
    const { getByTestId } = render(<ScrollToTop hasBottomTabs={true} />);
    const btn = getByTestId('back-to-top-btn');

    expect(btn).toHaveAttribute('id', 'backToTopBtn');
    expect(btn.className).not.toContain('max-[480px]:hidden');
    expect(btn.className).toContain('bg-[var(--primary-color)]');
    expect(btn.className).toContain('bottom-[calc(5.25rem+env(safe-area-inset-bottom))]');
    expect(btn.className).toContain('invisible');

    act(() => {
      window.scrollY = 320;
      fireEvent.scroll(window);
    });

    expect(btn.className).toContain('visible');
    expect(btn.className).toContain('opacity-100');
    expect(btn).toHaveAttribute('aria-hidden', 'false');

    fireEvent.click(btn);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'smooth' });
  });

  test('supports layouts without BottomTabs (PublicLegalLayout / Onboarding)', () => {
    const { getByTestId } = render(<ScrollToTop hasBottomTabs={false} />);
    const btn = getByTestId('back-to-top-btn');

    expect(btn.className).toContain('bottom-6');
    expect(btn.className).not.toContain('bottom-[calc(5.25rem+env(safe-area-inset-bottom))]');
  });

  test('tracks marked nested scroll containers like Stylist chat thread, lifts above composer, and scrolls them to top', () => {
    const chatThread = document.createElement('div');
    chatThread.setAttribute('data-scroll-to-top-target', 'true');
    chatThread.setAttribute('data-scroll-to-top-lift', 'chat');
    chatThread.scrollTop = 0;
    chatThread.scrollTo = jest.fn();
    document.body.appendChild(chatThread);

    const { getByTestId } = render(<ScrollToTop hasBottomTabs={true} />);
    const btn = getByTestId('back-to-top-btn');

    expect(btn.className).toContain('bottom-[calc(13.25rem+env(safe-area-inset-bottom))]');
    expect(btn.className).toContain('invisible');

    act(() => {
      chatThread.scrollTop = 420;
      fireEvent.scroll(chatThread);
    });

    expect(btn.className).toContain('visible');
    fireEvent.click(btn);
    expect(chatThread.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'smooth' });
  });

  test('AppLayout, PublicLegalLayout, and Onboarding render ScrollToTop without mobile hiding', () => {
    const srcRoot = path.resolve(__dirname, '../..');
    const appLayout = fs.readFileSync(path.join(srcRoot, 'components/AppLayout.jsx'), 'utf8');
    const legalLayout = fs.readFileSync(path.join(srcRoot, 'components/PublicLegalLayout.jsx'), 'utf8');
    const onboarding = fs.readFileSync(path.join(srcRoot, 'pages/Onboarding.jsx'), 'utf8');

    expect(appLayout).toContain('<ScrollToTop');
    expect(appLayout).not.toContain('max-[480px]:hidden');
    expect(legalLayout).toContain('<ScrollToTop');
    expect(onboarding).toContain('<ScrollToTop');
  });
});
