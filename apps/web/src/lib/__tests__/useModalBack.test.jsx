import React from 'react';
import { render, act } from '@testing-library/react';
import { useModalBack, __resetModalBackStateForTests } from '@/lib/useModalBack';

function TwoModalsHarness({ openA, openB, onCloseA, onCloseB }) {
  useModalBack(openA, onCloseA);
  useModalBack(openB, onCloseB);
  return null;
}

describe('useModalBack LIFO history stack', () => {
  beforeEach(() => {
    __resetModalBackStateForTests();
    window.history.replaceState(null, '', '/');
  });

  test('transitioning from Modal A to Modal B ignores A programmatic history.back()', () => {
    const onCloseA = jest.fn();
    const onCloseB = jest.fn();
    const origBack = window.history.back.bind(window.history);
    const backSpy = jest.spyOn(window.history, 'back').mockImplementation(() => {
      // Simulate async browser popstate firing after Modal B mounts
      origBack();
    });

    const { rerender } = render(
      <TwoModalsHarness openA={true} openB={false} onCloseA={onCloseA} onCloseB={onCloseB} />
    );

    expect(window.history.state?.modalOpen).toBe(true);

    act(() => {
      rerender(
        <TwoModalsHarness openA={false} openB={true} onCloseA={onCloseA} onCloseB={onCloseB} />
      );
    });

    // Fire synthetic popstate from A's programmatic history.back()
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });

    expect(onCloseB).not.toHaveBeenCalled();
    expect(onCloseA).not.toHaveBeenCalled();
    backSpy.mockRestore();
  });

  test('browser Back closes only top modal (B) first, then underlying modal (A)', () => {
    const onCloseA = jest.fn();
    const onCloseB = jest.fn();

    render(
      <TwoModalsHarness openA={true} openB={true} onCloseA={onCloseA} onCloseB={onCloseB} />
    );

    const stateB = window.history.state;
    expect(stateB?.modalOpen).toBe(true);

    // First Back pops Modal B -> returns to Modal A's state
    act(() => {
      window.history.replaceState({ modalOpen: true, modalId: stateB.modalId - 1 }, '');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });

    expect(onCloseB).toHaveBeenCalledTimes(1);
    expect(onCloseA).not.toHaveBeenCalled();

    // Second Back pops Modal A -> returns to base state
    act(() => {
      window.history.replaceState(null, '');
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });

    expect(onCloseA).toHaveBeenCalledTimes(1);
  });
});
