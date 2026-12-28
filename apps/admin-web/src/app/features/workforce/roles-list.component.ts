/**
 * Roles (`/workforce?view=roles`): the Super Admin mobile RolesScreen (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/RolesScreen.tsx, design SA-M14
 * Roles). Every system role with its summary, live from GET /roles (role.definition.view). The
 * KPI count, the role cards and the "N Roles" header come from the server; a role with no summary
 * shows the dash. "View" opens Assign & Access on that role. The search filters name and summary;
 * the sliders icon beside it is drawn, as on mobile, with no action behind it.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { RoleDefinitionDto } from './workforce-roles.api';
import { ROLE_ICON_SYMBOL, canViewRoles, filterRoles, roleIconKind } from './workforce-roles.logic';
import { WorkforceRolesStore } from './workforce-roles.store';
import { rt } from './workforce-roles.strings';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';

@Component({
  selector: 'tohfa-wf-roles-list',
  standalone: true,
  imports: [CommonModule, WorkforceNotAvailableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-roles.css'],
  template: `
    <tohfa-wf-not-available *ngIf="!allowed; else page" [message]="deniedMessage"></tohfa-wf-not-available>
    <ng-template #page>
      <header class="wf-page-header">
        <div class="wf-title-wrap">
          <span class="wf-title-chip" aria-hidden="true">
            <span class="material-symbols-outlined">admin_panel_settings</span>
          </span>
          <div>
            <h1 class="wf-title">{{ t('staffAccess.roles.title') }}</h1>
            <p class="wf-page-sub">{{ countText() }}</p>
          </div>
        </div>
        <div class="wf-actions">
          <button type="button" class="btn btn-outline" (click)="nav.back()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            {{ s['workforce.back'] }}
          </button>
        </div>
      </header>

      <div class="wf-kpi-grid cols-2">
        <div class="wf-kpi-card">
          <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">groups</span></span>
          <div>
            <p class="wf-kpi-val">{{ loaded() ? roles().length : dash }}</p>
            <p class="wf-kpi-lbl">{{ t('staffAccess.roles.kpiRoles') }}</p>
          </div>
        </div>
        <div class="wf-kpi-card tone-info">
          <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">verified_user</span></span>
          <div>
            <p class="wf-kpi-val text">{{ t('staffAccess.roles.kpiAccessValue') }}</p>
            <p class="wf-kpi-lbl">{{ t('staffAccess.roles.kpiAccess') }}</p>
          </div>
        </div>
      </div>

      <section class="wf-toolbar-card">
        <div class="wf-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            class="input"
            type="search"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            [placeholder]="t('staffAccess.roles.searchPlaceholder')"
            [attr.aria-label]="t('staffAccess.roles.searchPlaceholder')"
          />
        </div>
      </section>

      <section class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">shield_person</span>
            {{ countText() }}
          </h2>
        </div>
        <div class="wf-panel-body">
          <div *ngIf="store.loading() && !store.list()" class="state" role="status" aria-live="polite">
            <p class="state-title">{{ t('staffAccounts.assign.loading') }}</p>
          </div>
          <div *ngIf="store.error() as err" class="state error" role="alert">
            <p class="state-subtitle">{{ message(err) }}</p>
            <button type="button" class="btn btn-outline btn-sm" (click)="store.load(true)">{{ retry }}</button>
          </div>

          <div *ngIf="loaded()" class="wr-role-grid">
            <div *ngFor="let role of filtered(); trackBy: byCode" class="wr-role-card">
              <span class="wr-icon-box" aria-hidden="true">
                <span class="material-symbols-outlined">{{ icon(role) }}</span>
              </span>
              <div class="wr-role-info">
                <p class="wr-role-name">{{ role.name }}</p>
                <p class="wr-role-desc">{{ role.summary ?? dash }}</p>
              </div>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                (click)="open(role)"
                [attr.aria-label]="t('staffAccess.roles.viewA11y', { name: role.name })"
              >
                {{ t('staffAccess.roles.view') }}
                <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <div class="wr-footer-note">
        <span class="material-symbols-outlined wr-icon-brand" aria-hidden="true">info</span>
        <span>{{ t('staffAccess.roles.footerNote') }}</span>
      </div>
    </ng-template>
  `,
})
export class RolesListComponent {
  private readonly rbac = inject(RbacService);
  readonly nav = inject(WorkforceNav);
  readonly store = inject(WorkforceRolesStore);
  readonly s = WORKFORCE_STRINGS;
  readonly t = rt;
  readonly dash = WORKFORCE_STRINGS['staff.common.none'];
  readonly retry = rt('async.retry');
  readonly deniedMessage = rt('staffAccess.denied.roles');

  readonly allowed = canViewRoles((code) => this.rbac.can(code));
  readonly query = signal('');
  readonly roles = computed(() => this.store.list()?.items ?? []);
  readonly loaded = computed(() => this.store.list() !== undefined);
  readonly filtered = computed(() => filterRoles(this.roles(), this.query()));
  readonly countText = computed(() => rt('staffAccess.roles.count', { count: this.loaded() ? String(this.filtered().length) : this.dash }));

  constructor() {
    // No request without role.definition.view (the host refuses the view too).
    if (this.allowed) this.store.load();
  }

  icon(role: RoleDefinitionDto): string {
    return ROLE_ICON_SYMBOL[roleIconKind(role.code)];
  }

  message(err: unknown): string {
    return errorMessage(err);
  }

  byCode(_: number, role: RoleDefinitionDto): string {
    return role.code;
  }

  open(role: RoleDefinitionDto): void {
    this.nav.go('assign-access', { role: role.code });
  }
}
