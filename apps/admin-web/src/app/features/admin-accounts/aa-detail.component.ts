/**
 * Mobile AdminDetailProfileScreen: one account (GET /admin/accounts/{id}, `?view=detail&id=`).
 *
 * Shows only what the server returns: name, admin code, email, role names (GET /roles), status,
 * zones, created / disabled dates and reason, plus the BR-297 login details when the account has
 * them (the ID number masked to its stored last 4). The API never returns an admin's mobile, so
 * the view says so instead of drawing one. The permissions section is the target's real grants
 * from GET /roles, with a link to the full matrix (BR-109).
 *
 * Actions, each gated by the code of the route it calls:
 *   Edit zones     admin.farmer_admin.assign_zones on a Farmer Admin (BR-113)
 *   Disable        disableDecision (BR-110); the status afterwards is the server's
 *   Activity logs  auditlog.view, filtered to this account (actorId)
 * Notes instead of buttons that would pretend: a DISABLED account cannot be re-enabled (BR-110),
 * and passwords are set by their owner through Forgot password (BR-112).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { AdminAccountDetailDto, AdminAccountStatusDto } from './admin-accounts.api';
import { AdminAccountsActor } from './admin-accounts.actor';
import {
  NO_VALUE,
  accountActions,
  accountDateText,
  accountLoginDetailRows,
  detailToAdminAccountData,
  permissionSummary,
  roleNamesOf,
  statusBadgeClass,
  statusLabelKey,
} from './admin-accounts-flow.logic';
import { ADMIN_ACCOUNT_CODES } from './admin-accounts.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';
import { AaDisableModalComponent, type DisableTarget } from './aa-disable-modal.component';

@Component({
  selector: 'tohfa-aa-detail',
  standalone: true,
  imports: [AaDisableModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">badge</span></span>
        <h1 class="wf-title">{{ s['adminAccounts.detail.title'] }}</h1>
      </div>
      <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        {{ s['adminAccounts.back'] }}
      </button>
    </div>

    @if (loading()) {
      <div class="state" role="status"><p class="state-subtitle">{{ s['adminAccounts.detail.loading'] }}</p></div>
    } @else if (error() || !account()) {
      <div class="state" role="alert">
        <p class="state-title">{{ s['adminAccounts.detail.error.title'] }}</p>
        @if (error()) {
          <p class="state-subtitle">{{ error() }}</p>
          <button type="button" class="btn btn-outline btn-sm" (click)="load()">{{ s['async.retry'] }}</button>
        }
      </div>
    } @else {
      @if (account(); as a) {
        @if (notice()) {
          <div class="note ok" role="status">
            <strong>{{ s['adminAccounts.disable.success.title'] }}</strong>
            <div>{{ notice() }}</div>
          </div>
        }
        <div class="wf-hero">
          <div class="aa-profile">
            <span class="wf-avatar lg" aria-hidden="true">{{ a.fullName.charAt(0).toUpperCase() }}</span>
            <div>
              <p class="aa-title">{{ a.fullName }}</p>
              <p class="aa-sub">{{ roleNames() }}</p>
            </div>
          </div>
          <span [class]="'badge ' + badge()">{{ statusText() }}</span>
        </div>

        <div class="wf-detail-grid">
          <div>
            <section class="wf-panel">
              <div class="wf-panel-head"><h2>{{ s['adminAccounts.detail.section.account'] }}</h2></div>
              <div class="wf-panel-body">
                <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.adminCode'] }}</span><span class="kv-value">{{ a.adminCode ?? dash }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.email'] }}</span><span class="kv-value">{{ a.email ?? dash }}</span></div>
                @for (row of loginRows(); track row.labelKey) {
                  <div class="kv"><span class="kv-label">{{ s[row.labelKey] }}</span><span class="kv-value">{{ row.value }}</span></div>
                }
                <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.roles'] }}</span><span class="kv-value">{{ roleNames() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.zones'] }}</span><span class="kv-value">{{ zones() }}</span></div>
                <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.createdAt'] }}</span><span class="kv-value">{{ date(a.createdAt) }}</span></div>
                <p class="note">{{ s['adminAccounts.detail.mobileNote'] }}</p>
              </div>
            </section>

            @if (a.status === 'DISABLED') {
              <section class="wf-panel">
                <div class="wf-panel-head"><h2>{{ s['adminAccounts.detail.section.status'] }}</h2></div>
                <div class="wf-panel-body">
                  <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.disabledAt'] }}</span><span class="kv-value">{{ date(a.disabledAt) }}</span></div>
                  <div class="kv"><span class="kv-label">{{ s['adminAccounts.detail.disabledReason'] }}</span><span class="kv-value">{{ a.disabledReason ?? dash }}</span></div>
                  <p class="note danger">{{ s['adminAccounts.detail.noReactivation'] }}</p>
                </div>
              </section>
            }
          </div>

          <div>
            <section class="wf-panel">
              <div class="wf-panel-head">
                <h2>{{ s['adminAccounts.detail.section.permissions'] }}</h2>
                @if (showMatrix()) {
                  <button type="button" class="link-btn" (click)="nav.go('matrix')">{{ s['adminAccounts.detail.permissions.matrix'] }}</button>
                }
              </div>
              <div class="wf-panel-body">
                @if (!actor.rolesAvailable()) {
                  <p class="muted">{{ s['adminAccounts.detail.permissions.unavailable'] }}</p>
                } @else if (actor.rolesLoading()) {
                  <p class="muted">{{ s['adminAccounts.detail.permissions.loading'] }}</p>
                } @else {
                  <p class="aa-title">{{ permissionsCount() }}</p>
                  @if (summary().modules.length > 0) {
                    <p class="aa-sub">{{ modulesText() }}</p>
                  }
                }
              </div>
            </section>

            <section class="wf-panel">
              <div class="wf-panel-head"><h2>{{ s['adminAccounts.detail.password.title'] }}</h2></div>
              <div class="wf-panel-body"><p class="muted">{{ s['adminAccounts.detail.password.note'] }}</p></div>
            </section>

            <div class="wf-footer-bar">
              <div class="aa-actions">
                @if (actions().edit) {
                  <button type="button" class="btn btn-outline" (click)="nav.go('edit', { id: a.id })">{{ s['adminAccounts.action.editZones'] }}</button>
                }
                @if (showActivity()) {
                  <button type="button" class="btn btn-outline" (click)="nav.go('activity', { adminId: a.id })">{{ s['adminAccounts.detail.activity'] }}</button>
                }
                @if (actions().disable) {
                  <button type="button" class="btn btn-danger" (click)="disableTarget.set({ id: a.id, fullName: a.fullName })">
                    {{ s['adminAccounts.action.disable'] }}
                  </button>
                }
              </div>
            </div>
            @if (isSelf()) {
              <p class="note">{{ s['adminAccounts.detail.selfNote'] }}</p>
            }
          </div>
        </div>
      }
    }

    <tohfa-aa-disable-modal [target]="disableTarget()" (closed)="disableTarget.set(null)" (done)="onDisabled($event)"></tohfa-aa-disable-modal>
  `,
})
export class AaDetailComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly actor = inject(AdminAccountsActor);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;
  readonly dash = NO_VALUE;

  private readonly can = (code: string) => this.rbac.can(code);

  readonly id = signal<string | null>(null);
  readonly account = signal<AdminAccountDetailDto | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly disableTarget = signal<DisableTarget | null>(null);

  readonly roleNames = computed(() => roleNamesOf(this.account()?.roles ?? [], this.actor.roles()));
  readonly zones = computed(() => {
    const z = (this.account()?.zones ?? []).map((zone) => zone.name).join(', ');
    return z === '' ? NO_VALUE : z;
  });
  readonly loginRows = computed(() => {
    const a = this.account();
    return a === null ? [] : accountLoginDetailRows(a);
  });
  readonly summary = computed(() => permissionSummary(this.account()?.roles ?? [], this.actor.roles()));
  readonly permissionsCount = computed(() => aat('adminAccounts.detail.permissions.count', { count: this.summary().count }));
  readonly modulesText = computed(() => aat('adminAccounts.detail.permissions.modules', { modules: this.summary().modules.join(', ') }));
  readonly actions = computed(() => {
    const a = this.account();
    if (a === null) return { view: true, edit: false, disable: false };
    const target = detailToAdminAccountData(a) ?? { id: a.id, fullName: a.fullName, mobile: NO_VALUE, role: 'SW' as const, status: a.status, roleCodes: a.roles };
    return accountActions({ can: this.can, me: this.actor.me(), roles: this.actor.roles(), target });
  });
  readonly isSelf = computed(() => {
    const me = this.actor.me();
    return me !== undefined && me.id === this.account()?.id;
  });
  readonly showMatrix = computed(() => this.can(ADMIN_ACCOUNT_CODES.roleView));
  readonly showActivity = computed(() => this.can(ADMIN_ACCOUNT_CODES.auditView));
  readonly statusText = computed(() => this.s[statusLabelKey(this.account()?.status ?? 'ACTIVE')]);
  readonly badge = computed(() => statusBadgeClass(this.account()?.status ?? 'ACTIVE'));

  private sub: Subscription | null = null;

  ngOnInit(): void {
    this.actor.load();
    // The same instance is kept when only the query params change: re-read on every new id.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((p) => {
      const id = p.get('id');
      if (id !== this.id()) {
        this.id.set(id);
        this.notice.set('');
        this.load();
      }
    });
  }

  load(): void {
    const id = this.id();
    this.sub?.unsubscribe();
    this.account.set(null);
    if (id === null || id === '') return;
    this.loading.set(true);
    this.error.set('');
    this.sub = this.api
      .getAdminAccount(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (a) => {
          this.account.set(a);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  /** The module refetches after a disable, so the status shown is the server's. */
  onDisabled(result: AdminAccountStatusDto): void {
    this.load();
    this.notice.set(aat('adminAccounts.disable.success.message', { name: result.fullName, status: this.s[statusLabelKey(result.status)] }));
  }

  date(iso: string | null | undefined): string {
    return accountDateText(iso);
  }
}
