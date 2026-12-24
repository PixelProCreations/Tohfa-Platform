/**
 * The state the Zone Management screens share, provided by the host component (one instance per
 * visit to /zones). Mobile keeps the same state in one screen component (AdminZoneManagementScreen);
 * here the reads live in signals so each view component draws from them and the URL carries only
 * the view, the zone, the details tab and where a view was opened from.
 *
 * Reads are sent only when the caller holds the permission (fail closed: no permission is the dash,
 * not a 403 on screen); the server still decides (root CLAUDE.md §2.1).
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription, finalize, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  FARMER_LIST_PERMISSION,
  NO_ZONE,
  WAREHOUSE_LIST_PERMISSION,
  ZONE_MANAGE_PERMISSION,
  queryViewState,
  summaryZonesById,
  toFarmerRow,
  toZoneView,
  toZoneViews,
  zoneFarmerCounts,
  type AdminZoneDetailDto,
  type AdminZoneListItemDto,
  type DetailsTab,
  type FarmerListPage,
  type FarmerRowView,
  type FarmerSummaryDto,
  type TransferZoneFarmersBody,
  type UpdateZoneBody,
  type ZoneData,
  type ZoneFarmerData,
  type ZoneView,
  type ZoneWarehouseDto,
} from './zones.logic';
import { ZonesService } from './zones.service';
import { ZONE_STRINGS } from './zones.strings';

/** A farmer list read that follows every page (mobile useFarmersAllPages). */
export class FarmerPool {
  readonly items = signal<FarmerRowView[]>([]);
  readonly loading = signal(false);
  readonly error = signal<unknown>(null);
  readonly hasMore = signal(false);
  /** True once the first page is in and no page remains: the only state in which a count over items is honest. */
  readonly allPagesLoaded = signal(false);
  private sub: Subscription | undefined;
  private key: string | null | undefined;
  private nextCursor: string | null = null;

  constructor(private readonly fetch: (key: string | null, cursor: string | null) => Observable<FarmerListPage>) {}

  /** Starts (or restarts, with `force`) the read for `key`; a second call for the same key is a no-op. */
  load(key: string | null, force = false): void {
    if (!force && this.key === key && (this.loading() || this.allPagesLoaded())) return;
    this.key = key;
    this.items.set([]);
    this.allPagesLoaded.set(false);
    this.hasMore.set(false);
    this.run(null);
  }

  /** Mobile "Show more": continue from the last page read (after a failed page, or while pages remain). */
  loadMore(): void {
    if (this.loading() || !this.hasMore()) return;
    this.run(this.nextCursor);
  }

  retry(): void {
    this.load(this.key ?? null, true);
  }

  dispose(): void {
    this.sub?.unsubscribe();
  }

  private run(cursor: string | null): void {
    this.sub?.unsubscribe();
    this.error.set(null);
    this.loading.set(true);
    this.sub = this.fetch(this.key ?? null, cursor)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (page) => {
          this.items.update((prev) => [...prev, ...page.items.map(toFarmerRow)]);
          this.nextCursor = page.page.nextCursor;
          this.hasMore.set(page.page.hasMore);
          if (!page.page.hasMore) this.allPagesLoaded.set(true);
        },
        error: (err: unknown) => this.error.set(err),
      });
  }
}

export interface ZoneNavParams {
  zone?: string | null | undefined;
  tab?: DetailsTab | undefined;
  from?: ZoneView | null | undefined;
}

export interface ZoneNotice {
  title: string;
  body: string | null;
}

@Injectable()
export class ZonesStore {
  private readonly api = inject(ZonesService);
  private readonly router = inject(Router);
  private readonly rbac = inject(RbacService);

  readonly canManage = this.rbac.can(ZONE_MANAGE_PERMISSION);
  readonly canReadFarmers = this.rbac.can(FARMER_LIST_PERMISSION);
  readonly canReadWarehouses = this.rbac.can(WAREHOUSE_LIST_PERMISSION);

  // ─── URL state (set by the host) ─────────────────────────────────────────
  readonly view = signal<ZoneView>('dashboard');
  readonly zoneId = signal<string | null>(null);
  readonly tab = signal<DetailsTab>('Overview');
  readonly from = signal<ZoneView | null>(null);
  readonly fromDashboard = signal(false);

  // ─── Reads ───────────────────────────────────────────────────────────────
  readonly zonesDto = signal<AdminZoneListItemDto[] | undefined>(undefined);
  readonly zonesLoading = signal(false);
  readonly zonesError = signal<unknown>(null);
  readonly summary = signal<FarmerSummaryDto | undefined>(undefined);
  readonly warehouses = signal<ZoneWarehouseDto[] | undefined>(undefined);
  readonly detail = signal<AdminZoneDetailDto | undefined>(undefined);
  readonly detailError = signal<unknown>(null);

  /** The selected zone's farmers (Details sub-counts, Farmers tab, Zone Farmer List). */
  readonly zoneFarmers = new FarmerPool((zoneId, cursor) => this.api.farmerPages(zoneId, cursor));
  /** Every farmer, for the Assign / Bulk wizards (they need the ones with no zone). */
  readonly allFarmers = new FarmerPool((_key, cursor) => this.api.farmerPages(null, cursor));

  readonly zones = computed<ZoneData[]>(() => toZoneViews(this.zonesDto(), this.summary()));
  readonly zonesReady = computed(() => this.zonesDto() !== undefined);
  readonly zonesState = computed(() =>
    queryViewState({ isLoading: this.zonesLoading(), error: this.zonesError(), itemCount: this.zones().length }),
  );

