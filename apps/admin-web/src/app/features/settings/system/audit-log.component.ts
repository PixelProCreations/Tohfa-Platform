/**
 * Audit Log screens of the System Settings flow (mobile AuditLogListScreen, AuditLogDetailScreen
 * and AuditLogFilterScreen). Entries come only from GET /admin/audit-log (BR-35); the host flow
 * owns the query and hands the loaded rows in.
 *
 * List: each row keeps all five design menu items. View Details works; Copy Log ID and the two
 * downloads are host callbacks on mobile and this console passes none, so they are disabled; Delete
 * Log is always disabled because the audit log is append-only (BR-35, root CLAUDE.md §2.3).
 *
 * Filter: Date Range -> `from`; User / Role is drawn and disabled (the API has no role filter, only
 * an exact actorId); Action Type and Module offer the exact codes seen in the entries loaded so far.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';
import { CustomerPageHeaderComponent, CustomerStateComponent } from '../../customers/customers-parts.component';
import {
  AUDIT_DATE_RANGES,
  AUDIT_KIND_ICON,
  AUDIT_KIND_TONE,
  DATE_RANGE_LABEL,
  DEFAULT_AUDIT_FILTER_DRAFT,
  changeBullets,
  type AuditDateRange,
  type AuditFilterDraft,
  type AuditLogRow,
} from './system-settings.logic';
import { SYSTEM_SETTINGS_STYLES, SsDetailRowComponent } from './system-settings-parts.component';
import { DASH, sst, type SaSettingsStringKey } from './system-settings.strings';

// ─── List ────────────────────────────────────────────────────────────────────

@Component({
  selector: 'tohfa-audit-log-list',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [
    SYSTEM_SETTINGS_STYLES,
    `
      .log-list { display: flex; flex-direction: column; gap: var(--space-10); }
      .log-card { display: flex; align-items: center; gap: var(--space-12); position: relative; }
      .log-card + .log-card { margin-top: 0; }
      .log-icon { width: 40px; height: 40px; border-radius: var(--r-md); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .log-body { flex: 1; min-width: 0; background: none; border: 0; padding: 0; text-align: left; font: inherit; color: inherit; cursor: pointer; }
      .log-title-row { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-10); }
      .log-title { margin: 0; font-size: var(--fs-card); font-weight: var(--fw-bold); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .log-time { font-size: var(--fs-cap); color: var(--tohfa-slate); white-space: nowrap; }
      .log-sub { margin: 2px 0 0; font-size: var(--fs-dense); color: var(--tohfa-slate); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dots { background: none; border: 0; cursor: pointer; color: var(--tohfa-slate); display: inline-flex; padding: var(--space-4); border-radius: var(--r-md); }
      .dots:hover { background: var(--tohfa-page); }
      .row-menu { position: absolute; right: var(--space-10); top: calc(100% - var(--space-8)); z-index: 5; min-width: 240px; }
      .row-menu .menu-row { padding: var(--space-10) var(--space-14); font-size: var(--fs-cell); }
      .row-menu .menu-row.danger { color: var(--err); }
      .load-more { display: flex; justify-content: center; margin-top: var(--space-14); }
    `,
  ],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.auditLog.title')" icon="history" [backText]="s('saSettings.common.back')" (back)="back.emit()">
      <button type="button" class="btn btn-outline" (click)="openFilter.emit()">
        <span class="material-symbols-outlined" aria-hidden="true">filter_list</span>
        {{ s('saSettings.filter.title') }}
      </button>
    </tohfa-customer-page-header>

    <section class="st-panel" style="margin-bottom: var(--space-14);">
      <div class="st-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">filter_list</span>{{ s('saSettings.auditLog.filterBar') }}</h2>
        <button type="button" class="btn btn-outline btn-sm" (click)="clearFilters.emit()">{{ s('saSettings.common.clearAll') }}</button>
      </div>
    </section>

    <div *ngIf="loading" class="state" role="status" aria-live="polite">
      <span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span>
      <p class="state-subtitle">{{ s('saSettings.auditLog.loading') }}</p>
    </div>
    <tohfa-customer-state *ngIf="!loading && error !== null && rows.length === 0" kind="error" [message]="error" (retry)="retry.emit()" />
    <tohfa-customer-state
      *ngIf="!loading && error === null && rows.length === 0"
      kind="empty"
      icon="history"
      [title]="s('saSettings.auditLog.emptyTitle')"
      [subtitle]="s('saSettings.auditLog.emptySubtitle')"
    />

    <div class="log-list" *ngIf="rows.length > 0">
      <div class="card log-card" *ngFor="let row of rows; trackBy: trackRow">
        <span class="log-icon" [ngClass]="'tone-' + tone[row.kind]" aria-hidden="true">
          <span class="material-symbols-outlined">{{ kindIcon[row.kind] }}</span>
        </span>
        <button type="button" class="log-body" (click)="openDetail.emit(row)">
          <span class="log-title-row">
            <span class="log-title">{{ row.title }}</span>
            <span class="log-time">{{ row.timestamp }}</span>
          </span>
          <span class="log-sub block">{{ row.subtitle }}</span>
        </button>
        <button type="button" class="dots" [attr.aria-label]="s('saSettings.auditLog.menu.open')" [attr.aria-expanded]="menuFor() === row.id" (click)="toggleMenu(row.id)">
          <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
        </button>
        <div *ngIf="menuFor() === row.id" class="menu-card row-menu" role="menu">
          <button type="button" class="menu-row" role="menuitem" (click)="view(row)">
            <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ s('saSettings.auditLog.menu.view') }}
          </button>
          <button type="button" class="menu-row" role="menuitem" disabled>
            <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ s('saSettings.auditLog.menu.copyId') }}
          </button>
          <button type="button" class="menu-row" role="menuitem" disabled>
            <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ s('saSettings.auditLog.menu.downloadJson') }}
          </button>
          <button type="button" class="menu-row" role="menuitem" disabled>
            <span class="material-symbols-outlined" aria-hidden="true">description</span>{{ s('saSettings.auditLog.menu.downloadPdf') }}
          </button>
          <button type="button" class="menu-row danger" role="menuitem" disabled>
            <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ s('saSettings.auditLog.menu.delete') }}
          </button>
        </div>
      </div>
    </div>

    <div class="load-more" *ngIf="hasMore">
      <button type="button" class="btn" [disabled]="loadingMore" (click)="loadMore.emit()">{{ s('saSettings.common.loadMore') }}</button>
    </div>
  `,
})
export class AuditLogListComponent {
  @Input({ required: true }) rows: readonly AuditLogRow[] = [];
  /** First page in flight. */
  @Input() loading = false;
  @Input() loadingMore = false;
  @Input() hasMore = false;
  /** Display text of the last failure, or null. */
  @Input() error: string | null = null;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly openFilter = new EventEmitter<void>();
  @Output() readonly clearFilters = new EventEmitter<void>();
  @Output() readonly openDetail = new EventEmitter<AuditLogRow>();
  @Output() readonly loadMore = new EventEmitter<void>();
  @Output() readonly retry = new EventEmitter<void>();

  readonly menuFor = signal<string | null>(null);
  readonly tone = AUDIT_KIND_TONE;
  readonly kindIcon = AUDIT_KIND_ICON;
  readonly s = (key: SaSettingsStringKey): string => sst(key);

  toggleMenu(id: string): void {
    this.menuFor.update((cur) => (cur === id ? null : id));
  }

  view(row: AuditLogRow): void {
    this.menuFor.set(null);
    this.openDetail.emit(row);
  }

  trackRow(_: number, row: AuditLogRow): string {
    return row.id;
  }
}

