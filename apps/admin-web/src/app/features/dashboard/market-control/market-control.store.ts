/**
 * The Market Control data (BR-296): every active warehouse's effective status and schedules, and the writes, which fan
 * out to all of them. Provided by the card, so the schedule form reads the same overview. The routes take no
 * Idempotency-Key (docs/openapi.yaml).
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject } from '@angular/core';
import { firstValueFrom, from, type Observable } from 'rxjs';
import { RbacService } from '../../../core/rbac.service';
import { Resource } from '../../produce/produce.resource';
import {
  MARKET_MANAGE,
  marketUrl,
  runFanOut,
  type CreateMarketScheduleBody,
  type FanOutSummary,
  type MarketScheduleDto,
  type MarketStatusDto,
  type ScheduleGroupMember,
  type SetMarketStatusBody,
} from './market-control.logic';

const PAGE_SIZE = 100;

interface WarehouseRef {
  id: string;
  name: string;
  isActive: boolean;
}

export interface MarketOverview {
  /** Every active warehouse, in the server's order: writes go to all of them, loaded or not. */
  warehouseIds: string[];
  statuses: MarketStatusDto[];
  schedules: MarketScheduleDto[];
  failedNames: string[];
}

/** Rejects only when no warehouse accepted the write; a partial success is a summary. */
async function fanOutOrThrow<T>(ids: readonly string[], fn: (id: string) => Promise<T>): Promise<FanOutSummary> {
  const summary = await runFanOut(ids, fn);
  if (summary.outcome === 'NONE' && summary.total > 0) throw summary.firstError;
  return summary;
}

@Injectable()
export class MarketControlStore {
  private readonly http = inject(HttpClient);
  readonly canManage = inject(RbacService).can(MARKET_MANAGE);

  private readonly overview = new Resource<MarketOverview>();
  /** A failed refetch hides the old answer: the badge is never a guess. */
  readonly data = computed(() => (this.overview.error() === null ? this.overview.data() : undefined));
  readonly error = this.overview.error;
  readonly warehouseIds = computed(() => this.data()?.warehouseIds ?? []);

  /** Without the permission nothing is requested. */
  load(): void {
    if (this.canManage) this.overview.load('overview', () => from(this.fetchOverview()));
  }

  setStatus(body: SetMarketStatusBody): Promise<FanOutSummary> {
    return this.write(fanOutOrThrow(this.warehouseIds(), (id) => this.send(this.http.post(marketUrl(id, 'market-status'), body))));
  }

  createSchedule(body: CreateMarketScheduleBody): Promise<FanOutSummary> {
    return this.write(fanOutOrThrow(this.warehouseIds(), (id) => this.send(this.http.post(marketUrl(id, 'market-schedules'), body))));
  }

  /** Every warehouse's copy of one row. By schedule id: a warehouse can hold two identical copies. */
  deleteSchedules(members: readonly ScheduleGroupMember[]): Promise<FanOutSummary> {
    const warehouseOf = new Map(members.map((m) => [m.scheduleId, m.warehouseId]));
    return this.write(
      fanOutOrThrow([...warehouseOf.keys()], (id) => this.send(this.http.delete(marketUrl(warehouseOf.get(id) ?? '', 'market-schedules', id)))),
    );
  }

  /** Refetched whatever happened, so the card shows the real state. */
  private async write(result: Promise<FanOutSummary>): Promise<FanOutSummary> {
    try {
      return await result;
    } finally {
      this.overview.reload();
    }
  }

  private send(request: Observable<unknown>): Promise<unknown> {
    return firstValueFrom(request);
  }

  private async fetchOverview(): Promise<MarketOverview> {
    const warehouses = await this.activeWarehouses();
    const results = await Promise.allSettled(
      warehouses.map(async ({ id }) => {
        const [status, schedules] = await Promise.all([
          firstValueFrom(this.http.get<MarketStatusDto>(marketUrl(id, 'market-status'))),
          firstValueFrom(this.http.get<{ items: MarketScheduleDto[] }>(marketUrl(id, 'market-schedules'))),
        ]);
        return { status, schedules: schedules.items };
      }),
    );
    const loaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed !== undefined && loaded.length === 0) throw failed.reason;
    return {
      warehouseIds: warehouses.map((w) => w.id),
      statuses: loaded.map((l) => l.status),
      schedules: loaded.flatMap((l) => l.schedules),
      failedNames: warehouses.filter((_, i) => results[i]?.status === 'rejected').map((w) => w.name),
    };
  }

  private async activeWarehouses(): Promise<WarehouseRef[]> {
    const all: WarehouseRef[] = [];
    for (let page = 1; ; page += 1) {
      const answer = await firstValueFrom(
        this.http.get<{ items: WarehouseRef[]; total: number }>('/v1/warehouses', { params: { isActive: true, page, pageSize: PAGE_SIZE } }),
      );
      all.push(...answer.items);
      if (answer.items.length === 0 || all.length >= answer.total) return all.filter((w) => w.isActive);
    }
  }
}
