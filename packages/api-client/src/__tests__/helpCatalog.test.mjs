import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HELP_TOPIC_GROUPS,
  HELP_TOPICS,
  mapRouteToTopic,
  createWikiLoader,
} from '../index.js';

test('HELP_TOPIC_GROUPS and HELP_TOPICS have valid group references', () => {
  const groupIds = new Set(HELP_TOPIC_GROUPS.map((g) => g.id));
  assert.equal(HELP_TOPIC_GROUPS.length, 6);
  assert.equal(HELP_TOPICS.length, 21);
  for (const t of HELP_TOPICS) {
    assert.ok(groupIds.has(t.group), `Unknown group ${t.group} on topic ${t.id}`);
    assert.ok(t.wiki, `Missing wiki slug on topic ${t.id}`);
  }
});

test('mapRouteToTopic resolves exact routes, substrings, and fallback', () => {
  assert.equal(mapRouteToTopic('Suitcase'), 'suitcase');
  assert.equal(mapRouteToTopic('ClosetAdd'), 'adding-clothes');
  assert.equal(mapRouteToTopic('MyCustomTrendView'), 'trend-scout');
  assert.equal(mapRouteToTopic(undefined), 'overview');
  assert.equal(mapRouteToTopic('UnknownScreen'), 'overview');
});

test('createWikiLoader caches hits and falls back to en (normalizing iw -> he)', async () => {
  const calls = [];
  const loader = createWikiLoader({
    fallbackLang: 'en',
    async fetchDoc(lang, slug) {
      calls.push(`${lang}:${slug}`);
      if (lang === 'he' && slug === 'overview') return '# סקירה';
      if (lang === 'en' && slug === 'campaigns') return '# Campaigns';
      return null;
    },
  });

  // iw normalizes to he and caches
  assert.equal(await loader.load('iw-IL', 'overview'), '# סקירה');
  assert.equal(await loader.load('he', 'overview'), '# סקירה');
  assert.deepEqual(calls, ['he:overview']);

  // Missing translation falls back to en and caches both
  assert.equal(await loader.load('fr', 'campaigns'), '# Campaigns');
  assert.equal(await loader.load('fr', 'campaigns'), '# Campaigns');
  assert.deepEqual(calls, ['he:overview', 'fr:campaigns', 'en:campaigns']);

  // Completely missing returns null
  assert.equal(await loader.load('en', 'missing'), null);
});
