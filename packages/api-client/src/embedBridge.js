/**
 * packages/api-client/src/embedBridge.js
 *
 * Isomorphic Web<->Mobile WebView embed bridge for DressApp embed surfaces
 * (`/embed/3d-tryon` and `/embed/avatar-stage`).
 * Zero React, React Native, or DOM dependencies; includes an in-memory transport
 * adapter for deterministic unit tests.
 */

/**
 * @typedef {{ path: string, globalKey: string, messageType: string }} EmbedChannelConfig
 */

export const EMBED_CHANNELS = Object.freeze({
  DRESSING_ROOM_3D: Object.freeze({
    path: '/embed/3d-tryon',
    globalKey: '__DRESSAPP_3D_PAYLOAD__',
    messageType: 'DRESSAPP_3D_PAYLOAD',
  }),
  AVATAR_STAGE: Object.freeze({
    path: '/embed/avatar-stage',
    globalKey: '__DRESSAPP_AVATAR_STAGE_PAYLOAD__',
    messageType: 'DRESSAPP_AVATAR_STAGE_PAYLOAD',
  }),
});

/**
 * Strips trailing slashes and `/api` or `/api/v1` suffixes to get the web origin base URL.
 * @param {string} [rawBackendUrl]
 * @returns {string}
 */
export function resolveEmbedBaseUrl(rawBackendUrl = 'https://dressapp.co') {
  const cleaned = String(rawBackendUrl || 'https://dressapp.co')
    .replace(/\/+$/, '')
    .replace(/\/api(?:\/v1)?$/i, '')
    .replace(/\/+$/, '');
  return cleaned || 'https://dressapp.co';
}

/**
 * Builds the full embed URL for a channel.
 * @param {EmbedChannelConfig} channel
 * @param {string} [rawBackendUrl]
 * @returns {string}
 */
export function resolveEmbedUrl(channel, rawBackendUrl = 'https://dressapp.co') {
  return `${resolveEmbedBaseUrl(rawBackendUrl)}${channel.path}`;
}

/**
 * Returns true when an item carries a remote or root-relative image URL.
 * @param {any} item
 * @returns {boolean}
 */
export function hasRemoteImageUrl(item) {
  if (!item || typeof item !== 'object') return false;
  const candidates = [
    item.url,
    item.image_url,
    item.clean_image_url,
    item.cutout_url,
    item.reconstructed_image_url,
    item.reconstruct_image_url,
    item.segmented_image_url,
    item.original_image_url,
  ];
  return candidates.some(
    (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('/'))
  );
}

/**
 * Strips heavy inline base64 preview fields from a garment record when safe.
 * @param {any} item
 * @param {{ alwaysStripBase64?: boolean }} [options]
 * @returns {any}
 */
export function compactEmbedGarment(item, { alwaysStripBase64 = false, _nested = false } = {}) {
  if (!item || typeof item !== 'object') return item;
  let working = item;
  if (!_nested && Array.isArray(item.group_members) && item.group_members.length > 0) {
    working = {
      ...item,
      group_members: item.group_members.map((m) =>
        m && typeof m === 'object' ? compactEmbedGarment(m, { alwaysStripBase64: true, _nested: true }) : m
      ),
    };
  }
  if (!alwaysStripBase64 && !hasRemoteImageUrl(working)) {
    return working;
  }
  const {
    thumbnail_data_url: _t,
    placeholder_data_url: _p,
    image_data_url: _d,
    ...rest
  } = working;
  return rest;
}

/**
 * Compacts every garment inside an outfit slot map (strips base64 previews when remote URLs exist).
 * @param {Record<string, any> | null | undefined} outfitItems
 * @returns {Record<string, any>}
 */
export function compactEmbedOutfitItems(outfitItems) {
  if (!outfitItems || typeof outfitItems !== 'object') return {};
  /** @type {Record<string, any>} */
  const cleaned = {};
  Object.entries(outfitItems).forEach(([slot, item]) => {
    if (!item || typeof item !== 'object') return;
    cleaned[slot] = compactEmbedGarment(item, { alwaysStripBase64: false });
  });
  return cleaned;
}

/**
 * Slices and strips inline base64 fields from closet summary arrays for WebView payloads.
 * Preserves any closet items belonging to `requiredGroupIds` so large closets (> maxItems)
 * never drop group/set siblings from 2D or 3D embeds.
 * @param {any[] | null | undefined} closetItems
 * @param {number} [maxItems]
 * @param {string[] | Set<string>} [requiredGroupIds]
 * @returns {any[]}
 */