  /** The selected zone: the list row, plus the detail read (manager) and its farmer list (verified / active). */
  readonly selectedZone = computed<ZoneData>(() => {
    const id = this.zoneId();
    const dto = this.zonesDto()?.find((z) => z.id === id);
    if (dto === undefined) return NO_ZONE;
    const counts = zoneFarmerCounts(this.zoneFarmers.items(), this.zoneFarmers.allPagesLoaded());
    const detail = this.detail();
    return toZoneView(dto, {
      farmersCount: this.zones().find((z) => z.id === dto.id)?.farmersCount ?? null,
      summaryZone: summaryZonesById(this.summary()).get(dto.id),
      detail: detail?.id === dto.id ? detail : undefined,
      verifiedFarmers: counts.verified,
      activeFarmers: counts.active,
    });
  });

  // ─── Shared UI state ─────────────────────────────────────────────────────
  /** The farmer the Transfer Zone button was pressed on (mobile transferSelectedFarmer). */
  readonly transferFarmer = signal<ZoneFarmerData | null>(null);
  /** Report zone filter ('' = all zones); the list's "View Reports" action sets it. */
  readonly reportZone = signal('');
  /** The zone the list's "Assign Farmers" action pre-selects. */
  readonly assignZoneId = signal('');
  readonly notice = signal<ZoneNotice | null>(null);
  /** The Assign Farmers wizard step and the Bulk Assignment step: the header Back steps back through them (mobile). */
  readonly assignStep = signal<1 | 2 | 3 | 4>(1);
  readonly bulkStep = signal<1 | 2>(1);

  private subs: Subscription[] = [];
  private detailFor: string | null = null;

  loadZones(): void {
    this.zonesLoading.set(true);
    this.zonesError.set(null);
    this.subs.push(
      this.api
        .list()
        .pipe(finalize(() => this.zonesLoading.set(false)))
        .subscribe({ next: (z) => this.zonesDto.set(z), error: (e: unknown) => this.zonesError.set(e) }),
    );
    if (this.canReadFarmers) {
      this.subs.push(this.api.farmerSummary().subscribe({ next: (s) => this.summary.set(s), error: () => this.summary.set(undefined) }));
    }
  }

  /** GET /warehouses once, on the views that need code and type (dashboard, details, mapping). */
  loadWarehouses(): void {
    if (!this.canReadWarehouses || this.warehouses() !== undefined) return;
    const acc: ZoneWarehouseDto[] = [];
    this.subs.push(
      this.api.warehousePages().subscribe({
        next: (page) => acc.push(...page.items),
        complete: () => this.warehouses.set(acc.map((w) => ({ id: w.id, code: w.code, name: w.name, type: w.type, isActive: w.isActive }))),
        error: () => this.warehouses.set(undefined),
      }),
    );
  }

  /** GET /admin/zones/{id} for the manager, once per zone. */
  loadDetail(id: string | null, force = false): void {
    if (id === null || (!force && id === this.detailFor)) return;
    this.detailFor = id;
    this.detail.set(undefined);
    this.detailError.set(null);
    this.subs.push(this.api.get(id).subscribe({ next: (d) => this.detail.set(d), error: (e: unknown) => this.detailError.set(e) }));
  }

  loadZoneFarmers(zoneId: string | null): void {
    if (zoneId === null || !this.canReadFarmers) return;
    this.zoneFarmers.load(zoneId);
  }

  loadAllFarmers(): void {
    if (!this.canReadFarmers) return;
    this.allFarmers.load(null);
  }

  update(id: string, body: UpdateZoneBody): Observable<AdminZoneDetailDto> {
    return this.api.update(id, body);
  }

  transfer(sourceZoneId: string, body: TransferZoneFarmersBody): Observable<{ transferredCount: number }> {
    return this.api.transferFarmers(sourceZoneId, body);
  }

  /** After a successful write: the list, the counts and the detail are read again. */
  refreshAfterWrite(zoneId: string): void {
    this.loadZones();
    this.loadDetail(zoneId, true);
    this.zoneFarmers.load(zoneId, true);
  }

  /** Zone changes the server has no endpoint for: say so, change nothing (mobile notifyUnavailable). */
  notifyUnavailable(): void {
    this.notice.set({ title: ZONE_STRINGS['zones.unavailable.title'], body: ZONE_STRINGS['zones.unavailable.body'] });
  }

  /** Navigate inside the module. Each forward step is a browser history entry, as a route change would be. */
  go(view: ZoneView, params: ZoneNavParams = {}, replace = false): void {
    const zone = params.zone === undefined ? this.zoneId() : params.zone;
    const queryParams: Record<string, string> = { view };
    if (zone !== null && zone !== '') queryParams['zone'] = zone;
    if (params.tab !== undefined && params.tab !== 'Overview') queryParams['tab'] = params.tab;
    if (params.from !== undefined && params.from !== null) queryParams['from'] = params.from;
    void this.router.navigate(['/zones'], { queryParams, replaceUrl: replace });
  }

  leaveModule(): void {
    void this.router.navigate(['/dashboard']);
  }

  dispose(): void {
    for (const s of this.subs) s.unsubscribe();
    this.zoneFarmers.dispose();
    this.allFarmers.dispose();
  }
}
