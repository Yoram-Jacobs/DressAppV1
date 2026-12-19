import {
  EMBED_CHANNELS,
  resolveEmbedBaseUrl,
  resolveEmbedUrl,
  hasRemoteImageUrl,
  compactEmbedOutfitItems,
  compactEmbedClosetItems,
  serializeEmbedPayload,
  buildEmbedBootstrapScript,
  buildEmbedUpdateScript,
  parseEmbedInboundMessage,
  formatEmbedOutboundMessage,
  createInMemoryEmbedTransport,
} from '@dressapp/api-client';

describe('embedBridge (@dressapp/api-client)', () => {
  test('resolveEmbedBaseUrl and resolveEmbedUrl normalize trailing slashes and /api/v1 suffixes', () => {
    expect(resolveEmbedBaseUrl('https://dressapp.co/api/v1/')).toBe('https://dressapp.co');
    expect(resolveEmbedBaseUrl('http://localhost:8001/api')).toBe('http://localhost:8001');
    expect(resolveEmbedBaseUrl('')).toBe('https://dressapp.co');
    expect(resolveEmbedUrl(EMBED_CHANNELS.DRESSING_ROOM_3D, 'https://dressapp.co/api/v1')).toBe(
      'https://dressapp.co/embed/3d-tryon'
    );
    expect(resolveEmbedUrl(EMBED_CHANNELS.AVATAR_STAGE, 'https://dressapp.co/')).toBe(
      'https://dressapp.co/embed/avatar-stage'
    );
  });

  test('compactEmbedOutfitItems strips base64 previews only when remote/relative URL exists', () => {
    const compacted = compactEmbedOutfitItems({
      top: {
        id: '1',
        clean_image_url: 'https://cdn/top.png',
        thumbnail_data_url: 'data:image/png;base64,AAA',
        placeholder_data_url: 'data:image/png;base64,BBB',
        image_data_url: 'data:image/png;base64,CCC',
      },
      bottom: {
        id: '2',
        thumbnail_data_url: 'data:image/png;base64,KEEP_ME',
      },
    });

    expect(hasRemoteImageUrl(compacted.top)).toBe(true);
    expect(compacted.top.thumbnail_data_url).toBeUndefined();
    expect(compacted.top.placeholder_data_url).toBeUndefined();
    expect(compacted.top.image_data_url).toBeUndefined();
    expect(compacted.top.clean_image_url).toBe('https://cdn/top.png');

    expect(hasRemoteImageUrl(compacted.bottom)).toBe(false);
    expect(compacted.bottom.thumbnail_data_url).toBe('data:image/png;base64,KEEP_ME');
  });

  test('compactEmbedClosetItems caps length at maxItems and strips base64 fields', () => {
    const items = Array.from({ length: 150 }, (_, i) => ({
      id: `c-${i}`,
      title: `Item ${i}`,
      thumbnail_data_url: 'data:image/png;base64,XYZ',
      image_data_url: 'data:image/png;base64,XYZ',
    }));
    const compacted = compactEmbedClosetItems(items, 120);
    expect(compacted).toHaveLength(120);
    expect(compacted[0].thumbnail_data_url).toBeUndefined();
    expect(compacted[0].image_data_url).toBeUndefined();
    expect(compacted[0].title).toBe('Item 0');
  });

  test('serializeEmbedPayload escapes <, U+2028, and U+2029 and builds channel scripts', () => {
    const serialized = serializeEmbedPayload({
      title: '</script>\u2028line\u2029break',
    });
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script>');
    expect(serialized).toContain('\\u2028');
    expect(serialized).toContain('\\u2029');

    const bootstrap = buildEmbedBootstrapScript(EMBED_CHANNELS.DRESSING_ROOM_3D, serialized);
    expect(bootstrap).toContain('window.__DRESSAPP_3D_PAYLOAD__ =');
    const update = buildEmbedUpdateScript(EMBED_CHANNELS.AVATAR_STAGE, serialized);
    expect(update).toContain("type:'DRESSAPP_AVATAR_STAGE_PAYLOAD'");
    expect(update).toContain('window.__DRESSAPP_AVATAR_STAGE_PAYLOAD__=p');
  });

  test('parseEmbedInboundMessage and formatEmbedOutboundMessage handle valid and invalid payloads', () => {
    const wire = formatEmbedOutboundMessage('DRESSAPP_3D_CLOSE', { userInitiated: true });
    expect(parseEmbedInboundMessage(wire)).toEqual({
      type: 'DRESSAPP_3D_CLOSE',
      userInitiated: true,
    });
    expect(parseEmbedInboundMessage('{not-json')).toBeNull();
    expect(parseEmbedInboundMessage(null)).toBeNull();
  });

  test('createInMemoryEmbedTransport deduplicates identical payloads and routes host events', () => {
    const transport = createInMemoryEmbedTransport(EMBED_CHANNELS.DRESSING_ROOM_3D);
    const received = [];
    const hostEvents = [];

    const offPayload = transport.onReceivePayload((p) => received.push(p));
    const offEvent = transport.onHostEvent((e) => hostEvents.push(e));

    expect(transport.sendPayload({ sex: 'male', outfitItems: {} })).toBe(true);
    // Identical payload must be suppressed
    expect(transport.sendPayload({ sex: 'male', outfitItems: {} })).toBe(false);
    // Changed payload must propagate
    expect(transport.sendPayload({ sex: 'female', outfitItems: {} })).toBe(true);
    expect(received).toHaveLength(2);
    expect(received[1].sex).toBe('female');

    transport.emitHostEvent('DRESSAPP_3D_CLOSE', { userInitiated: true });
    transport.emitHostEvent('DRESSAPP_3D_ITEM_CLICK', { itemId: 'item-42' });
    expect(hostEvents).toEqual([
      { type: 'DRESSAPP_3D_CLOSE', userInitiated: true },
      { type: 'DRESSAPP_3D_ITEM_CLICK', itemId: 'item-42' },
    ]);

    offPayload();
    offEvent();
    transport.sendPayload({ sex: 'male', outfitItems: { top: { id: '1' } } });
    expect(received).toHaveLength(2);
  });
});
