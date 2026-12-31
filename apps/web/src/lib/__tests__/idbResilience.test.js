import { openDB, getItem, setItem, waitForIdb, _resetIdbForTests } from '../idb';

describe('idb resilience', () => {
  let originalIndexedDB;
  let errorSpy;

  beforeEach(() => {
    originalIndexedDB = window.indexedDB;
    _resetIdbForTests();
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    window.indexedDB = originalIndexedDB;
    _resetIdbForTests();
    errorSpy.mockRestore();
  });

  it('reuses a single openDB connection across concurrent calls', async () => {
    const mockDb = {
      objectStoreNames: { contains: () => true },
      transaction: jest.fn(() => {
        const tx = {
          objectStore: () => ({
            get: () => {
              const req = {};
              setTimeout(() => {
                req.result = ['item-1'];
                req.onsuccess?.();
              }, 0);
              return req;
            },
          }),
        };
        return tx;
      }),
      close: jest.fn(),
    };

    const openSpy = jest.fn(() => {
      const req = {};
      setTimeout(() => {
        req.result = mockDb;
        req.onsuccess?.({ target: { result: mockDb } });
      }, 0);
      return req;
    });

    window.indexedDB = { open: openSpy };

    const [a, b] = await Promise.all([getItem('closet_items'), getItem('outfit_items')]);
    expect(a).toEqual(['item-1']);
    expect(b).toEqual(['item-1']);
    expect(openSpy).toHaveBeenCalledTimes(1);
  });

  it('times out and returns null when indexedDB.open hangs (blocked/wedged mobile browser)', async () => {
    const lateDb = { close: jest.fn() };
    let reqRef;
    window.indexedDB = {
      open: jest.fn(() => {
        reqRef = {};
        return reqRef;
      }),
    };

    const result = await getItem('closet_items', 40);
    expect(result).toBeNull();

    // If a late onsuccess arrives after timeout, close it instead of leaking.
    reqRef.onsuccess?.({ target: { result: lateDb } });
    expect(lateDb.close).toHaveBeenCalledTimes(1);
  });

  it('recovers immediately when indexedDB.open fires onblocked', async () => {
    window.indexedDB = {
      open: jest.fn(() => {
        const req = {};
        setTimeout(() => req.onblocked?.(), 0);
        return req;
      }),
    };

    const result = await getItem('closet_items', 500);
    expect(result).toBeNull();
    await expect(openDB(500)).rejects.toThrow(/blocked/i);
  });

  it('handles transaction abort cleanly in setItem without hanging', async () => {
    const mockDb = {
      objectStoreNames: { contains: () => true },
      transaction: jest.fn(() => {
        const tx = {
          error: new Error('AbortError'),
          objectStore: () => ({
            put: () => {
              const req = {};
              setTimeout(() => tx.onabort?.(), 0);
              return req;
            },
          }),
        };
        return tx;
      }),
      close: jest.fn(),
    };

    window.indexedDB = {
      open: jest.fn(() => {
        const req = {};
        setTimeout(() => req.onsuccess?.({ target: { result: mockDb } }), 0);
        return req;
      }),
    };

    await expect(setItem('closet_items', [{ id: '1' }], 200)).resolves.toBeUndefined();
  });

  it('waitForIdb resolves after timeout when upstream promise never settles', async () => {
    const never = new Promise(() => {});
    const result = await waitForIdb(never, 30, 'timed-out');
    expect(result).toBe('timed-out');
  });
});
