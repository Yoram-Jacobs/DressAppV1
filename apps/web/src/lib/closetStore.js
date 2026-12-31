/**
 * closetStore.js — singleton in-memory store for the user's closet.
 *
 * Goals
 *   1. **Eager load**: as soon as the user is authenticated (App boot),
 *      we kick off ONE network round-trip and stash the full closet.
 *      By the time the user taps "Closet" the data is already there.
 *   2. **Sticky on navigation**: returning to /closet does NOT trigger
 *      a full refetch. The page paints from the store immediately and
 *      runs an *incremental* sync (`?updated_after=<lastSync>`) in the
 *      background to pick up anything that changed elsewhere.
 *   3. **Mutation-aware**: when AddItem creates a card, ItemDetail
 *      edits a field, or Closet deletes selected items, those mutations
 *      patch the store directly so the UI reflects them without
 *      another round-trip.
 *
 * Implementation choice: a tiny pub/sub module (no Redux / Zustand).
 * The closet page subscribes via ``useClosetStore`` (a thin
 * ``useSyncExternalStore`` hook) and gets a stable snapshot on each
 * render. This keeps bundle size & cognitive overhead minimal — the
 * state is naturally global because there's exactly one logged-in
 * user and exactly one closet at a time.
 */

import { api } from '@/lib/api';
import { setItem, getItem, waitForIdb } from './idb';

// Treat the store as fresh for this many ms after the last full
// fetch. Within that window /closet revisits don't trigger any
// network at all. Long enough that quick "tap closet → tap home → tap
// closet" loops feel instant; short enough that a multi-tab user gets
// reasonably current data.
const FRESH_MS = 5 * 60 * 1000; // 5 minutes

// Skip incremental syncs that fire too quickly (e.g. focus-blur-focus
// in 1 second). Avoids hammering the backend on iOS Safari where the
// page receives a focus event every time the address bar collapses.
const MIN_INCREMENTAL_SYNC_INTERVAL_MS = 30 * 1000;

// Phase Z2.3 — minimum gap between two consecutive ``repairHashes``
// passes. The repair is idempotent (a second pass right after a
// successful one reports every row as ``unchanged``), but it still
// streams the full closet through PIL on the server. 6 h is enough
// We hold the canonical snapshot in a single mutable variable but
// **never** mutate the object's properties in place. Every state
// transition replaces ``_state`` with a fresh object reference so
// ``useSyncExternalStore`` consumers (which compare snapshots via
// ``Object.is``) see the change and re-render. Mutators below all
// go through ``_set`` for this reason.
const LOCAL_STORAGE_KEY = 'dressapp_closet_store_state';

const _defaultState = {
  items: [],          // canonical list, sorted by created_at desc
  total: 0,
  lastFullSync: 0,    // epoch ms of the last full /closet fetch
  lastIncSync: 0,     // epoch ms of the last incremental sync
  loading: false,
  isLoaded: false,    // true once IndexedDB cache or network prewarm has resolved
  error: null,
  // Phase Z4 — optimistic "Save all" support. ``lastSaveFailures``
  // is a transient list of save-failure descriptors produced when
  // an optimistic upload to the closet couldn't be persisted on the
  // server. The Closet page reads this and renders a one-shot
  // warning dialog with the failed items' thumbnails + filenames so
  // the user knows exactly what didn't make it (instead of silently
  // disappearing from the optimistic view). Cleared by
  // ``dismissSaveFailures`` once the user acknowledges the dialog.
  lastSaveFailures: [],
  // Phase Z2.3 — live progress snapshot for the streaming
  // ``/closet/repair-hashes`` pass. Subscribers (e.g. the Closet
  // header chip) re-render as fields tick. ``running`` flips to
  // true the instant we POST; everything else fills in from the
  // NDJSON stream. When ``running`` returns to false, ``lastRunAt``
  // holds the epoch-ms timestamp of the most recent completion —
  // used by the auto-trigger to throttle re-runs.
  repairProgress: {
    running: false,
    scanned: 0,
    total: 0,
    repaired: 0,
    cleared: 0,
    failed: 0,
    lastRunAt: 0,
    lastError: null,
  },
  // Phase Z2.6 — same shape as ``repairProgress``, but for the
  // streaming ``/closet/repair-thumbnails`` pass. Kept as a
  // separate snapshot so the two repair flows can run sequentially
  // (typically: hashes first, then thumbnails, both auto-triggered
  // after the first prewarm of the session) without their progress
  // chips contending for the same state.
  thumbProgress: {
    running: false,
    scanned: 0,
    total: 0,
    regenerated: 0,
    failed: 0,
    lastRunAt: 0,
    lastError: null,
  },
};