// ─── Detail ──────────────────────────────────────────────────────────────────

@Component({
  selector: 'tohfa-audit-log-detail',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, SsDetailRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [
    SYSTEM_SETTINGS_STYLES,
    `
      .bullets { list-style: disc; margin: var(--space-8) 0 0; padding-left: var(--space-20); }
      .bullets li { padding: var(--space-4) 0; font-size: var(--fs-cell); }
      .bullet-key { font-weight: var(--fw-bold); margin-right: var(--space-6); }
      .bullet-val { word-break: break-word; }
    `,
  ],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.logDetails.title')" icon="history" [backText]="s('saSettings.common.back')" (back)="back.emit()" />
    <div class="grid-2">
      <section class="st-panel">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">receipt_long</span>{{ s('saSettings.logDetails.section.details') }}</h2>
        </div>
        <div class="st-panel-body">
          <tohfa-ss-detail-row [first]="true" [label]="s('saSettings.logDetails.logId')" [value]="row?.id ?? dash" [strong]="true" [copy]="true" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.actionType')" [value]="row?.actionType ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.module')" [value]="row?.module ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.performedBy')" [value]="row?.performedBy ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.affectedUser')" [value]="row?.affectedUser ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.ip')" [value]="row?.ip ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.device')" [value]="row?.device ?? dash" />
          <tohfa-ss-detail-row [label]="s('saSettings.logDetails.dateTime')" [value]="row?.timestamp ?? dash" />
        </div>
      </section>
      <section class="st-panel" style="align-self: start;">
        <div class="st-panel-head">
          <h2><span class="material-symbols-outlined" aria-hidden="true">fact_check</span>{{ s('saSettings.logDetails.section.changes') }}</h2>
        </div>
        <div class="st-panel-body">
          <p class="muted flush">{{ s('saSettings.logDetails.changeSubhead') }}</p>
          <ul class="bullets">
            <li *ngFor="let b of bullets">
              <span class="bullet-key">{{ bulletKey(b.key) }}</span><span class="bullet-val">{{ b.value }}</span>
            </li>
          </ul>
        </div>
      </section>
    </div>
    <div class="st-footer-bar end">
      <button type="button" class="btn btn-outline" disabled>
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ s('saSettings.auditLog.menu.downloadJson') }}
      </button>
      <button type="button" class="btn btn-primary" disabled>
        <span class="material-symbols-outlined" aria-hidden="true">description</span>{{ s('saSettings.auditLog.menu.downloadPdf') }}
      </button>
    </div>
  `,
})
export class AuditLogDetailComponent {
  private rowValue: AuditLogRow | null = null;
  bullets = changeBullets(null);

  @Input({ required: true })
  set row(value: AuditLogRow | null) {
    this.rowValue = value;
    this.bullets = changeBullets(value?.dto ?? null);
  }
  get row(): AuditLogRow | null {
    return this.rowValue;
  }

  @Output() readonly back = new EventEmitter<void>();

  readonly dash = DASH;
  readonly s = (key: SaSettingsStringKey): string => sst(key);
  bulletKey(key: string): string {
    return sst('saSettings.logDetails.bulletKey', { key });
  }
}

// ─── Filter ──────────────────────────────────────────────────────────────────

/** The select value standing for "All Actions" / "All Modules" (mobile `__all__`). */
const ALL = '__all__';

@Component({
  selector: 'tohfa-audit-log-filter',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings-shared.css'],
  styles: [SYSTEM_SETTINGS_STYLES],
  template: `
    <tohfa-customer-page-header [title]="s('saSettings.filter.title')" icon="filter_list" [backText]="s('saSettings.common.back')" (back)="back.emit()" />
    <section class="st-panel">
      <div class="st-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">filter_list</span>{{ s('saSettings.auditLog.filterBar') }}</h2>
        <button type="button" class="btn btn-outline btn-sm" (click)="reset()">{{ s('saSettings.common.clearAll') }}</button>
      </div>
      <div class="st-panel-body grid-2">
        <label class="field">
          <span class="label">{{ s('saSettings.filter.dateRange') }}</span>
          <select class="select" [value]="draft().dateRange" [attr.aria-label]="s('saSettings.filter.dateRangeTitle')" (change)="setRange($event)">
            <option *ngFor="let r of ranges" [value]="r" [selected]="draft().dateRange === r">{{ s(rangeLabel[r]) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s('saSettings.filter.userRole') }}</span>
          <select class="select" disabled>
            <option>{{ s('saSettings.filter.allUsers') }}</option>
          </select>
        </label>
        <label class="field" style="margin-bottom: 0;">
          <span class="label">{{ s('saSettings.filter.actionType') }}</span>
          <select class="select" [attr.aria-label]="s('saSettings.filter.actionTypeTitle')" (change)="setAction($event)">
            <option [value]="all" [selected]="draft().action === null">{{ s('saSettings.filter.allActions') }}</option>
            <option *ngFor="let a of actionOptions" [value]="a" [selected]="draft().action === a">{{ a }}</option>
          </select>
        </label>
        <label class="field" style="margin-bottom: 0;">
          <span class="label">{{ s('saSettings.filter.module') }}</span>
          <select class="select" [attr.aria-label]="s('saSettings.filter.moduleTitle')" (change)="setModule($event)">
            <option [value]="all" [selected]="draft().entityType === null">{{ s('saSettings.filter.allModules') }}</option>
            <option *ngFor="let m of moduleOptions" [value]="m" [selected]="draft().entityType === m">{{ m }}</option>
          </select>
        </label>
      </div>
    </section>
    <div class="st-footer-bar end">
      <button type="button" class="btn btn-outline" (click)="reset()">{{ s('saSettings.common.reset') }}</button>
      <button type="button" class="btn btn-primary" (click)="apply.emit(draft())">{{ s('saSettings.filter.apply') }}</button>
    </div>
  `,
})
export class AuditLogFilterComponent implements OnInit {
  @Input({ required: true }) initial: AuditFilterDraft = DEFAULT_AUDIT_FILTER_DRAFT;
  @Input() actionOptions: readonly string[] = [];
  @Input() moduleOptions: readonly string[] = [];
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly apply = new EventEmitter<AuditFilterDraft>();

  readonly draft = signal<AuditFilterDraft>(DEFAULT_AUDIT_FILTER_DRAFT);
  readonly ranges = AUDIT_DATE_RANGES;
  readonly rangeLabel = DATE_RANGE_LABEL;
  readonly all = ALL;
  readonly s = (key: SaSettingsStringKey): string => sst(key);

  ngOnInit(): void {
    this.draft.set({ dateRange: this.initial.dateRange, action: this.initial.action, entityType: this.initial.entityType });
  }

  reset(): void {
    this.draft.set(DEFAULT_AUDIT_FILTER_DRAFT);
  }

  setRange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const range: AuditDateRange | undefined = AUDIT_DATE_RANGES.find((r) => r === value);
    if (range !== undefined) this.draft.update((d) => ({ ...d, dateRange: range }));
  }

  setAction(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.draft.update((d) => ({ ...d, action: value === ALL ? null : value }));
  }

  setModule(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.draft.update((d) => ({ ...d, entityType: value === ALL ? null : value }));
  }
}
