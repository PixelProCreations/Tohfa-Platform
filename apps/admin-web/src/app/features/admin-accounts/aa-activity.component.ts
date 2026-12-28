/**
 * Mobile AdminActivityLogsScreen (Security Logs, BR-35), `?view=activity[&adminId=]`: the immutable
 * audit log (GET /admin/audit-log, auditlog.view), the newest 100 rows, filtered server-side to one
 * actor when opened from an account's detail. Without auditlog.view nothing is requested. The
 * category pills filter what was loaded, exactly as on mobile; read-only (no export here either).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { formatAdminDate } from '../notifications/notifications.logic';
import { activityGate, auditLogParams } from './admin-accounts-flow.logic';
import {
  ACTIVITY_CATEGORIES,
  categoryBadgeClass,
  filterActivity,
  toActivityEntry,
  type ActivityCategory,
  type ActivityFilter,
  type AdminActivityEntry,
} from './admin-accounts-governance.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';

@Component({
  selector: 'tohfa-aa-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">history</span></span>
        <div>
          <h1 class="wf-title">{{ s['adminActivityLogs.title'] }}</h1>
          <p class="wf-page-sub">{{ s['adminActivityLogs.subtitle'] }}</p>
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        {{ s['adminAccounts.back'] }}
      </button>
    </div>

    @if (filteredTo()) {
      <p class="note">{{ filteredTo() }}</p>
    }

    <div class="aa-chips" role="group">
      @for (c of categories; track c) {
        <button type="button" class="aa-chip" [class.active]="selected() === c" (click)="selected.set(c)">{{ c }}</button>
      }
    </div>

    @if (!available()) {
      <div class="state" role="status">
        <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">lock</span>
        <p class="state-title">{{ s['adminAccounts.activity.unavailable.title'] }}</p>
        <p class="state-subtitle">{{ s['adminAccounts.activity.unavailable.message'] }}</p>
      </div>
    } @else if (loading()) {
      <div class="state" role="status"><p class="state-subtitle">{{ s['async.loading'] }}</p></div>
    } @else if (error()) {
      <div class="state" role="alert">
        <p class="state-title">{{ s['async.error.title'] }}</p>
        <p class="state-subtitle">{{ error() }}</p>
        <button type="button" class="btn btn-outline btn-sm" (click)="load()">{{ s['async.retry'] }}</button>
      </div>
    } @else if (rows().length === 0) {
      <div class="state">
        <p class="state-title">{{ s['adminActivityLogs.empty.title'] }}</p>
        <p class="state-subtitle">{{ s['adminActivityLogs.empty.message'] }}</p>
      </div>
    } @else {
      <section class="wf-panel">
        <div class="wf-panel-body">
          @for (row of rows(); track row.id) {
            <div class="aa-log">
              <div class="aa-log-head">
                <span [class]="'badge ' + badge(row.category)">{{ row.category }}</span>
                <span class="muted">{{ when(row) }}</span>
              </div>
              <p class="aa-title">{{ row.actionTitle }}</p>
              <p class="aa-sub">{{ row.details }}</p>
              <div class="aa-log-head">
                <span class="aa-sub">{{ s['adminActivityLogs.by'] }} <strong>{{ row.adminName }} ({{ row.adminRole }})</strong></span>
                <span class="aa-sub">{{ row.ipAddress }}</span>
              </div>
            </div>
          }
        </div>
      </section>
    }
  `,
})
export class AaActivityComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;
  readonly categories = ACTIVITY_CATEGORIES;

  readonly available = computed(() => activityGate((code) => this.rbac.can(code)).available);
  readonly adminId = signal<string | undefined>(undefined);
  readonly selected = signal<ActivityFilter>('ALL');
  readonly entries = signal<AdminActivityEntry[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly rows = computed(() => filterActivity(this.entries(), this.selected()));
  readonly filteredTo = computed(() => {
    const id = this.adminId();
    return id === undefined ? '' : aat('adminAccounts.activity.filteredTo', { id: id.slice(0, 8) });
  });

  private sub: Subscription | null = null;
  private loadedFor: string | null | undefined = null;

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const raw = p.get('adminId');
      const id = raw === null || raw.trim() === '' ? undefined : raw;
      if (id !== this.loadedFor) {
        this.loadedFor = id;
        this.adminId.set(id);
        this.load();
      }
    });
  }

  load(): void {
    if (!this.available()) return;
    this.sub?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    this.sub = this.api
      .listAuditLog(auditLogParams(this.adminId()))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.entries.set((res.items ?? []).map(toActivityEntry));
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  badge(category: ActivityCategory): string {
    return categoryBadgeClass(category);
  }

  when(row: AdminActivityEntry): string {
    return formatAdminDate(row.at, new Date()) || row.at;
  }
}
