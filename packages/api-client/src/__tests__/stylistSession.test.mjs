import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isFallbackStylistReply,
  classifyStylistError,
  createStylistSessionStore,
} from '../index.js';

test('isFallbackStylistReply catches EN, HE, and properly spelled AR fallback replies', () => {
  assert.equal(isFallbackStylistReply('I had trouble putting that recommendation together.'), true);
  assert.equal(isFallbackStylistReply('התקשיתי בהרכבת ההמלצה'), true);
  assert.equal(isFallbackStylistReply('حدثت مشكلة في إعداد التوصية'), true);
  assert.equal(isFallbackStylistReply('משكلة في إعداد التوصية'), false);
  assert.equal(isFallbackStylistReply('Try a navy blazer with white sneakers.'), false);
});

test('classifyStylistError detects 402 quota errors and generic failures', () => {
  const q1 = classifyStylistError({ response: { status: 402, data: { detail: 'Insufficient credits' } } });
  assert.equal(q1.isQuotaExceeded, true);
  assert.equal(q1.status, 402);

  const q2 = classifyStylistError({ response: { status: 400, data: { detail: { code: 'insufficient_credits', message: 'No credits left' } } } });
  assert.equal(q2.isQuotaExceeded, true);
  assert.equal(q2.detail, 'No credits left');

  const g = classifyStylistError({ response: { status: 500, data: { detail: 'Boom' } } });
  assert.equal(g.isQuotaExceeded, false);
  assert.equal(g.detail, 'Boom');
});

test('createStylistSessionStore caches sessions, deduplicates prewarm, and supports rollback', async () => {
  let sessionCalls = 0;
  let historyCalls = 0;
  const mockApi = {
    async stylistSessions() {
      sessionCalls++;
      return { sessions: [{ id: 's1', title: 'Morning' }] };
    },
    async stylistHistory(sid) {
      historyCalls++;
      return {
        session_id: sid,
        messages: [{ id: 'm1', role: 'user', transcript: 'Hi', assistant_payload: null }],
      };
    },
  };

  const store = createStylistSessionStore({ api: mockApi, freshMs: 60_000 });
  await Promise.all([store.prewarm(), store.prewarm()]);
  assert.equal(sessionCalls, 1);
  assert.equal(historyCalls, 1);
  assert.equal(store.getSnapshot().activeSessionId, 's1');

  // Fresh cache skips re-fetch
  await store.prewarm();
  assert.equal(sessionCalls, 1);

  // Optimistic message add -> replace -> rollback
  store.addMessage('s1', { id: 'tmp-1', role: 'user', transcript: 'Voice note' });
  assert.equal(store.getSnapshot().messagesBySession.s1.length, 2);

  store.replaceMessage('s1', 'tmp-1', { id: 'srv-1', role: 'user', transcript: 'Transcribed' });
  assert.equal(store.getSnapshot().messagesBySession.s1[1].id, 'srv-1');

  store.rollbackMessage('s1', 'srv-1');
  assert.equal(store.getSnapshot().messagesBySession.s1.length, 1);
});
