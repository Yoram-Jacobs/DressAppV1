/**
 * Shared pure Work Store Core for DressApp Web and Mobile (ADR-0036).
 *
 * Centralizes background-job polling thresholds, pending-item detection,
 * job counters, and terminal-job pruning with zero DOM/RN dependencies.
 */

export const WORK_POLL_INTERVAL_MS = 3000;
export const WORK_MIN_POLL_GAP_MS = 2500;
export const WORK_ITEM_POLL_TIMEOUT_MS = 45 * 1000;

/**
 * Determine whether a closet item still has active background AI work in flight.
 * @param {Record<string, any> | null | undefined} item
 * @returns {boolean}
 */
export function isItemWorkPending(item) {
  if (!item || !item.id) return false;
  const isCleanPending = item.clean_image_status === 'pending' && !item.clean_image_url;
  const isGroupPending = item.group_analysis_status === 'pending';
  const reconStatus = item.reconstruction_metadata?.status;
  const isReconPending = Boolean(
    item.needs_reconstruction &&
    !item.clean_image_url &&
    !item.reconstructed_image_url &&
    (reconStatus === 'pending' || reconStatus === 'in_progress')
  );
  return isCleanPending || isGroupPending || isReconPending;
}

/**
 * Count active, completed, and failed background jobs.
 * @param {Array<{ status?: string }>} jobs
 * @returns {{ activeCount: number, completedCount: number, failedCount: number }}
 */
export function summarizeWorkJobs(jobs) {
  let activeCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  for (const j of Array.isArray(jobs) ? jobs : []) {
    if (!j) continue;
    if (j.status === 'pending' || j.status === 'running') activeCount += 1;
    else if (j.status === 'completed') completedCount += 1;
    else if (j.status === 'failed') failedCount += 1;
  }
  return { activeCount, completedCount, failedCount };
}

/**
 * Keep only in-flight (`pending` or `running`) jobs.
 * @param {Array<{ status?: string }>} jobs
 * @returns {Array<{ status?: string }>}
 */
export function pruneCompletedWorkJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : []).filter(
    (j) => j && (j.status === 'pending' || j.status === 'running')
  );
}