export function compactEmbedClosetItems(closetItems, maxItems = 120, requiredGroupIds = null) {
  if (!Array.isArray(closetItems) || closetItems.length === 0) return [];
  const reqGroups = requiredGroupIds
    ? new Set(Array.from(requiredGroupIds).filter(Boolean).map(String))
    : null;
  const sliced = closetItems.slice(0, maxItems);
  if (reqGroups && reqGroups.size > 0) {
    const includedIds = new Set(sliced.map((it) => String(it?.id || it?._id || '')).filter(Boolean));
    closetItems.slice(maxItems).forEach((it) => {
      if (!it) return;
      const id = String(it.id || it._id || '');
      const gid = it.group_id ? String(it.group_id) : '';
      if ((gid && reqGroups.has(gid)) || (id && reqGroups.has(id))) {
        if (!id || !includedIds.has(id)) {
          sliced.push(it);
          if (id) includedIds.add(id);
        }
      }
    });
  }
  return sliced.map((it) => compactEmbedGarment(it, { alwaysStripBase64: true }));
}

/**
 * JSON-serializes an embed payload safely for JS script injection (`<`, U+2028, U+2029 escaped).
 * @param {any} payload
 * @returns {string}
 */
export function serializeEmbedPayload(payload) {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Builds the `injectedJavaScriptBeforeContentLoaded` script for a channel.
 * @param {EmbedChannelConfig} channel
 * @param {string} serializedPayload
 * @returns {string}
 */
export function buildEmbedBootstrapScript(channel, serializedPayload) {
  return `window.${channel.globalKey} = ${serializedPayload}; true;`;
}

/**
 * Builds the post-load update script injected into the WebView when payload props change.
 * @param {EmbedChannelConfig} channel
 * @param {string} serializedPayload
 * @returns {string}
 */
export function buildEmbedUpdateScript(channel, serializedPayload) {
  return `(function(){try{var p=${serializedPayload};window.${channel.globalKey}=p;window.postMessage({type:'${channel.messageType}',payload:p},'*');}catch(e){}})();true;`;
}

/**
 * Safely parses an inbound `postMessage` payload (string or object).
 * @param {any} raw
 * @returns {Record<string, any> | null}
 */
export function parseEmbedInboundMessage(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? raw : null;
}

/**
 * Formats an outbound event sent from the Web embed back to the native host WebView.
 * @param {string} type
 * @param {Record<string, any>} [fields]
 * @returns {string}
 */
export function formatEmbedOutboundMessage(type, fields = {}) {
  return JSON.stringify({ type, ...fields });
}

/**
 * Creates a deterministic in-memory transport adapter matching the Web<->Mobile bridge contract.
 * Useful for unit testing embed handshakes, JSON deduplication, and host events without WebView/DOM.
 * @param {EmbedChannelConfig} channel
 */
export function createInMemoryEmbedTransport(channel) {
  /** @type {Array<(payload: any) => void>} */
  const payloadListeners = [];
  /** @type {Array<(event: Record<string, any>) => void>} */
  const hostEventListeners = [];
  let lastSerialized = '';

  return {
    channel,
    sendPayload(payload) {
      if (!payload || typeof payload !== 'object') return false;
      const serialized = serializeEmbedPayload(payload);
      if (serialized === lastSerialized) return false;
      lastSerialized = serialized;
      const parsed = parseEmbedInboundMessage(serialized);
      payloadListeners.forEach((fn) => fn(parsed));
      return true;
    },
    onReceivePayload(fn) {
      payloadListeners.push(fn);
      return () => {
        const idx = payloadListeners.indexOf(fn);
        if (idx !== -1) payloadListeners.splice(idx, 1);
      };
    },
    emitHostEvent(type, fields = {}) {
      const wire = formatEmbedOutboundMessage(type, fields);
      const parsed = parseEmbedInboundMessage(wire);
      if (parsed) {
        hostEventListeners.forEach((fn) => fn(parsed));
      }
      return wire;
    },
    onHostEvent(fn) {
      hostEventListeners.push(fn);
      return () => {
        const idx = hostEventListeners.indexOf(fn);
        if (idx !== -1) hostEventListeners.splice(idx, 1);
      };
    },
    getLastSerialized() {
      return lastSerialized;
    },
  };
}
