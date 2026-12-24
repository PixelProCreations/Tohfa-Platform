/**
 * Crop insights for the Harvest Forecast & Crop Insights screen: the exact
 * number of crop records in each status, within the caller's scope and the
 * screen's farmer / zone / crop filters.
 *
 * Source: GET /admin/produce/records (docs/openapi.yaml listProduceRecords,
 * produce.calendar.view_consolidated, BR-142), once per status with
 * `limit=1&includeTotal=true`, reading only `page.total`. The server counts,
 * so the figures are exact rather than a tally of whatever page was loaded.
 *
 * Why not /farmers/me/crop-planning-insight: that aggregator is the calling
 * FARMER's own (farmer.crops.view_own). There is no admin crop-insight
 * endpoint; richer insights (season trends, yield accuracy) need one first.
 *
 * Read-only, so no Idempotency-Key.
 */
import { adminGet } from './http';
import { useAdminQuery } from './hooks';
import { PRODUCE_MODULE } from './produce';
import { adminKeys } from './queryKeys';
import { PRODUCE_RECORD_STATUSES, type ProduceRecordListPage, type ProduceRecordStatus } from './w5ProduceRecords';

export type ProduceStatusCounts = Record<ProduceRecordStatus, number>;

export interface ProduceStatusCountFilters {
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
}

async function countOneStatus(
  filters: ProduceStatusCountFilters,
  status: ProduceRecordStatus,
  signal?: AbortSignal,
): Promise<number> {
  const page = await adminGet<ProduceRecordListPage>(
    '/admin/produce/records',
    { farmerId: filters.farmerId, zoneId: filters.zoneId, cropId: filters.cropId, status, limit: 1, includeTotal: 'true' },
    signal,
  );
  const total = page.page.total;
  // A missing total is a contract break, not "zero records": surface it as an error instead of showing 0.
  if (typeof total !== 'number') throw new Error('produce record count missing page.total');
  return total;
}

export async function countProduceRecordsByStatus(
  filters: ProduceStatusCountFilters,
  signal?: AbortSignal,
): Promise<ProduceStatusCounts> {
  const totals = await Promise.all(PRODUCE_RECORD_STATUSES.map((s) => countOneStatus(filters, s, signal)));
  const counts = {} as ProduceStatusCounts;
  PRODUCE_RECORD_STATUSES.forEach((s, i) => {
    counts[s] = totals[i] ?? 0;
  });
  return counts;
}

export function produceStatusCountsKey(filters: ProduceStatusCountFilters) {
  return adminKeys.scoped(PRODUCE_MODULE, undefined, {
    resource: 'statusCounts',
    farmerId: filters.farmerId ?? null,
    zoneId: filters.zoneId ?? null,
    cropId: filters.cropId ?? null,
  });
}

export function useProduceStatusCounts(filters: ProduceStatusCountFilters, options: { enabled?: boolean | undefined } = {}) {
  return useAdminQuery(produceStatusCountsKey(filters), (signal) => countProduceRecordsByStatus(filters, signal), options);
}
