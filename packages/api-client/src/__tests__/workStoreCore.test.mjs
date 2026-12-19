import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WORK_POLL_INTERVAL_MS,
  WORK_MIN_POLL_GAP_MS,
  WORK_ITEM_POLL_TIMEOUT_MS,
  isItemWorkPending,
  summarizeWorkJobs,
  pruneCompletedWorkJobs,
} from '../index.js';

test('work store polling constants match canonical values', () => {
  assert.equal(WORK_POLL_INTERVAL_MS, 3000);
  assert.equal(WORK_MIN_POLL_GAP_MS, 2500);
  assert.equal(WORK_ITEM_POLL_TIMEOUT_MS, 45000);
});

test('isItemWorkPending detects matte, group, and reconstruction states', () => {
  assert.equal(isItemWorkPending({ id: '1', clean_image_status: 'pending' }), true);
  assert.equal(isItemWorkPending({ id: '1', clean_image_status: 'pending', clean_image_url: 'https://cdn/c.png' }), false);
  assert.equal(isItemWorkPending({ id: '2', group_analysis_status: 'pending' }), true);
  assert.equal(isItemWorkPending({ id: '3', needs_reconstruction: true, reconstruction_metadata: { status: 'in_progress' } }), true);
  assert.equal(isItemWorkPending({ id: '4', clean_image_status: 'ready' }), false);
});

test('summarizeWorkJobs and pruneCompletedWorkJobs track and clean jobs', () => {
  const jobs = [
    { id: 'a', status: 'pending' },
    { id: 'b', status: 'running' },
    { id: 'c', status: 'completed' },
    { id: 'd', status: 'failed' },
  ];
  assert.deepEqual(summarizeWorkJobs(jobs), { activeCount: 2, completedCount: 1, failedCount: 1 });
  assert.deepEqual(pruneCompletedWorkJobs(jobs).map((j) => j.id), ['a', 'b']);
});
