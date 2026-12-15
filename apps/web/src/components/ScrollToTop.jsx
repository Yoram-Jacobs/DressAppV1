import { useState, useEffect, useCallback } from 'react';
import { ArrowUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

const SCROLL_SHOW_THRESHOLD = 250;

function isTargetActive(el) {
  return Boolean(el && el.isConnected && !el.closest('[hidden]'));
}

function getWindowScrollY() {
  if (typeof window === 'undefined') return 0;
  return (
    window.scrollY ||
    window.pageYOffset ||
    document.documentElement?.scrollTop ||
    document.body?.scrollTop ||
    0
  );
}

function smoothScrollElementToTop(el) {
  if (!el) return;
  if (typeof el.scrollTo === 'function') {
    el.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  } else {
    el.scrollTop = 0;
  }
}

/**
 * Global / container fast-scroll-to-top green circular FAB.
 * Tracks window/#main-content scroll as well as any active page scroll container
 * marked with `data-scroll-to-top-target="true"` (e.g. Stylist chat thread).
 */
export function ScrollToTop({
  scrollContainerRef,
  hasBottomTabs = true,
  resetKey,
  className,
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [liftForChat, setLiftForChat] = useState(false);

  const checkScroll = useCallback(() => {
    if (scrollContainerRef) {
      const top = scrollContainerRef.current?.scrollTop || 0;
      setVisible(top > SCROLL_SHOW_THRESHOLD);
      setLiftForChat(false);
      return;
    }

    const winY = getWindowScrollY();
    const mainEl = document.getElementById('main-content');
    const mainY = mainEl ? mainEl.scrollTop || 0 : 0;

    let targetMaxY = 0;
    let chatLiftActive = false;
    const targets = document.querySelectorAll('[data-scroll-to-top-target="true"]');
    for (const el of targets) {
      if (!isTargetActive(el)) continue;
      if (el.dataset.scrollToTopLift === 'chat') {
        chatLiftActive = true;
      }
      const st = el.scrollTop || 0;
      if (st > targetMaxY) targetMaxY = st;
    }

    setLiftForChat(chatLiftActive);
    setVisible(Math.max(winY, mainY, targetMaxY) > SCROLL_SHOW_THRESHOLD);
  }, [scrollContainerRef]);

  useEffect(() => {
    const explicitTarget = scrollContainerRef?.current;
    if (scrollContainerRef) {
      if (!explicitTarget) {
        setVisible(false);
        return undefined;
      }
      explicitTarget.addEventListener('scroll', checkScroll, { passive: true });
      checkScroll();
      return () => {
        explicitTarget.removeEventListener('scroll', checkScroll);
      };
    }

    window.addEventListener('scroll', checkScroll, { passive: true });
    document.addEventListener('scroll', checkScroll, { capture: true, passive: true });
    window.addEventListener('resize', checkScroll, { passive: true });
    checkScroll();

    return () => {
      window.removeEventListener('scroll', checkScroll);
      document.removeEventListener('scroll', checkScroll, { capture: true });
      window.removeEventListener('resize', checkScroll);
    };
  }, [scrollContainerRef, checkScroll]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(checkScroll);
    return () => window.cancelAnimationFrame(raf);
  }, [resetKey, checkScroll]);

  const handleScrollToTop = () => {
    if (scrollContainerRef?.current) {
      smoothScrollElementToTop(scrollContainerRef.current);
      return;
    }

    const targets = document.querySelectorAll('[data-scroll-to-top-target="true"]');
    for (const el of targets) {
      if (isTargetActive(el) && el.scrollTop > 0) {
        smoothScrollElementToTop(el);
      }
    }

    const mainEl = document.getElementById('main-content');
    if (mainEl && mainEl.scrollTop > 0) {
      smoothScrollElementToTop(mainEl);
    }

    if (getWindowScrollY() > 0 && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  };

  const bottomPositionClass = liftForChat
    ? 'bottom-[calc(13.25rem+env(safe-area-inset-bottom))] md:bottom-[9.5rem]'
    : hasBottomTabs
      ? 'bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-[50px]'
      : 'bottom-6 md:bottom-[50px]';

  return (
    <button
      id={scrollContainerRef ? undefined : 'backToTopBtn'}
      data-testid={scrollContainerRef ? 'scroll-to-top-container-btn' : 'back-to-top-btn'}
      type="button"
      onClick={handleScrollToTop}
      aria-label={t('common.scrollToTop', { defaultValue: 'Back to top' })}
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      className={cn(
        'fixed end-4 md:end-[30px] z-[45] flex h-11 w-11 md:h-12 md:w-12 cursor-pointer items-center justify-center rounded-full border-none bg-[var(--primary-color)] text-white shadow-[var(--shadow-medium)] transition-all duration-300 hover:bg-[var(--primary-hover)] hover:-translate-y-1 active:scale-95',
        bottomPositionClass,
        visible
          ? 'visible translate-y-0 opacity-100 pointer-events-auto'
          : 'invisible translate-y-[15px] opacity-0 pointer-events-none',
        className
      )}
    >
      <ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" />
    </button>
  );
}

export default ScrollToTop;
