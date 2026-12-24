/**
 * Settings > "System Settings & Audit Log", ported from the final Super Admin mobile flow
 * (origin/Dev: apps/mobile/src/roles/admin/screens/dashboard/SystemSettingsFlow.tsx). This
 * component only hosts navigation between the sub-screens and owns the audit-log query; each
 * sub-screen's docblock says what is live and what is the dash.
 *
 * Live: the Audit Log list, its detail and its filters (GET /v1/admin/audit-log, auditlog.view).
 * Everything else has no endpoint yet and is drawn in full with the dash and disabled writes:
 * System Configuration, Integration Keys (list / add / detail / edit) and Emergency Database Export.
 * Downloads, clipboard and the raw export are host callbacks on mobile; the console passes none, so
 * those controls (and the Export Audit Log hub row) are drawn disabled, as mobile draws them.
 *
 * The screen lives in a signal (mobile useState) with mobile's Back targets; Back on the hub emits
 * `exit` for the Settings host.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../../core/rbac.service';
import { CustomerPageHeaderComponent } from '../../customers/customers-parts.component';
import { errorMessage } from '../../customers/customers.logic';
import { AuditLogService } from './audit-log.service';
import { AuditLogDetailComponent, AuditLogFilterComponent, AuditLogListComponent } from './audit-log.component';
import {
  IntegrationDetailComponent,
  IntegrationFormComponent,
  IntegrationKeysComponent,
} from './integration-keys.component';
import { EmergencyExportComponent, SystemConfigurationComponent } from './system-config.component';
import { SYSTEM_SETTINGS_STYLES } from './system-settings-parts.component';
import {
  DEFAULT_APPLIED_AUDIT_FILTERS,
  NO_INTEGRATIONS,
  SYSTEM_SETTINGS_CODES,
  applyAuditFilters,
  backTarget,
  distinctValues,
  hubRows,
  toAuditLogRow,
  type AppliedAuditFilters,
  type AuditFilterDraft,
  type AuditLogRow,
  type HubRowId,
  type HubRowView,
  type IntegrationKeyView,
  type SystemSettingsScreen,
} from './system-settings.logic';
import { sst, type SaSettingsStringKey } from './system-settings.strings';

export type SystemSettingsEntryScreen = 'hub' | 'config' | 'audit_logs' | 'integration_keys' | 'emergency_export';

/** The code an entry screen needs; without it the flow opens on the hub (mobile ENTRY_CODE). */
const ENTRY_CODE: Record<SystemSettingsEntryScreen, string | null> = {
  hub: null,
  config: SYSTEM_SETTINGS_CODES.config,
  audit_logs: SYSTEM_SETTINGS_CODES.auditView,
  integration_keys: SYSTEM_SETTINGS_CODES.integrationKeys,
  emergency_export: SYSTEM_SETTINGS_CODES.dbExport,
};

const HUB_TARGET: Record<HubRowId, SystemSettingsScreen | null> = {
  config: 'config',
  auditLog: 'audit_logs',
  // Mobile runs the host's export callback; there is none here, so the row is disabled.
  exportAuditLog: null,
  integrationKeys: 'integration_keys',
  emergencyExport: 'emergency_export',
};

