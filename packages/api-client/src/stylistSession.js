/**
 * Headless Stylist Session store & helpers for DressApp Web and Mobile (ADR-0022).
 *
 * Zero React, DOM, or React Native dependencies so session caching,
 * in-flight deduplication, optimistic rollback, fallback detection, and
 * HTTP 402 quota classification share one tested implementation.
 */

export const DEFAULT_FRESH_MS = 5 * 60 * 1000;

/**
 * Detect canned backend fallback replies across English, Hebrew, and Arabic.
 * Fixes the mixed Hebrew/Arabic typo previously in Mobile StylistChatView.
 * @param {string | null | undefined} rawText
 * @returns {boolean}
 */
export function isFallbackStylistReply(rawText) {
  const text = String(rawText || '');
  if (!text) return false;
  const lower = text.toLowerCase();
  return (
    lower.includes('trouble putting that recommendation together') ||
    lower.includes('rephrasing') ||
    text.includes('התקשיתי בהרכבת ההמלצה') ||
    text.includes('مشكلة في إعداد التوصية')
  );
}

/**
 * Classify a Stylist API error into quota (402) vs generic failure.
 * @param {any} err
 * @returns {{ isQuotaExceeded: boolean, status: number | null, detail: string }}
 */
export function classifyStylistError(err) {
  const status = err?.response?.status ?? err?.status ?? null;
  const rawDetail = err?.response?.data?.detail ?? err?.detail;
  const detail =
    typeof rawDetail === 'string'
      ? rawDetail
      : (rawDetail && typeof rawDetail === 'object' ? (rawDetail.message || rawDetail.code || '') : (err?.message || ''));
  const code = typeof rawDetail === 'object' && rawDetail ? String(rawDetail.code || '') : '';
  const isQuotaExceeded =
    status === 402 ||
    code === 'insufficient_credits' ||
    code === 'quota_exceeded' ||
    /insufficient credits|quota exceeded|payment required/i.test(String(detail));
  return { isQuotaExceeded, status, detail: String(detail || '') };
}

/**
 * Normalize raw `/api/v1/stylist/history` messages into UI state shape.
 * @param {any[]} messages
 * @returns {any[]}
 */
export function hydrateStylistHistoryMessages(messages) {
  return (Array.isArray(messages) ? messages : []).map((m) => ({
    id: m.id,
    role: m.role,
    transcript: m.transcript,
    payload: m.assistant_payload,
    outfit_canvas: m.assistant_payload?.outfit_canvas || null,
  }));
}

/**
 * Create a headless Stylist session store backed by an injected API adapter.
 * @param {{ api: { stylistSessions: Function, stylistHistory: Function }, freshMs?: number }} options
 */
export function createStylistSessionStore({ api, freshMs = DEFAULT_FRESH_MS }) {
  let _state = {
    sessions: [],
    activeSessionId: null,
    messagesBySession: {},
    lastSync: 0,
    loading: false,
    error: null,
  };

  let _inflightPrewarm = null;
  const _inflightMessages = new Map();
  const _listeners = new Set();

  function _notify() {
    _listeners.forEach((fn) => {
      try { fn(); } catch { /* ignore */ }
    });
  }

  function _set(patch) {
    _state = { ..._state, ...patch };
    _notify();
  }

  const store = {
    getSnapshot() {
      return _state;
    },

    subscribe(fn) {
      _listeners.add(fn);
      return () => _listeners.delete(fn);
    },

    async prewarm({ force = false } = {}) {
      if (!force && _state.sessions.length > 0 && Date.now() - _state.lastSync < freshMs) {
        return _state;
      }
      if (!force && _inflightPrewarm) {
        return _inflightPrewarm;
      }

      _inflightPrewarm = (async () => {
        _set({ loading: true, error: null });
        try {
          const { sessions } = await api.stylistSessions();
          let rows = sessions || [];
          let activeId = _state.activeSessionId;

          if (rows.length === 0) {
            try {
              const h = await api.stylistHistory(null, 200);
              if (h?.session) {
                rows = [h.session];
                activeId = h.session_id || h.session.id;
                const hydrated = hydrateStylistHistoryMessages(h.messages);
                _set({
                  messagesBySession: {
                    ..._state.messagesBySession,
                    [activeId]: hydrated,
                  },
                });
              }
            } catch {
              /* fallback best-effort */
            }
          }

          if (rows.length > 0 && (!activeId || !rows.some((s) => s.id === activeId))) {
            activeId = rows[0].id;
          }
          _set({
            sessions: rows,
            activeSessionId: activeId,
            lastSync: Date.now(),
          });

          if (activeId && !_state.messagesBySession[activeId]) {
            await store.loadMessages(activeId);
          }
          return _state;
        } catch (err) {
          _set({ error: err });
          return _state;
        } finally {
          _set({ loading: false });
          _inflightPrewarm = null;
        }
      })();

      return _inflightPrewarm;
    },

    async loadMessages(sessionId, { force = false } = {}) {
      if (!sessionId) return [];
      if (!force && _state.messagesBySession[sessionId]?.length > 0) {
        return _state.messagesBySession[sessionId];
      }
      if (!force && _inflightMessages.has(sessionId)) {
        return _inflightMessages.get(sessionId);
      }

      const inflight = (async () => {
        try {
          const h = await api.stylistHistory(sessionId, 200);
          const hydrated = hydrateStylistHistoryMessages(h.messages);
          _set({
            messagesBySession: {
              ..._state.messagesBySession,
              [sessionId]: hydrated,
            },
          });
          return hydrated;
        } catch {
          return _state.messagesBySession[sessionId] || [];
        } finally {
          _inflightMessages.delete(sessionId);
        }
      })();

      _inflightMessages.set(sessionId, inflight);
      return inflight;
    },

    setActiveSession(sessionId) {
      if (_state.activeSessionId === sessionId) return;
      _set({ activeSessionId: sessionId });
      if (sessionId && !_state.messagesBySession[sessionId]) {
        store.loadMessages(sessionId).catch(() => {});
      }
    },

    addMessage(sessionId, message) {
      if (!sessionId) return;
      const existing = _state.messagesBySession[sessionId] || [];
      _set({
        messagesBySession: {
          ..._state.messagesBySession,
          [sessionId]: [...existing, message],
        },
      });
    },

    replaceMessage(sessionId, tempId, replacement) {
      if (!sessionId) return;
      const existing = _state.messagesBySession[sessionId] || [];
      _set({
        messagesBySession: {
          ..._state.messagesBySession,
          [sessionId]: existing.map((m) => (m?.id === tempId ? replacement : m)),
        },
      });
    },

    rollbackMessage(sessionId, tempId) {
      if (!sessionId) return;
      const existing = _state.messagesBySession[sessionId] || [];
      _set({
        messagesBySession: {
          ..._state.messagesBySession,
          [sessionId]: existing.filter((m) => m?.id !== tempId),
        },
      });
    },

    setMessages(sessionId, messages) {
      if (!sessionId) return;
      _set({
        messagesBySession: {
          ..._state.messagesBySession,
          [sessionId]: messages,
        },
      });
    },

    setSessions(sessions) {
      _set({ sessions });
    },

    reset() {
      _state = {
        sessions: [],
        activeSessionId: null,
        messagesBySession: {},
        lastSync: 0,
        loading: false,
        error: null,
      };
      _inflightPrewarm = null;
      _inflightMessages.clear();
      _notify();
    },
  };

  return store;
}
