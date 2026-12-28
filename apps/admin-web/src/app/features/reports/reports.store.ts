/**
 * What the Reports views share while the module is open: the period and warehouse chosen on the operational hub, the
 * reports loaded for them, the warehouse names and the builder's fields. Provided by ReportsComponent, so everything is
 * dropped on leaving.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { REPORT_PARTS, reportRequest, type ReportPart, type SalesChannel } from './reports-api.logic';
import { DEFAULT_FIELDS } from './reports-builder.logic';
import type { LoadedReports } from './reports-data.logic';
import { presetRange, type ReportPreset } from './reports-periods.logic';
import { PERM, canRead } from './reports-views.logic';
import { ReportsService } from './reports.service';
import { rt } from './reports.strings';
import type { ReportDtos, WarehouseDto } from './reports.types';

type ReportResources = { readonly [P in ReportPart]: Resource<ReportDtos[P]> };

@Injectable()
export class ReportsStore {
  private readonly api = inject(ReportsService);
  private readonly rbac = inject(RbacService);

  readonly can = (code: string): boolean => this.rbac.can(code);
  readonly canRead = (part: ReportPart): boolean => canRead(part, this.can);

  readonly preset = signal<ReportPreset>('Today');
  /** '' is every warehouse of the caller. */
  readonly warehouseId = signal('');
  readonly range = computed(() => presetRange(this.preset()));

  readonly reports: ReportResources = {
    sales: new Resource(),
    inventory: new Resource(),
    receiving: new Resource(),
    customers: new Resource(),
    cashTopups: new Resource(),
    revenue: new Resource(),
    expenses: new Resource(),
    returns: new Resource(),
  };
  readonly loaded = computed<LoadedReports>(() => ({
    sales: this.reports.sales.data(),
    inventory: this.reports.inventory.data(),
    receiving: this.reports.receiving.data(),
    customers: this.reports.customers.data(),
    cashTopups: this.reports.cashTopups.data(),
    revenue: this.reports.revenue.data(),
    expenses: this.reports.expenses.data(),
    returns: this.reports.returns.data(),
  }));

  readonly warehouses = new Resource<readonly WarehouseDto[]>();
  private readonly names = computed(() => new Map((this.warehouses.data() ?? []).map((w) => [w.id, w.name])));
  /** Only a caller who may list the warehouses picks one; the server confines everyone else. */
  readonly mayPickWarehouse = (): boolean => this.can(PERM.warehouses);

  /** The report being put together; it is never saved. */
  readonly fields = signal<readonly string[]>(DEFAULT_FIELDS);

  /** Reads one report for the chosen period and warehouse, if the caller holds its code. */
  load<P extends ReportPart>(part: P, channel: SalesChannel = ''): void {
    if (!this.canRead(part)) return;
    const filters = { range: this.range(), warehouseId: this.warehouseId(), channel };
    this.reports[part].load(JSON.stringify(reportRequest(part, filters)), () => this.api.report(part, filters));
  }

  loadAll(parts: readonly ReportPart[] = REPORT_PARTS): void {
    for (const part of parts) this.load(part);
  }

  /** A permitted report whose first answer is still on its way. */
  waiting(parts: readonly ReportPart[] = REPORT_PARTS): boolean {
    return parts.some((part) => this.canRead(part) && this.reports[part].data() === undefined && this.reports[part].error() === null);
  }

  loadWarehouses(): void {
    if (this.mayPickWarehouse()) this.warehouses.ensure('warehouses', () => this.api.warehouses());
  }

  warehouseName(id: string): string {
    return this.names().get(id) ?? NO_VALUE;
  }

  /** "Ooty · 2026-12-01 to 2026-12-28" */
  rangeSubtitle(): string {
    return rt('reports.rangeSubtitle', { warehouse: this.scopeName(), ...this.range() });
  }

  /** The finance reports are never narrowed to the chosen warehouse. */
  financeSubtitle(): string {
    return this.mayPickWarehouse() ? rt('reports.finance.scopeSubtitle', { ...this.range() }) : this.rangeSubtitle();
  }

  scopeName(): string {
    if (!this.mayPickWarehouse()) return rt('reports.scope.myWarehouse');
    return this.warehouseId() === '' ? rt('reports.scope.allWarehouses') : this.warehouseName(this.warehouseId());
  }
}
