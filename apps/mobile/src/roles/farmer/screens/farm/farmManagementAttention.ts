/**
 * Pure attention-module computation for FarmManagementScreen.
 *
 * Kept free of react-native imports so both screen rendering and plain-Node
 * vitest unit tests verify exact counts, priority ordering, and targets
 * without inventing alerts while endpoints are still loading (`null`) or failed.
 */

export type AttentionModuleId = 'diary' | 'workforce' | 'livestock' | 'certifications';

export interface AttentionModuleItem {
  id: AttentionModuleId;
  /** Number of pending items / alerts driving this module's attention state. */
  pendingCount: number;
}

export interface FarmAttentionInputs {
  /** Number of farm diary entries logged today (`null` = loading/failed). */
  todayDiaryCount: number | null;
  /** Today's roster vs. checked-in worker count (`null` = loading/failed). */
  workforceToday: { checkedIn: number; total: number } | null;
  /** Active animals & active withdrawal alerts (`null` = loading/failed). */
  livestockSummary: { activeCount: number; withdrawalAlertCount: number } | null;
  /** Expired or expiring-soon certificates (`null` = loading/failed). */
  certAlertCount: number | null;
}

/**
 * Returns the ordered list of farm modules that genuinely need attention today
 * based on loaded server state. Unloaded or failed (`null`) inputs are never
 * fabricated into alerts.
 */
export function computeFarmAttentionModules(inputs: FarmAttentionInputs): AttentionModuleItem[] {
  const items: AttentionModuleItem[] = [];

  if (inputs.todayDiaryCount !== null && inputs.todayDiaryCount === 0) {
    items.push({ id: 'diary', pendingCount: 1 });
  }

  if (
    inputs.workforceToday !== null &&
    inputs.workforceToday.total > 0 &&
    inputs.workforceToday.checkedIn < inputs.workforceToday.total
  ) {
    items.push({
      id: 'workforce',
      pendingCount: inputs.workforceToday.total - inputs.workforceToday.checkedIn,
    });
  }

  if (inputs.livestockSummary !== null && inputs.livestockSummary.withdrawalAlertCount > 0) {
    items.push({
      id: 'livestock',
      pendingCount: inputs.livestockSummary.withdrawalAlertCount,
    });
  }

  if (inputs.certAlertCount !== null && inputs.certAlertCount > 0) {
    items.push({
      id: 'certifications',
      pendingCount: inputs.certAlertCount,
    });
  }

  return items;
}

/** Counts active animals with an active withdrawal window (`withdrawalUntil >= todayIso`). */
export function isWithdrawalActiveOn(withdrawalUntil: string | null | undefined, todayIso: string): boolean {
  if (!withdrawalUntil) return false;
  return withdrawalUntil >= todayIso;
}
