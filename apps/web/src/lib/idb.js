/**
 * A lightweight, vanilla JavaScript wrapper for IndexedDB.
 * Used for storing data that exceeds localStorage quotas (like the closet items).
 *
 * Resilience guarantees (especially for mobile Firefox / Safari under memory
 * pressure or across crashed/backgrounded tabs):
 *   1. Reuses a single connection promise instead of leaking a fresh handle per call.
 *   2. Handles `onblocked`, `onversionchange`, `onclose`, `tx.onabort`, and `tx.onerror`.
 *   3. Enforces a short timeout so a wedged IndexedDB process never hangs app boot
 *      or blocks network fetches forever.
 */

const DB_NAME = 'dressapp_db';
const DB_VERSION = 1;
const STORE_NAME = 'closet';
export const IDB_TIMEOUT_MS = 1500;

let _dbPromise = null;

function _resetConnection(db) {
  try {
    db?.close?.();
  } catch {
    // ignore close errors
  }
  _dbPromise = null;
}

/**
 * Resolve once `promise` settles, or return `fallback` after `timeoutMs`.
 * Prevents a permanently pending IndexedDB promise from deadlocking callers.
 */
export function waitForIdb(promise, timeoutMs = IDB_TIMEOUT_MS, fallback = undefined) {
  if (!promise || typeof promise.then !== 'function') {
    return Promise.resolve(fallback);
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback);
    }, timeoutMs);
    Promise.resolve(promise).then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });
}

export function openDB(timeoutMs = IDB_TIMEOUT_MS) {
  if (_dbPromise) return _dbPromise;

  _dbPromise = new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      _dbPromise = null;
      return reject(new Error('IndexedDB not supported'));
    }

    let settled = false;
    const finishError = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      _dbPromise = null;
      reject(err);
    };

    const timer = setTimeout(() => {
      finishError(new Error(`IndexedDB open timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      finishError(err);
      return;
    }

    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onblocked = () => {
      finishError(new Error('IndexedDB open blocked by another connection'));
    };

    request.onsuccess = (e) => {
      const db = e.target.result;
      db.onversionchange = () => _resetConnection(db);
      db.onclose = () => {
        _dbPromise = null;
      };
      if (settled) {
        // Timed out earlier — don't leak the late-arriving connection.
        try {
          db.close();
        } catch {
          // ignore
        }
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(db);
    };

    request.onerror = (e) => {
      finishError(e.target?.error || new Error('IndexedDB open failed'));
    };
  });

  return _dbPromise;
}

export async function setItem(key, val, timeoutMs = IDB_TIMEOUT_MS) {
  let db = null;
  try {
    db = await openDB(timeoutMs);
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(arg);
      };
      const timer = setTimeout(() => {
        done(reject, new Error(`IndexedDB setItem("${key}") timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      let tx;
      try {
        tx = db.transaction(STORE_NAME, 'readwrite');
        tx.oncomplete = () => done(resolve);
        tx.onerror = () => done(reject, tx.error || new Error('IndexedDB write transaction error'));
        tx.onabort = () => done(reject, tx.error || new Error('IndexedDB write transaction aborted'));
        const req = tx.objectStore(STORE_NAME).put(val, key);
        req.onerror = () => done(reject, req.error || new Error('IndexedDB put failed'));
      } catch (err) {
        done(reject, err);
      }
    });
  } catch (e) {
    console.error('IndexedDB setItem error:', e);
    if (String(e?.message || '').includes('timed out') || e?.name === 'InvalidStateError') {
      _resetConnection(db);
    }
  }
}

export async function getItem(key, timeoutMs = IDB_TIMEOUT_MS) {
  let db = null;
  try {
    db = await openDB(timeoutMs);
    return await new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, arg) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(arg);
      };
      const timer = setTimeout(() => {
        done(reject, new Error(`IndexedDB getItem("${key}") timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      let tx;
      try {
        tx = db.transaction(STORE_NAME, 'readonly');
        tx.onerror = () => done(reject, tx.error || new Error('IndexedDB read transaction error'));
        tx.onabort = () => done(reject, tx.error || new Error('IndexedDB read transaction aborted'));
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => done(resolve, req.result);
        req.onerror = () => done(reject, req.error || new Error('IndexedDB get failed'));
      } catch (err) {
        done(reject, err);
      }
    });
  } catch (e) {
    console.error('IndexedDB getItem error:', e);
    if (String(e?.message || '').includes('timed out') || e?.name === 'InvalidStateError') {
      _resetConnection(db);
    }
    return null;
  }
}

/** Test-only helper to clear the cached connection handle. */
export function _resetIdbForTests() {
  _dbPromise = null;
}