function loadState() {
  if (typeof window === 'undefined') return { ..._defaultState };
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ..._defaultState,
        ...parsed,
        loading: false,
        error: null,
        repairProgress: {
          ..._defaultState.repairProgress,
          ...(parsed.repairProgress || {}),
          running: false,
        },
        thumbProgress: {
          ..._defaultState.thumbProgress,
          ...(parsed.thumbProgress || {}),
          running: false,
        }
      };
    }
  } catch (e) {
    console.error('Failed to load closet state from localStorage', e);
  }
  return { ..._defaultState };
}

function saveState(state, { persistItems = false, clearItems = false } = {}) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({
      total: state.total,
      lastFullSync: state.lastFullSync,
      lastIncSync: state.lastIncSync,
      lastSaveFailures: state.lastSaveFailures,
      repairProgress: {
        ...state.repairProgress,
        running: false
      },
      thumbProgress: {
        ...state.thumbProgress,
        running: false
      }
    }));
  } catch (e) {
    console.error('Failed to save closet state to localStorage', e);
  }
  
  if (persistItems && state.items && state.items.length > 0) {
    setItem('closet_items', state.items.filter(Boolean)).catch(e => console.error('Failed to save items to IndexedDB', e));
  } else if (clearItems && state.items && state.items.length === 0) {
    // Only clear IndexedDB on an explicit reset or confirmed empty server sync.
    setItem('closet_items', []).catch(e => console.error('Failed to clear items from IndexedDB', e));
  }
}

let _state = loadState();
let _networkSynced = false;

let _idbPromise = typeof window !== 'undefined' ? getItem('closet_items').then(items => {
  if (items && items.length > 0 && _state.items.length === 0 && !_networkSynced) {
    _state = { ..._state, items: items.filter(Boolean), isLoaded: true };
    _notify();
  }
}).catch(e => {
  console.error('Failed to load items from IndexedDB', e);
}) : Promise.resolve();

const _listeners = new Set();
const _deletedIds = new Set();

function _notify() {
  _listeners.forEach((fn) => {
    try { fn(); } catch { /* ignore */ }
  });
}

/**
 * Replace ``_state`` with a shallow-merged copy and notify
 * subscribers. Always supply the *complete* delta you want to apply
 * — partial keys merge into the previous snapshot.
 */
function _set(patch) {
  const hasItems = Object.prototype.hasOwnProperty.call(patch, 'items');
  const nextItems = hasItems ? patch.items : _state.items;
  const clearItems = hasItems
    && Array.isArray(nextItems)
    && nextItems.length === 0
    && (_state.items.length > 0 || patch.isLoaded === true || patch.lastFullSync === 0);
  _state = { ..._state, ...patch };
  saveState(_state, { persistItems: hasItems && nextItems?.length > 0, clearItems });
  _notify();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === LOCAL_STORAGE_KEY) {
      try {
        if (event.newValue === null) {
          _state = { ..._defaultState };
        } else {
          const parsed = JSON.parse(event.newValue);
          _state = {
            ..._state,
            ...parsed,
            loading: _state.loading,
            error: _state.error,
            repairProgress: {
              ..._state.repairProgress,
              ...(parsed.repairProgress || {}),
              running: _state.repairProgress.running,
            },
            thumbProgress: {
              ..._state.thumbProgress,
              ...(parsed.thumbProgress || {}),
              running: _state.thumbProgress.running,
            }
          };
        }
        _notify();
      } catch {
        // ignore
      }
    }
  });
}

