import { client, getBackendUrl, getCsrfToken } from './client.js';
import { streamNdjson } from './streaming.js';

const _missingItemIds = new Set();

export const closet = {
  // --- basic CRUD ---
  listCloset: (params = {}) =>
    client.get('/closet', { params }).then((r) => r.data),
  getItem: async (id) => {
    if (!id || _missingItemIds.has(id)) return null;
    try {
      const res = await client.get(`/closet/${id}`);
      return res.data;
    } catch (err) {
      if (err?.response?.status === 404) {
        _missingItemIds.add(id);
        return null;
      }
      throw err;
    }
  },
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
          const data = r.data || {};
          if (data && data._status && Number(data._status) >= 400) {
            const err = new Error(data._error || 'Analyze failed');
            err.response = { status: Number(data._status), data: { detail: data._error, ...data } };
            throw err;
          }
          return data;
        });
    }

    const baseUrl = getBackendUrl();
    const url = `${baseUrl}/api/v1/closet/analyze`;
    const csrf = getCsrfToken();
    return (async () => {
      let streamStarted = false;
      try {
        const resp = await fetch(url, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream, application/x-ndjson',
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
        const reader = resp.body?.getReader();
        if (!reader) {
          throw new Error('Streaming response body not readable');
        }
        streamStarted = true;
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        const emittedItems = [];
        let detectMeta = null;
        let doneCount = 0;
        let isStreamFinished = false;
        try {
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
                  await callbacks.onDetect?.(frame);
                  break;
                case 'item':
                  emittedItems[frame.index] = frame;
                  await callbacks.onItem?.(frame);
                  break;
                case 'progress':
                  await callbacks.onProgress?.(frame);
                  break;
                case 'item_skip':
                  await callbacks.onItemSkip?.(frame);
                  break;
                case 'mass_restricted':
                  await callbacks.onMassRestricted?.(frame);
                  break;
                case 'field':
                  await callbacks.onField?.(frame);
                  break;
                case 'matte':
                  if (detectMeta?.items_meta?.[frame.index]) {
                    detectMeta.items_meta[frame.index].crop_base64 = frame.crop_base64;
                    detectMeta.items_meta[frame.index].crop_mime = frame.crop_mime || 'image/png';
                  }
                  await callbacks.onMatte?.(frame);
                  break;
                case 'done':
                  doneCount = frame.count || 0;
                  await callbacks.onDone?.(frame);
                  isStreamFinished = true;
                  break;
                case 'error': {
                  const err = new Error(frame.message || 'Analyze failed');
                  err.response = {
                    status: frame.status || 503,
                    data: { detail: frame.message, _error: frame.message },
                  };
                  callbacks.onError?.(frame);
                  try {
                    await reader.cancel();
                  } catch {
                    /* ignore cancellation errors */
                  }
                  throw err;
                }
                default:
                  break;
              }
              if (isStreamFinished) break;
            }
            if (isStreamFinished) {
              try {
                await reader.cancel();
              } catch {
                /* ignore cancellation errors */
              }
              break;
            }
          }
        } finally {
          try {
            reader.releaseLock();
          } catch {
            /* ignore releaseLock errors */
          }
        }
        const items = emittedItems.filter(Boolean);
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
        // Fallback to standard axios POST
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
          .then(async (r) => {
            const data = r.data || {};
            if (data && data._status && Number(data._status) >= 400) {
              const err = new Error(data._error || 'Analyze failed');
              err.response = { status: Number(data._status), data: { detail: data._error, ...data } };
              throw err;
            }
            if (data.items_meta) {
              await callbacks.onDetect?.({ type: 'detect', items_meta: data.items_meta });
            }
            if (Array.isArray(data.items)) {
              for (let idx = 0; idx < data.items.length; idx++) {
                const it = data.items[idx];
                await callbacks.onItem?.({
                  type: 'item',
                  index: idx,
                  item: it,
                  analysis: it,
                  fields: it,
                });
              }
            } else if (data.analysis) {
              await callbacks.onItem?.({
                type: 'item',
                index: 0,
                item: data.analysis,
                analysis: data.analysis,
                fields: data.analysis,
              });
            }
            await callbacks.onDone?.(data);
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
      }, { params: { preview }, timeout: 180000 })
      .then((r) => r.data),
  cleanItemBackground: (itemId, preview = false) =>
    client.post(`/closet/${itemId}/clean-background`, null, { params: { preview }, timeout: 90000 }).then((r) => r.data),
  reanalyzeItem: (itemId, { fill_empty_only = false, image_url = null } = {}) => {
    const params = {};
    if (fill_empty_only) params.fill_empty_only = true;
    if (image_url) params.image_url = image_url;
    return client
      .post(`/closet/${itemId}/reanalyze`, null, { timeout: 180000, params })
      .then((r) => r.data);
  },
  chatAnalyseItem: (itemId, { message, history = [], fill_empty_only = false } = {}) =>
    client
      .post(`/closet/${itemId}/chat-analyse`, {
        message,
        history,
        fill_empty_only,
      }, { timeout: 180000 })
      .then((r) => r.data),

  // --- image import & processing ---
  fetchImageUrl: (url) =>
    client
      .post('/closet/fetch-image-url', { url }, { timeout: 20000 })
      .then((r) => r.data),
  importDpp: (qrPayload) =>
    client
      .post('/closet/import-dpp', { qr_payload: qrPayload }, { timeout: 30000 })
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
};

// Re-export streamNdjson for callers that need it directly
export { streamNdjson };
