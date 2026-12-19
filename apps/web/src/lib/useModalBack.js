import { useEffect, useRef } from 'react';

let nextModalId = 1;
const activeModalStack = [];
let pendingProgrammaticPops = 0;

/**
 * Custom hook to close a modal when the mobile back button is pressed.
 * Uses an ID-scoped LIFO stack and tracks programmatic history.back() calls
 * so closing one modal while opening another never closes the newly opened modal.
 *
 * @param {boolean} isOpen - Whether the modal is currently open
 * @param {function} onClose - Function to call when the back button is pressed
 */
export function useModalBack(isOpen, onClose) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const myId = nextModalId++;
    activeModalStack.push(myId);

    // Track whether this specific modal instance successfully pushed a history state
    let isPushed = true;
    try {
      window.history.pushState({ modalOpen: true, modalId: myId }, '');
    } catch {
      isPushed = false;
    }

    const handlePopState = (event) => {
      if (pendingProgrammaticPops > 0) {
        pendingProgrammaticPops -= 1;
        return;
      }

      const topId = activeModalStack[activeModalStack.length - 1];
      const currentStateId =
        event && 'state' in event ? event.state?.modalId : window.history.state?.modalId;
      if (topId !== myId || currentStateId === myId) {
        return;
      }

      // The browser popped this modal's history entry via Back navigation
      isPushed = false;
      const idx = activeModalStack.lastIndexOf(myId);
      if (idx !== -1) activeModalStack.splice(idx, 1);
      onCloseRef.current?.();
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      const idx = activeModalStack.lastIndexOf(myId);
      if (idx !== -1) activeModalStack.splice(idx, 1);

      // If closed programmatically or unmounted while still on our pushed state, pop it manually
      if (isPushed) {
        isPushed = false;
        if (window.history.state && window.history.state.modalId === myId) {
          pendingProgrammaticPops += 1;
          // Auto-clear on next tick in case a test/mocked history.back() never dispatches popstate
          setTimeout(() => {
            if (pendingProgrammaticPops > 0) pendingProgrammaticPops -= 1;
          }, 50);
          try {
            window.history.back();
          } catch {
            pendingProgrammaticPops = Math.max(0, pendingProgrammaticPops - 1);
          }
        }
      }
    };
  }, [isOpen]);
}

/** @internal Exposed for unit tests only. */
export function __resetModalBackStateForTests() {
  nextModalId = 1;
  activeModalStack.length = 0;
  pendingProgrammaticPops = 0;
}
