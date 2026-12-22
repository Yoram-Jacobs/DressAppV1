import { client, tokenStore, _getCsrfCookie, _isBrowser } from './_singleton.js';
import { streamNdjson } from './streaming.js';

export const closet = {
  // --- basic CRUD ---
  listCloset: (params = {}) =>
    client.get('/closet', { params }).then((r) => r.data),
  getItem: (id) => client.get(`/closet/${id}`).then((r) => r.data),
  createItem: (body) => client.post('/closet', body).then((r) => r.data),
  patchItem: (id, body) => client.patch(`/closet/${id}`, body).then((r) => r.data),
  updateItem: (id, body) => client.patch(`/closet/${id}`, body).then((r) => r.data),
  deleteItem: (id) => client.delete(`/closet/${id}`).then((r) => r.data),

  // --- streaming hash-repair ---
  /**
   * Streaming hash-repair pass. Opens an NDJSON stream against
   * ``/closet/repair-hashes`` and dispatches each event to ``onEvent``.
   * Resolves with the final ``{type:'done', ...}`` summary.
   */
  repairClosetHashes: ({ dryRun = false, onlyMissing = false, limit = 2000, onEvent, signal } = {}) =>
    streamNdjson('/closet/repair-hashes', {
      method: 'POST',
      params: {
        dry_run: dryRun ? 'true' : 'false',
        only_missing: onlyMissing ? 'true' : 'false',
        limit,
      },
      onLine: onEvent,
      signal,
    }),

  /**
   * Streaming thumbnail-repair pass. Re-derives ``thumbnail_data_url``
   * for stale thumbnails. Resolves with final ``{type:'done', ...}``.
   */
  repairClosetThumbnails: ({ onlyStale = true, limit = 2000, onEvent, signal } = {}) =>
    streamNdjson('/closet/repair-thumbnails', {
      method: 'POST',
      params: {
        only_stale: onlyStale ? 'true' : 'false',
        limit,
      },
      onLine: onEvent,
      signal,
    }),

  // --- streaming analyze (Patch M19 — optional NDJSON) ---
  analyzeItemImage: (body, callbacks) => {
    if (
      !callbacks ||
      (!callbacks.onItem &&
        !callbacks.onDetect &&
        !callbacks.onError &&
        !callbacks.onDone)
    ) {
      return client
        .post('/closet/analyze', body, {
          timeout: 180000,
          transformResponse: [
            (rawData) => {
              if (typeof rawData === 'string') {
                const trimmed = rawData.trim();
                try {
                  return JSON.parse(trimmed);
                } catch {
                  return rawData;
                }
              }
              return rawData;
            },
          ],
        })
        .then((r) => {
          let data = r.data || {};
          if (typeof data === 'string') {
            const lines = data.split('\n').map((l) => l.trim()).filter(Boolean);
            const items = [];
            for (const line of lines) {
              try {
                const parsed = JSON.parse(line);
                if (parsed.type === 'item' && parsed.item) {
                  items.push(parsed.item);
                } else if (parsed.items && Array.isArray(parsed.items)) {
                  items.push(...parsed.items);
                } else if (parsed.type === 'error') {
                  const err = new Error(parsed.error || 'Analyze failed');
                  err.response = { status: 400, data: parsed };
                  throw err;
                }
              } catch (_e) {
                // ignore non-json lines
              }
            }
            if (items.length > 0) {
              data = { items, count: items.length };
            }
          }
          if (data && data._status && Number(data._status) >= 400) {
            const err = new Error(data._error || 'Analyze failed');
            err.response = { status: Number(data._status), data };
            throw err;
          }
          return data;
        });
    }

    // Derive the base URL from the configured axios client (set by createApiClient).
    // client.defaults.baseURL is e.g. 'https://dressapp.co/api/v1' or '/api/v1'.
    const apiBase = (client.defaults.baseURL || '/api/v1').replace(/\/api\/v1\/?$/, '');
    const url = `${apiBase}/api/v1/closet/analyze`;
    let token = tokenStore.get();
    return (async () => {
      let streamStarted = false;
      try {
        if (token && typeof token.then === 'function') {
          token = await token;
        }
        const csrf = _isBrowser ? _getCsrfCookie() : null;
        const resp = await fetch(url, {
          method: 'POST',
          ...(_isBrowser ? { credentials: 'include' } : {}),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/x-ndjson',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          },
          body: JSON.stringify(body),
        });
        if (!resp.ok) {
          let detail = `HTTP ${resp.status}`;
          try {
            const j = await resp.json();
            detail = j?.detail || j?._error || detail;
          } catch (_e) {
            /* keep generic detail */
          }
          const msg =
            detail && typeof detail === 'object'
              ? detail.message || detail.code || `HTTP ${resp.status}`
              : String(detail);
          const err = new Error(msg);
          err.response = { status: resp.status, data: { detail } };
          throw err;
        }

        streamStarted = true;
        let reader = null;
        try {
          reader = resp.body?.getReader ? resp.body.getReader() : null;
        } catch (_e) {
          reader = null;
        }

        if (!reader) {
          // React Native Hermes fallback: stream reader is not polyfilled,
          // so read complete response text and parse NDJSON / JSON safely.
          const text = await resp.text();
          const trimmed = (text || '').trim();
          let data = null;
          try {
            data = JSON.parse(trimmed);
          } catch (_e) {
            // NDJSON format
            const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
            const items = [];
            let detect = null;
            let count = 0;
            for (const line of lines) {
              try {
                const parsed = JSON.parse(line);
                if (parsed.type === 'item') {
                  items.push(parsed);
                  callbacks.onItem?.(parsed);
                } else if (parsed.type === 'detect') {
                  detect = parsed;
                  callbacks.onDetect?.(parsed);
                } else if (parsed.type === 'field') {
                  callbacks.onField?.(parsed);
                } else if (parsed.type === 'mass_restricted') {
                  callbacks.onMassRestricted?.(parsed);
                } else if (parsed.type === 'done') {
                  count = parsed.count || items.length;
                  callbacks.onDone?.(parsed);
                } else if (parsed.type === 'error') {
                  const err = new Error(parsed.message || 'Analyze failed');
                  err.response = { status: parsed.status || 500, data: { detail: parsed.message, _error: parsed.message, ...parsed } };
                  throw err;
                } else if (parsed.items && Array.isArray(parsed.items)) {
                  items.push(...parsed.items);
                }
              } catch (parseErr) {
                if (parseErr.response) throw parseErr;
              }
            }
            data = { items, count: count || items.length, detect };
          }
          if (data && data._status && Number(data._status) >= 400) {
            const err = new Error(data._error || 'Analyze failed');
            err.response = { status: Number(data._status), data };
            throw err;
          }
          if (data.items_meta) {
            callbacks.onDetect?.({ type: 'detect', items_meta: data.items_meta });
          }
          if (Array.isArray(data.items)) {
            data.items.forEach((it, idx) => {
              callbacks.onItem?.(
                it?.type === 'item'
                  ? it
                  : {
                      type: 'item',
                      index: idx,
                      ...it,
                      item: it,
                      analysis: it.analysis || it,
                      fields: it.analysis || it,
                    }
              );
            });
          }
          callbacks.onDone?.(data);
          return data;
        }

        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        const emittedItems = [];
        let detectMeta = null;
        let doneCount = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const newlineIdx = buffer.lastIndexOf('\n');
          if (newlineIdx < 0) continue;
          const lines = buffer.slice(0, newlineIdx).split('\n');
          buffer = buffer.slice(newlineIdx + 1);
          for (const raw of lines) {
            const line = raw.trim();
            if (!line) continue;
            let frame;
            try {
              frame = JSON.parse(line);
            } catch (_e) {
              continue;
            }
            switch (frame.type) {
              case 'detect':
                detectMeta = frame;
                callbacks.onDetect?.(frame);
                break;
              case 'item': {
                const itemMeta = detectMeta?.items_meta?.[frame.index] || {};
                const enrichedFrame = {
                  ...frame,
                  crop_base64: frame.crop_base64 || itemMeta.crop_base64,
                  crop_mime: frame.crop_mime || itemMeta.crop_mime,
                };
                emittedItems[frame.index] = enrichedFrame;
                callbacks.onItem?.(enrichedFrame);
                break;
              }
              case 'item_skip':
                callbacks.onItemSkip?.(frame);
                break;
              case 'mass_restricted':
                callbacks.onMassRestricted?.(frame);
                break;
              case 'field':
                callbacks.onField?.(frame);
                break;
              case 'matte':
                if (detectMeta?.items_meta?.[frame.index]) {
                  detectMeta.items_meta[frame.index].crop_base64 = frame.crop_base64;
                  detectMeta.items_meta[frame.index].crop_mime = frame.crop_mime || 'image/png';
                  detectMeta.items_meta[frame.index].__matted = true;
                }
                if (emittedItems[frame.index] && frame.crop_base64) {
                  emittedItems[frame.index] = {
                    ...emittedItems[frame.index],
                    crop_base64: frame.crop_base64,
                    crop_mime: frame.crop_mime || 'image/png',
                    __matted: true,
                  };
                }
                callbacks.onMatte?.(frame);
                break;
              case 'done':
                doneCount = frame.count || 0;
                callbacks.onDone?.(frame);
                break;
              case 'error': {
                const err = new Error(frame.message || 'Analyze failed');
                err.response = {
                  status: frame.status || 503,
                  data: { detail: frame.message, _error: frame.message },
                };
                callbacks.onError?.(frame);
                throw err;
              }
              default:
                break;
            }
          }
        }
        const items = emittedItems.filter(Boolean).map((it, idx) => {
          const itemMeta = detectMeta?.items_meta?.[it.index ?? idx] || {};
          const preferMeta = Boolean(itemMeta.__matted && !it.__matted && itemMeta.crop_base64);
          return {
            ...it,
            crop_base64: preferMeta ? itemMeta.crop_base64 : (it.crop_base64 || itemMeta.crop_base64),
            crop_mime: preferMeta ? itemMeta.crop_mime : (it.crop_mime || itemMeta.crop_mime),
          };
        });
        return {
          items,
          count: doneCount || items.length,
          detect: detectMeta,
        };
      } catch (streamErr) {
        if (streamErr?.response?.data?.detail || streamErr?.response?.data?._error) {
          throw streamErr;
        }
        // Once the server has returned HTTP 200 streaming headers (or the
        // browser aborted the request on navigation/backgrounding), the
        // backend pipeline is already running and billing credits. Never
        // re-POST /closet/analyze a second time.
        if (streamStarted || streamErr?.name === 'AbortError') {
          if (streamStarted && streamErr && typeof streamErr === 'object') {
            streamErr.streamStarted = true;
          }
          throw streamErr;
        }
        console.warn('[analyzeItemImage] Stream failed, falling back to standard axios POST:', streamErr);
        // Fallback to standard axios POST with custom response transformer to tolerate leading whitespace keepalive
        return client
          .post('/closet/analyze', body, {
            timeout: 180000,
            transformResponse: [
              (rawData) => {
                if (typeof rawData === 'string') {
                  const trimmed = rawData.trim();
                  try {
                    return JSON.parse(trimmed);
                  } catch {
                    return rawData;
                  }
                }
                return rawData;
              },
            ],
          })
          .then((r) => {
            let data = r.data || {};
            if (typeof data === 'string') {
              const lines = data.split('\n').map((l) => l.trim()).filter(Boolean);
              const items = [];
              for (const line of lines) {
                try {
                  const parsed = JSON.parse(line);
                  if (parsed.type === 'item') {
                    items.push(parsed);
                  } else if (parsed.items && Array.isArray(parsed.items)) {
                    items.push(...parsed.items);
                  }
                } catch {}
              }
              if (items.length > 0) {
                data = { items, count: items.length };
              }
            }
            if (data && data._status && Number(data._status) >= 400) {
              const err = new Error(data._error || 'Analyze failed');
              err.response = { status: Number(data._status), data: { detail: data._error, ...data } };
              throw err;
            }
            if (data.items_meta) {
              callbacks.onDetect?.({ type: 'detect', items_meta: data.items_meta });
            }
            if (Array.isArray(data.items)) {
              data.items.forEach((it, idx) => {
                callbacks.onItem?.(
                  it?.type === 'item'
                    ? it
                    : {
                        type: 'item',
                        index: idx,
                        ...it,
                        item: it,
                        analysis: it.analysis || it,
                        fields: it.analysis || it,
                      }
                );
              });
            } else if (data.analysis) {
              callbacks.onItem?.({
                type: 'item',
                index: 0,
                ...data,
                item: data.analysis,
                analysis: data.analysis,
                fields: data.analysis,
              });
            }
            callbacks.onDone?.(data);
            return data;
          });
      }
    })();
  },

  // --- search & processing ---
  searchCloset: (body) =>
    client.post('/closet/search', body, { timeout: 30000 }).then((r) => r.data),
  polishCrop: (body) =>
    client.post('/closet/polish-crop', body, { timeout: 60000 }).then((r) => r.data),
  groupItems: (body) => client.post('/closet/group', body).then((r) => r.data),
  groupEdit: (hostId, body) =>
    client.post(`/closet/${hostId}/group-edit`, body).then((r) => r.data),

  // --- streaming marketplace backfill ---
  streamMarketplaceBackfill: ({ onEvent, signal } = {}) =>
    streamNdjson('/closet/marketplace/backfill/stream', {
      method: 'POST',
      onLine: onEvent,
      signal,
    }),

  // --- outfit completion ---
  completeOutfit: ({ itemIds = [], listingId = null, includeMarketplace = false, occasion = null, limit = 6 }) =>
    client
      .post('/closet/complete-outfit', {
        item_ids: itemIds,
        listing_id: listingId,
        include_marketplace: includeMarketplace,
        occasion: occasion || null,
        limit,
      })
      .then((r) => r.data),

  // --- item image repair & processing ---
  repairItemImage: (itemId, { userHint = null, force = false, preview = false } = {}) =>
    client
      .post(`/closet/${itemId}/repair`, {
        user_hint: userHint || null,
        force,
      }, { params: { preview } })
      .then((r) => r.data),
  cleanItemBackground: (itemId, preview = false) =>
    client.post(`/closet/${itemId}/clean-background`, null, { params: { preview } }).then((r) => r.data),
  reanalyzeItem: (itemId, { fill_empty_only = false, image_url, language } = {}) => {
    const params = {
      ...(fill_empty_only ? { fill_empty_only: true } : {}),
      ...(image_url ? { image_url } : {}),
      ...(language ? { language } : {}),
    };
    return client
      .post(`/closet/${itemId}/reanalyze`, null, { timeout: 90000, params })
      .then((r) => r.data);
  },
  chatAnalyseItem: (itemId, { message, history = [], fill_empty_only = false, image_url, language } = {}) =>
    client
      .post(`/closet/${itemId}/chat-analyse`, {
        message,
        history,
        fill_empty_only,
        image_url,
        language,
      }, { timeout: 90000 })
      .then((r) => r.data),

  // --- image import & processing ---
  fetchImageUrl: (url) =>
    client
      .post('/closet/fetch-image-url', { url }, { timeout: 20000 })
      .then((r) => r.data),
  importDpp: (qrPayload, language) =>
    client
      .post(
        '/closet/import-dpp',
        { qr_payload: qrPayload, ...(language ? { language } : {}) },
        { timeout: 30000 },
      )
      .then((r) => r.data),
  parseReceipt: (formData) =>
    client
      .post('/closet/parse-receipt', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      })
      .then((r) => r.data),
  extractPdfText: (formData) =>
    client
      .post('/closet/extract-pdf-text', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 30000,
      })
      .then((r) => r.data),
  setItemPhoto: (itemId, { imageBase64, imageMime = 'image/jpeg', autoSegment = true, language }) =>
    client
      .post(
        `/closet/${itemId}/photo`,
        {
          image_base64: imageBase64,
          image_mime: imageMime,
          auto_segment: autoSegment,
          ...(language ? { language } : {}),
        },
        { timeout: 120000 },
      )
      .then((r) => r.data),

  // --- wardrobe insights ---
  getSustainabilityStats: () =>
    client.get('/closet/stats/sustainability').then((r) => r.data),
};

// Re-export streamNdjson for callers that need it directly
export { streamNdjson };