@Component({
  selector: 'tohfa-system-settings-flow',
  standalone: true,
  imports: [
    CommonModule,
    CustomerPageHeaderComponent,
    AuditLogListComponent,
    AuditLogDetailComponent,
    AuditLogFilterComponent,
    SystemConfigurationComponent,
    EmergencyExportComponent,
    IntegrationKeysComponent,
    IntegrationFormComponent,
    IntegrationDetailComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES],
  template: `
    <ng-container [ngSwitch]="screen()">
      <tohfa-system-configuration *ngSwitchCase="'config'" (back)="goBack()" />

      <tohfa-audit-log-list
        *ngSwitchCase="'audit_logs'"
        [rows]="rows()"
        [loading]="loading()"
        [loadingMore]="loadingMore()"
        [hasMore]="hasMore()"
        [error]="errorText()"
        (back)="goBack()"
        (openFilter)="screen.set('filter_logs')"
        (clearFilters)="setFilters(defaultFilters)"
        (openDetail)="openLog($event)"
        (loadMore)="loadMore()"
        (retry)="reload()"
      />

      <tohfa-audit-log-detail *ngSwitchCase="'log_details'" [row]="selectedLog()" (back)="goBack()" />

      <tohfa-audit-log-filter
        *ngSwitchCase="'filter_logs'"
        [initial]="filters()"
        [actionOptions]="seenActions()"
        [moduleOptions]="seenModules()"
        (back)="goBack()"
        (apply)="applyFilters($event)"
      />

      <tohfa-integration-keys
        *ngSwitchCase="'integration_keys'"
        [items]="integrations"
        (back)="goBack()"
        (add)="screen.set('add_integration')"
        (open)="openIntegration($event)"
      />

      <tohfa-integration-form *ngSwitchCase="'add_integration'" mode="add" [integration]="null" (back)="goBack()" />

      <tohfa-integration-detail
        *ngSwitchCase="'integration_detail'"
        [integration]="selectedIntegration()"
        (back)="goBack()"
        (edit)="screen.set('edit_integration')"
      />

      <tohfa-integration-form *ngSwitchCase="'edit_integration'" mode="edit" [integration]="selectedIntegration()" (back)="goBack()" />

      <tohfa-emergency-export *ngSwitchCase="'emergency_export'" (back)="goBack()" />

      <ng-container *ngSwitchDefault>
        <tohfa-customer-page-header [title]="s('saSettings.hub.title')" icon="admin_panel_settings" [backText]="s('saSettings.common.back')" (back)="goBack()" />
        <section class="st-panel">
          <div class="st-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>{{ s('saSettings.hub.section') }}</h2>
          </div>
          <button *ngFor="let row of hub()" type="button" class="menu-row" [disabled]="!row.enabled" (click)="openHub(row)">
            <span class="menu-row-icon" aria-hidden="true"><span class="material-symbols-outlined">{{ row.icon }}</span></span>
            <span class="menu-row-text">
              <span class="menu-row-title block">{{ s(row.title) }}</span>
              <span class="menu-row-sub block">{{ s(row.subtitle) }}</span>
            </span>
            <span class="material-symbols-outlined menu-row-chevron" aria-hidden="true">chevron_right</span>
          </button>
        </section>
      </ng-container>
    </ng-container>
  `,
})
export class SystemSettingsFlowComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly api = inject(AuditLogService);
  private readonly destroyRef = inject(DestroyRef);

  /** Optional deep entry (mobile `initialScreen`); falls back to the hub without its code. */
  @Input() initialScreen: SystemSettingsEntryScreen = 'hub';
  /** Back pressed on the hub. */
  @Output() readonly exit = new EventEmitter<void>();

  readonly screen = signal<SystemSettingsScreen>('hub');
  readonly filters = signal<AppliedAuditFilters>(DEFAULT_APPLIED_AUDIT_FILTERS);
  readonly selectedLog = signal<AuditLogRow | null>(null);
  readonly selectedIntegration = signal<IntegrationKeyView | null>(null);
  readonly seenActions = signal<string[]>([]);
  readonly seenModules = signal<string[]>([]);

  // Audit list state (mobile useCursorList over useInfiniteQuery).
  readonly rows = signal<AuditLogRow[]>([]);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly hasMore = signal(false);
  private readonly error = signal<unknown>(null);
  readonly errorText = computed(() => (this.error() === null ? null : errorMessage(this.error())));
  /** True once the current filters' first page has been requested. */
  private loadedFor: AppliedAuditFilters | null = null;
  private sub: Subscription | undefined;

  readonly hub = computed<HubRowView[]>(() => hubRows((code) => this.rbac.can(code)));
  readonly integrations = NO_INTEGRATIONS;
  readonly defaultFilters = DEFAULT_APPLIED_AUDIT_FILTERS;
  readonly s = (key: SaSettingsStringKey): string => sst(key);

  constructor() {
    this.destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  ngOnInit(): void {
    const code = ENTRY_CODE[this.initialScreen];
    this.go(code === null || this.rbac.can(code) ? this.initialScreen : 'hub');
  }

  goBack(): void {
    const target = backTarget(this.screen());
    if (target === 'exit') this.exit.emit();
    else this.go(target);
  }

  openHub(row: HubRowView): void {
    const target = HUB_TARGET[row.id];
    if (row.enabled && target !== null) this.go(target);
  }

  openLog(row: AuditLogRow): void {
    this.selectedLog.set(row);
    this.screen.set('log_details');
  }

  openIntegration(item: IntegrationKeyView): void {
    this.selectedIntegration.set(item);
    this.screen.set('integration_detail');
  }

  applyFilters(draft: AuditFilterDraft): void {
    this.setFilters(applyAuditFilters(draft, new Date()));
    this.screen.set('audit_logs');
  }

  setFilters(next: AppliedAuditFilters): void {
    this.filters.set(next);
    this.reload();
  }

  /** Refetch the first page for the current filters (mobile refresh / a new query key). */
  reload(): void {
    if (!this.rbac.can(SYSTEM_SETTINGS_CODES.auditView)) return;
    this.fetch(undefined);
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!this.hasMore() || cursor === null || this.loading() || this.loadingMore()) return;
    this.fetch(cursor);
  }

  private go(target: SystemSettingsScreen): void {
    this.screen.set(target);
    // The list is fetched only while it is on screen and the caller holds auditlog.view (mobile `enabled`).
    if (target === 'audit_logs' && this.loadedFor !== this.filters()) this.reload();
  }

  private fetch(cursor: string | undefined): void {
    const filters = this.filters();
    const first = cursor === undefined;
    this.sub?.unsubscribe();
    if (first) {
      this.loadedFor = filters;
      this.rows.set([]);
      this.hasMore.set(false);
      this.nextCursor.set(null);
      this.loading.set(true);
    } else {
      this.loadingMore.set(true);
    }
    this.error.set(null);
    this.sub = this.api.list(filters, cursor).subscribe({
      next: (page) => {
        const mapped = page.items.map(toAuditLogRow);
        this.rows.update((prev) => (first ? mapped : [...prev, ...mapped]));
        this.nextCursor.set(page.page.nextCursor);
        this.hasMore.set(page.page.hasMore);
        this.loading.set(false);
        this.loadingMore.set(false);
        if (page.items.length > 0) {
          this.seenActions.update((prev) => distinctValues([...prev, ...page.items.map((i) => i.action)]));
          this.seenModules.update((prev) => distinctValues([...prev, ...page.items.map((i) => i.entityType)]));
        }
      },
      error: (err: unknown) => {
        this.error.set(err);
        this.loading.set(false);
        this.loadingMore.set(false);
      },
    });
  }
}
