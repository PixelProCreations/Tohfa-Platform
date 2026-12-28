/** Warehouse Operations (mobile WarehouseOpsReportScreen). Turnover and the comparison have no endpoint; the export is disabled. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { totalBatches } from './reports-data.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { presetRange } from './reports-periods.logic';
import { PERM } from './reports-views.logic';
import { capacityText, opsKpis, telemetryRows, totalCapacity, type PendingTransfers } from './reports-warehouse.logic';
import { ReportsService } from './reports.service';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';
import type { InventoryReportDto, WarehouseCapacityDto } from './reports.types';

@Component({
  selector: 'tohfa-rp-warehouse',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.ops.title')" [subtitle]="t('reports.web.ops.subtitle')">
      <button type="button" class="btn" disabled data-testid="reports.ops.export" [title]="t('wiringReports.reports.exportUnavailable')">{{ t('reports.web.export') }}</button>
    </tohfa-rp-header>
    <p class="ck-note ck-note-unavailable">{{ t('wiringReports.reports.exportUnavailable') }}</p>

    <div class="pc-toolbar">
      <label class="field">
        <span class="label">{{ t('reports.web.ops.facility') }}</span>
        <select class="select pc-filter-select" data-testid="reports.ops.warehouse" (change)="select($event)">
          <option value="" [selected]="selectedId() === ''">{{ t('reports.scope.allWarehouses') }}</option>
          @for (w of warehouses(); track w.id) {
            <option [value]="w.id" [selected]="w.id === selectedId()">{{ w.name }}</option>
          }
        </select>
      </label>
      <span class="pc-count-pill">{{ scope() }}</span>
      <span class="caption" data-testid="reports.ops.capacity">{{ t('reports.web.ops.totalCapacity', { value: capacity() }) }}</span>
    </div>

    @if (error(); as err) {
      <tohfa-pr-gate [ready]="false" [error]="err" (retry)="retry()"></tohfa-pr-gate>
    } @else if (loading()) {
      <tohfa-pr-gate [ready]="false" [error]="null"></tohfa-pr-gate>
    } @else {
      <tohfa-rp-kpis [kpis]="kpis()"></tohfa-rp-kpis>
      @if (selected(); as w) {
        <section class="card fin-note" data-testid="reports.ops.telemetry">
          <h2 class="section-title">{{ t('reports.web.ops.telemetry', { code: w.code }) }}</h2>
          <tohfa-fin-rows [rows]="telemetry()"></tohfa-fin-rows>
        </section>
      }
    }
    <div class="rp-breakdowns">
      <section class="card">
        <h2 class="section-title pc-flush">{{ t('reports.web.ops.turnoverChart') }}</h2>
        <p class="caption rp-chart-empty">{{ t('reports.web.ops.turnoverUnavailable') }}</p>
      </section>
      <section class="card">
        <h2 class="section-title pc-flush">{{ t('reports.web.ops.comparison') }}</h2>
        <p class="caption rp-chart-empty">{{ t('reports.web.ops.comparisonUnavailable') }}</p>
      </section>
    </div>
  `,
})
export class ReportsWarehouseComponent {
  private readonly api = inject(ReportsService);
  private readonly store = inject(ReportsStore);
  readonly t = rt;

  readonly selectedId = signal('');
  private readonly capacityOf = new Resource<WarehouseCapacityDto>();
  private readonly transfers = new Resource<PendingTransfers>();
  private readonly inventory = new Resource<InventoryReportDto>();

  readonly warehouses = computed(() => this.store.warehouses.data() ?? []);
  readonly selected = computed(() => this.warehouses().find((w) => w.id === this.selectedId()));
  readonly scope = computed(() => {
    const selected = this.selected();
    if (selected !== undefined) return selected.code;
    const count = this.warehouses().length;
    return count === 0 ? NO_VALUE : rt('reports.web.ops.warehouses', { count });
  });
  readonly capacity = computed(() => {
    const selected = this.selected();
    return selected === undefined ? totalCapacity(this.warehouses()) : capacityText(this.capacityOf.data()?.capacityKg ?? selected.capacityKg);
  });
  private readonly stock = computed(() => {
    const report = this.inventory.data();
    return report && { crops: report.items.length, batches: totalBatches(report) };
  });
  readonly kpis = computed(() => opsKpis(this.transfers.data(), this.stock()?.batches));
  readonly telemetry = computed(() => telemetryRows(this.capacityOf.data(), this.stock()));

  private readonly resources = [this.store.warehouses, this.transfers, this.inventory, this.capacityOf];
  readonly error = computed(() => this.resources.map((r) => r.error()).find((err) => err !== null) ?? null);
  readonly loading = computed(() => this.resources.some((r) => r.loading() && r.data() === undefined));

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        const id = this.selectedId();
        untracked(() => this.load(id));
      },
      { allowSignalWrites: true },
    );
  }

  select(event: Event): void {
    this.selectedId.set(inputValue(event));
  }

  retry(): void {
    for (const resource of this.resources) if (resource.error() !== null) resource.reload();
  }

  private load(id: string): void {
    if (this.store.can(PERM.transfers)) this.transfers.load(id, () => this.api.pendingTransfers(id));
    if (this.store.can(PERM.inventory)) this.inventory.load(id, () => this.api.report('inventory', { range: presetRange('Today'), warehouseId: id }));
    if (id === '') this.capacityOf.clear();
    else if (this.store.can(PERM.capacity)) this.capacityOf.load(id, () => this.api.capacity(id));
  }
}