function _byCreatedDesc(a, b) {
  const ax = a?.created_at || '';
  const bx = b?.created_at || '';
  return ax < bx ? 1 : ax > bx ? -1 : 0;
}

// ----- Public API -----

export const closetStore = {
  /** Whole snapshot (used by useSyncExternalStore). */
  getSnapshot() {
    return _state;
  },

  /**
   * Lean items-only selector for useSyncExternalStore.
   *
   * Returns ``_state.items`` directly — the same array reference that
   * ``_set`` replaces on every mutation. Because ``Object.is`` on two
   * identical array references returns ``true``, consumers subscribed
   * through this snapshot only re-render when the item list actually
   * changes (add, remove, upsert). Loading spinners, repair-progress
   * ticks, and error flags do not trigger a re-render.
   *
   * Cross-tab sync works automatically: the ``storage`` event handler
   * above replaces ``_state`` with a new object that also carries a
   * new ``items`` array reference, so ``_notify`` fires and every tab's
   * ``useSyncExternalStore`` subscriber sees the update.
   */
  getItemsSnapshot() {
    return _state.items;
  },

  subscribe(fn) {
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  },

  /**
   * Eager full-fetch. Called from App.jsx right after the user signs
   * in / refreshes a logged-in session. Idempotent — safe to call any
   * number of times; it won't fetch again within the FRESH_MS window.
   */
  async prewarm({ force = false } = {}) {
    await waitForIdb(_idbPromise);
    if (!force && _state.loading) return _state.items;
    if (!force && _state.lastFullSync && Date.now() - _state.lastFullSync < FRESH_MS) {
      if (_state.items && _state.items.length > 0) {
        return _state.items;
      }
    }
    _set({ loading: true, error: null });
    try {
      const res = await api.listCloset({ limit: 2000 });
      const next = (res.items || []).filter(Boolean).filter((it) => !_deletedIds.has(it.id)).sort(_byCreatedDesc);
      const now = Date.now();
      _networkSynced = true;
      _set({
        items: next,
        total: res.total || next.length,
        lastFullSync: now,
        lastIncSync: now,
        isLoaded: true,
      });

      return next;
    } catch (err) {
      _set({ error: err, isLoaded: true });
      throw err;
    } finally {
      _set({ loading: false });
    }
  },

  /**
   * Incremental sync. Fetches only items whose ``updated_at`` is later
   * than our last sync, plus an ids-only call to detect deletions.
   * Designed to be called on focus/visibility events from the Closet
   * page — keeps the snapshot fresh without re-shipping multi-MB
   * thumbnails.
   *
   * Returns the number of items added/updated.
   */
  async incrementalSync({ force = false } = {}) {
    if (!_state.lastFullSync || _state.items.length === 0) {
      // Never fully populated — incremental makes no sense yet.
      return this.prewarm();
    }
    if (!force && Date.now() - _state.lastIncSync < MIN_INCREMENTAL_SYNC_INTERVAL_MS) {
      return 0;
    }
    const since = new Date(_state.lastIncSync).toISOString();
    try {
      // Run both in parallel — diffs (with thumbnails) + the
      // currently-existing IDs (cheap, used to detect deletions).
      const [diffRes, idsRes] = await Promise.all([
        api.listCloset({ limit: 2000, updated_after: since }),
        api.listCloset({ limit: 2000, ids_only: 1 }),
      ]);

      const changedItems = diffRes?.items || [];
      const liveIds = new Set(idsRes?.ids || []);

      // Build the next items list off the current snapshot. We avoid
      // mutating _state until we have the final shape, then publish
      // it in a single _set() call.
      let nextItems = _state.items.filter(Boolean);
      let mutations = 0;
      if (changedItems.length) {
        const byId = new Map(nextItems.map((it) => [it.id, it]));
        for (const it of changedItems) {
          if (!it) continue;
          const prev = byId.get(it.id) || {};
          const merged = { ...prev, ...it };
          
          const flipsToReady = it.clean_image_status === 'ready' && prev.clean_image_status !== 'ready';
          const gainedCleanImage = typeof it.clean_image_url === 'string' && it.clean_image_url && it.clean_image_url !== prev.clean_image_url;
          const gainedReconstruction = typeof it.reconstructed_image_url === 'string' && it.reconstructed_image_url && it.reconstructed_image_url !== prev.reconstructed_image_url;
          const changedPreferredView = it.preferred_image_view && it.preferred_image_view !== prev.preferred_image_view;
          
          if (changedPreferredView) {
            merged.thumbnail_data_url = null;
          } else if (!it.thumbnail_data_url && prev.thumbnail_data_url) {
            const invalidating = flipsToReady || gainedCleanImage || gainedReconstruction;
            if (!invalidating) {
              merged.thumbnail_data_url = prev.thumbnail_data_url;
            } else {
              merged.thumbnail_data_url = null;
            }
          }
          
          byId.set(it.id, merged);
        }
        nextItems = Array.from(byId.values()).sort(_byCreatedDesc);
        mutations += changedItems.length;
      }
      const beforeCount = nextItems.length;
      nextItems = nextItems.filter(Boolean).filter((it) => (typeof it.id === 'string' && it.id.startsWith('temp-')) || (liveIds.has(it.id) && !_deletedIds.has(it.id)));
      const removed = beforeCount - nextItems.length;
      mutations += removed;

      _set({
        items: mutations ? nextItems : _state.items,
        total: idsRes?.total || nextItems.length,
        lastIncSync: Date.now(),
      });
      return mutations;
    } catch (err) {
      // Soft-fail — keep the cached view rather than wiping it.
      // Logging at info level so it's visible in dev without being
      // noisy in prod.
      // eslint-disable-next-line no-console
      console.info('closet incremental sync failed', err?.message || err);
      return 0;
    }
  },
  /** Optimistic upsert. Used after a successful create/update. */
  upsert(item) {
    if (!item || !item.id) return;
    _deletedIds.delete(item.id);
    const items = (_state.items || []).filter(Boolean);
    const idx = items.findIndex((it) => it.id === item.id);
    let nextItems;
    let nextTotal = _state.total;
    if (idx >= 0) {
      // Patch M20 (May 2026) — Defensive thumbnail invalidation on
      // Phase O.6 background-matte completion.
      const prev = items[idx];
      const flipsToReady =
        item.clean_image_status === 'ready'
        && prev.clean_image_status !== 'ready';
      const gainedCleanImage =
        typeof item.clean_image_url === 'string'
        && item.clean_image_url
        && item.clean_image_url !== prev.clean_image_url;
      const gainedReconstruction =
        typeof item.reconstructed_image_url === 'string'
        && item.reconstructed_image_url
        && item.reconstructed_image_url !== prev.reconstructed_image_url;
      const changedPreferredView =
        item.preferred_image_view && item.preferred_image_view !== prev.preferred_image_view;
      const merged = { ...prev, ...item };
      if (changedPreferredView) {
        merged.thumbnail_data_url = null;
      } else if (!item.thumbnail_data_url && prev.thumbnail_data_url) {
        const invalidating = flipsToReady || gainedCleanImage || gainedReconstruction;
        if (!invalidating) {
          merged.thumbnail_data_url = prev.thumbnail_data_url;
        } else {
          merged.thumbnail_data_url = null;
        }
      }
      nextItems = [
        ...items.slice(0, idx),
        merged,
        ...items.slice(idx + 1),
      ].sort(_byCreatedDesc);
    } else {
      nextItems = [item, ...items].sort(_byCreatedDesc);
      nextTotal = _state.total + 1;
    }
    _set({ items: nextItems, total: nextTotal });
  },

  /** Optimistic delete. Used after a successful DELETE /closet/{id}. */
  remove(itemId) {
    if (!itemId) return;
    _deletedIds.add(itemId);
    const before = _state.items.length;
    const nextItems = (_state.items || []).filter(Boolean).filter((it) => it.id !== itemId);
    if (nextItems.length !== before) {
      _set({
        items: nextItems,
        total: Math.max(0, _state.total - (before - nextItems.length)),
      });
    }
  },

  /** Bulk replace — used by the page after a filtered/semantic search. */
  replaceAll(items, total) {
    const sorted = (items || []).filter(Boolean).toSorted(_byCreatedDesc);
    const now = Date.now();
    _set({
      items: sorted,
      total: typeof total === 'number' ? total : sorted.length,
      lastFullSync: now,
      lastIncSync: now,
    });
  },

  /** Hard reset — call on logout so the next user doesn't see stale data. */
  reset() {
    if (this._repairTimeout) {
      clearTimeout(this._repairTimeout);
      this._repairTimeout = null;
    }
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('dressapp.closet.filters');
        window.dispatchEvent(new Event('local-storage-dressapp.closet.filters'));
      } catch {
        // ignore
      }
    }
    _networkSynced = false;
    _set({
      items: [],
      total: 0,
      lastFullSync: 0,
      lastIncSync: 0,
      isLoaded: false,
      error: null,
      lastSaveFailures: [],
      repairProgress: {
        running: false,
        scanned: 0,
        total: 0,
        repaired: 0,
        cleared: 0,
        failed: 0,
        lastRunAt: 0,
        lastError: null,
      },
      thumbProgress: {
        running: false,
        scanned: 0,
        total: 0,
        regenerated: 0,
        failed: 0,
        lastRunAt: 0,
        lastError: null,
      },
    });
  },

  /**
   * Phase Z2.3 — stream the server-side closet-hash repair pass and
   * splice each row's patch into the local store as it arrives.
   *
   * The repair endpoint emits an NDJSON stream of ``{type, ...}``
   * events; we forward per-row patches into ``upsert`` so the
   * duplicate detector starts seeing corrected hashes mid-stream
   * (no need to wait for the full pass to complete). The
   * ``repairProgress`` snapshot is updated on every event so a
   * subscribed UI chip can show "Tuning duplicate detector… 47/300"
   * live.
   *
   * Returns the final ``done`` summary object. Re-throws on
   * unrecoverable stream errors so callers can decide whether to
   * retry; the auto-trigger in ``prewarm`` deliberately catches
   * and downgrades to a console.info because a failed repair is
   * not a fatal app condition.
   */
  async repairHashes({ dryRun = false, onlyMissing = false } = {}) {
    if (_state.repairProgress?.running) {
      return null;  // already running — don't fan out concurrent passes
    }
    _set({
      repairProgress: {
        running: true,
        scanned: 0,
        total: 0,
        repaired: 0,
        cleared: 0,
        failed: 0,
        lastRunAt: _state.repairProgress?.lastRunAt || 0,
        lastError: null,
      },
    });
    try {
      const done = await api.repairClosetHashes({
        dryRun,
        onlyMissing,
        onEvent: (ev) => {
          if (!ev || typeof ev !== 'object') return;
          if (ev.type === 'start') {
            _set({
              repairProgress: {
                ..._state.repairProgress,
                running: true,
                scanned: 0,
                total: Number(ev.total) || 0,
                repaired: 0,
                cleared: 0,
                failed: 0,
                lastError: null,
              },
            });
            return;
          }
          if (ev.type === 'item') {
            // Splice the patch into the matching closet row so the
            // detector picks up the corrected hashes immediately —
            // no need to wait for the ``done`` event.
            if (ev.id && ev.patch && typeof ev.patch === 'object') {
              const items = (_state.items || []).filter(Boolean);
              const idx = items.findIndex((it) => it && it.id === ev.id);
              if (idx >= 0) {
                const merged = { ...items[idx], ...ev.patch };
                const nextItems = [
                  ...items.slice(0, idx),
                  merged,
                  ...items.slice(idx + 1),
                ];
                _set({ items: nextItems });
              }
            }
            const p = _state.repairProgress || {};
            _set({
              repairProgress: {
                ...p,
                scanned: (p.scanned || 0) + 1,
                repaired: (p.repaired || 0) + (ev.status === 'repaired' ? 1 : 0),
                cleared: (p.cleared || 0) + (ev.status === 'cleared' ? 1 : 0),
                failed: (p.failed || 0) + (ev.status === 'failed' ? 1 : 0),
              },
            });
            return;
          }
          if (ev.type === 'done') {
            _set({
              repairProgress: {
                running: false,
                scanned: Number(ev.scanned) || 0,
                total: Number(ev.scanned) || 0,
                repaired: Number(ev.repaired) || 0,
                cleared: Number(ev.cleared) || 0,
                failed: Number(ev.failed) || 0,
                lastRunAt: Date.now(),
                lastError: null,
              },
            });
          }
        },
      });
      return done;
    } catch (err) {
      _set({
        repairProgress: {
          ..._state.repairProgress,
          running: false,
          lastRunAt: Date.now(),
          lastError: err?.message || String(err),
        },
      });
      throw err;
    }
  },

  /**
   * Phase Z2.6 — stream the server-side closet-thumbnail repair pass
   * and apply each row's regenerated thumbnail into the local store
   * as it arrives.
   *
   * The repair endpoint emits an NDJSON stream of ``{type, ...}``
   * events. For each row reported as ``regenerated`` we proactively
   * invalidate the in-memory ``thumbnail_data_url`` on that item (by
   * setting it to ``null``) so the next render reads from the
   * server-side update via the next incremental sync. We deliberately
   * DON'T splice the new data URL into the store mid-stream because
   * the server doesn't echo it back in the event payload — that
   * would push tens of MB of base64 across the stream for a 300-item
   * closet. Forcing a soft re-fetch is fine: the lazy backfill +
   * fresh ``GET /closet`` rehydrates without the user noticing.
   *
   * Returns the final ``done`` summary object. Re-throws on
   * unrecoverable stream errors so callers can decide; the
   * auto-trigger in ``prewarm`` deliberately catches and downgrades
   * because a failed repair is not a fatal app condition.
   */
  async repairThumbnails({ onlyStale = true } = {}) {
    if (_state.thumbProgress?.running) {
      return null;
    }
    _set({
      thumbProgress: {
        running: true,
        scanned: 0,
        total: 0,
        regenerated: 0,
        failed: 0,
        lastRunAt: _state.thumbProgress?.lastRunAt || 0,
        lastError: null,
      },
    });
    try {
      const done = await api.repairClosetThumbnails({
        onlyStale,
        onEvent: (ev) => {
          if (!ev || typeof ev !== 'object') return;
          if (ev.type === 'start') {
            _set({
              thumbProgress: {
                ..._state.thumbProgress,
                running: true,
                scanned: 0,
                total: Number(ev.total) || 0,
                regenerated: 0,
                failed: 0,
                lastError: null,
              },
            });
            return;
          }
          if (ev.type === 'item') {
            // Drop the cached thumbnail on the matching item so the
            // next incremental sync (or full re-fetch) repaints it
            // from the freshly-regenerated server-side value. We
            // can't splice the new bytes in here because the server
            // doesn't echo them — see method docstring.
            if (ev.id && ev.status === 'regenerated') {
              const items = (_state.items || []).filter(Boolean);
              const idx = items.findIndex((it) => it && it.id === ev.id);
              if (idx >= 0) {
                const merged = {
                  ...items[idx],
                  thumbnail_data_url: null,
                };
                _set({
                  items: [
                    ...items.slice(0, idx),
                    merged,
                    ...items.slice(idx + 1),
                  ],
                });
              }
            }
            const p = _state.thumbProgress || {};
            _set({
              thumbProgress: {
                ...p,
                scanned: (p.scanned || 0) + 1,
                regenerated:
                  (p.regenerated || 0) +
                  (ev.status === 'regenerated' ? 1 : 0),
                failed:
                  (p.failed || 0) + (ev.status === 'failed' ? 1 : 0),
              },
            });
            return;
          }
          if (ev.type === 'done') {
            _set({
              thumbProgress: {
                running: false,
                scanned: Number(ev.scanned) || 0,
                total: Number(ev.scanned) || 0,
                regenerated: Number(ev.regenerated) || 0,
                failed: Number(ev.failed) || 0,
                lastRunAt: Date.now(),
                lastError: null,
              },
            });
            // After a successful regeneration pass, kick a forced
            // prewarm so the just-invalidated thumbnails re-fetch
            // their bytes from the server. Without this, the
            // closet grid would show empty thumbs until the user
            // navigates away and back. A full prewarm is heavier
            // than an incremental sync, but it's correct here:
            // many items typically have new thumbnail bytes after
            // a regen pass, and an incremental sync would only
            // pick up items whose ``updated_at`` advanced.
            if (Number(ev.regenerated) > 0) {
              this.prewarm({ force: true }).catch(() => {});
            }
          }
        },
      });
      return done;
    } catch (err) {
      _set({
        thumbProgress: {
          ..._state.thumbProgress,
          running: false,
          lastRunAt: Date.now(),
          lastError: err?.message || String(err),
        },
      });
      throw err;
    }
  },


  /**
   * Phase Z4 — record one or more "Save all" failures so the Closet
   * page can surface a single dialog summarising what didn't sync.
   *
   * Each failure descriptor should carry at minimum:
   *   { id, title, filename, thumbnail, error }
   *
   * ``id`` is the optimistic UUID we used (purely identifying for
   * de-duplication if recordSaveFailures fires more than once on
   * the same batch). ``thumbnail`` is a data URL the dialog renders
   * inline so the user can recognise their photo without another
   * round-trip.
   */
  recordSaveFailures(failures) {
    if (!Array.isArray(failures) || failures.length === 0) return;
    const existing = _state.lastSaveFailures || [];
    const byId = new Map(existing.map((f) => [f.id, f]));
    for (const f of failures) {
      if (!f || !f.id) continue;
      byId.set(f.id, f);
    }
    _set({ lastSaveFailures: Array.from(byId.values()) });
  },

  /** Dismiss the save-failures dialog. Idempotent. */
  dismissSaveFailures() {
    if (!_state.lastSaveFailures || _state.lastSaveFailures.length === 0) {
      return;
    }
    _set({ lastSaveFailures: [] });
  },

  _repairTimeout: null,

  /**
   * Debounced/throttled trigger for repair passes. Runs hashes repair,
   * then thumbnails repair, only if not already running.
   */
  triggerRepair(delayMs = 5000) {
    if (this._repairTimeout) {
      clearTimeout(this._repairTimeout);
    }
    this._repairTimeout = setTimeout(() => {
      this._repairTimeout = null;
      if (_state.repairProgress?.running || _state.thumbProgress?.running) {
        return;
      }
      this.repairHashes()
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.info('closet hash repair failed', err?.message || err);
        })
        .finally(() => {
          this.repairThumbnails().catch((err) => {
            // eslint-disable-next-line no-console
            console.info('closet thumbnail repair failed', err?.message || err);
          });
        });
    }, delayMs);
  },
};
