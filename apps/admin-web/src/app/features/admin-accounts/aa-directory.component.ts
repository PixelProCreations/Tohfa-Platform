/**
 * Mobile ManageAdminsScreen: the admin directory (GET /admin/accounts, cursor paged). Everything
 * shown is what the server sent: names, role names (GET /roles), statuses and zones. The list never
 * carries a mobile, so none is shown or searched; the search box is the server's `q` and the role
 * chips are the server's `role` filter built from GET /roles.
 *
 * Every control is gated by the docs/rbac.json code of the route it calls, never by a role name:
 *   Create                  any admin.<role>.create (BR-28)
 *   Role permissions link   role.definition.view (BR-109)
 *   Security logs link      auditlog.view (BR-35)
 *   Requests banner         admin.promotion.view (BR-114), with the real pending count
 *   Row: Edit zones         admin.farmer_admin.assign_zones on a Farmer Admin (BR-113)
 *   Row: Disable            disableDecision (BR-110), confirmed, sent, then re-read
 * No password action (BR-112) and no re-enable action (BR-110): neither route exists.
 * Web layout: a table with the row menu's actions inline (mobile's "…" sheet).
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subject, Subscription, debounceTime, distinctUntilChanged } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { AdminAccountListItemDto, AdminAccountStatusDto } from './admin-accounts.api';
import { AdminAccountsActor } from './admin-accounts.actor';
import {
  accountActions,
  pendingRequestsBadge,
  roleFilterOptions,
  roleNamesOf,
  statusBadgeClass,
  statusLabelKey,
  toAdminAccountData,
  type AdminAccountData,
} from './admin-accounts-flow.logic';
import { ADMIN_ACCOUNT_CODES, canCreateAnyAdmin, canOpenAdminDirectory, promotionActions } from './admin-accounts.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';
import { AaDisableModalComponent, type DisableTarget } from './aa-disable-modal.component';
import { AaNotAvailableComponent } from './aa-not-available.component';

/** Transport page size (the server maximum), not a business threshold. */
const DIRECTORY_PAGE_SIZE = 100;
/** UI debounce before the search is sent as the server's `q`. */
const SEARCH_DEBOUNCE_MS = 300;

@Component({
  selector: 'tohfa-aa-directory',
  standalone: true,
  imports: [FormsModule, AaDisableModalComponent, AaNotAvailableComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    @if (!directoryAllowed()) {
      <tohfa-aa-not-available
        [showBack]="false"
        [title]="s['adminAccounts.directory.unavailable.title']"
        [message]="s['adminAccounts.directory.unavailable.message']"
      ></tohfa-aa-not-available>
    } @else {
      <div class="aa-stack">
        <div class="wf-page-header">
          <div class="wf-title-wrap">
            <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">badge</span></span>
            <div>
              <h1 class="wf-title">{{ s['adminAccounts.directory.title'] }}</h1>
              <p class="wf-page-sub">{{ s['adminAccounts.directory.subtitle'] }}</p>
            </div>
          </div>
          @if (showCreate()) {
            <div class="wf-actions">
              <button type="button" class="btn btn-primary" (click)="nav.go('create')">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>
                {{ s['adminAccounts.directory.create'] }}
              </button>
            </div>
          }
        </div>

        @if (notice()) {
          <div class="note ok" role="status">
            <strong>{{ s['adminAccounts.disable.success.title'] }}</strong>
            <div>{{ notice() }}</div>
          </div>
        }

        @if (showMatrix() || showLogs()) {
          <div class="aa-gov-grid">
            @if (showMatrix()) {
              <button type="button" class="wf-quick-tile" (click)="nav.go('matrix')">
                <span class="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>
                <span>
                  <p class="aa-title">{{ s['adminAccounts.directory.gov.matrix.title'] }}</p>
                  <p class="aa-sub">{{ s['adminAccounts.directory.gov.matrix.subtitle'] }}</p>
                </span>
              </button>
            }
            @if (showLogs()) {
              <button type="button" class="wf-quick-tile" (click)="nav.go('activity')">
                <span class="material-symbols-outlined" aria-hidden="true">history</span>
                <span>
                  <p class="aa-title">{{ s['adminAccounts.directory.gov.logs.title'] }}</p>
                  <p class="aa-sub">{{ s['adminAccounts.directory.gov.logs.subtitle'] }}</p>
                </span>
              </button>
            }
          </div>
        }

        @if (requestsAllowed()) {
          <button type="button" class="aa-banner" (click)="nav.go('requests')">
            @if (pendingBadge() !== null) {
              <span class="aa-count">{{ pendingBadge() }}</span>
            }
            <span>
              <p class="aa-title">{{ s['adminAccounts.directory.requests.title'] }}</p>
              <p class="aa-sub">{{ s['adminAccounts.directory.requests.subtitle'] }}</p>
            </span>
          </button>
        }

        <div class="wf-toolbar-card">
          <div class="wf-search-box">
            <span class="material-symbols-outlined" aria-hidden="true">search</span>
            <input
              class="input"
              type="search"
              [ngModel]="search()"
              (ngModelChange)="onSearch($event)"
              [placeholder]="s['adminAccounts.directory.search.placeholder']"
              [attr.aria-label]="s['adminAccounts.directory.search.placeholder']"
            />
          </div>
          @if (chips().length > 0) {
            <div class="aa-chips" role="group">
              <button type="button" class="aa-chip" [class.active]="roleFilter() === null" (click)="setRole(null)">{{ allLabel() }}</button>
              @for (chip of chips(); track chip.code) {
                <button type="button" class="aa-chip" [class.active]="roleFilter() === chip.code" (click)="setRole(chip.code)">
                  {{ chip.label }}
                </button>
              }
            </div>
          }
        </div>

        @if (loading() && rows().length === 0) {
          <div class="state" role="status"><p class="state-subtitle">{{ s['async.loading'] }}</p></div>
        } @else if (error() && rows().length === 0) {
          <div class="state" role="alert">
            <p class="state-title">{{ error() }}</p>
            <button type="button" class="btn btn-outline btn-sm" (click)="reload()">{{ s['async.retry'] }}</button>
          </div>
        } @else if (rows().length === 0) {
          <div class="state">
            <p class="state-title">{{ s['adminAccounts.directory.empty.title'] }}</p>
            <p class="state-subtitle">{{ s['adminAccounts.directory.empty.message'] }}</p>
          </div>
        } @else {
          <div class="wf-table-card">
            <table class="wf-table">
              <thead>
                <tr>
                  <th>{{ s['adminAccountCreate.field.name'] }}</th>
                  <th>{{ s['adminAccounts.detail.roles'] }}</th>
                  <th>{{ s['adminAccounts.detail.zones'] }}</th>
                  <th>{{ s['adminAccounts.detail.section.status'] }}</th>
                  <th class="actions"></th>
                </tr>
              </thead>
              <tbody>
                @for (row of rows(); track row.id ?? row.fullName) {
                  <tr class="wf-clickable" (click)="view(row)">
                    <td>
                      <div class="wf-avatar-cell">
                        <span class="wf-avatar" aria-hidden="true">{{ initial(row) }}</span>
                        <strong>{{ row.fullName }}</strong>
                      </div>
                    </td>
                    <td><span class="badge badge-info">{{ roleNames(row) }}</span></td>
                    <td>{{ row.warehouse ? zonesText(row.warehouse) : '' }}</td>
                    <td>
                      <span class="badge" [class]="'badge ' + badgeClass(row)">{{ statusText(row) }}</span>
                    </td>
                    <td class="actions" (click)="$event.stopPropagation()">
                      <span class="aa-row-actions">
                        <button type="button" class="btn btn-outline btn-sm" (click)="view(row)">{{ s['adminAccounts.action.viewProfile'] }}</button>
                        @if (actionsFor(row).edit) {
                          <button type="button" class="btn btn-outline btn-sm" (click)="nav.go('edit', { id: row.id })">
                            {{ s['adminAccounts.action.editZones'] }}
                          </button>
                        }
                        @if (actionsFor(row).disable && row.id) {
                          <button type="button" class="btn btn-danger btn-sm" (click)="disableTarget.set({ id: row.id, fullName: row.fullName })">
                            {{ s['adminAccounts.action.disable'] }}
                          </button>
                        }
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (error()) {
            <p class="error-text" role="alert">{{ error() }}</p>
          }
          @if (nextCursor() !== null) {
            <div class="btn-row">
              <button type="button" class="btn btn-outline" (click)="loadMore()" [disabled]="loading()">
                {{ s['adminGovernance.requests.loadMore'] }}
              </button>
            </div>
          }
        }
      </div>

      <tohfa-aa-disable-modal [target]="disableTarget()" (closed)="disableTarget.set(null)" (done)="onDisabled($event)"></tohfa-aa-disable-modal>
    }
  `,
})
export class AaDirectoryComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly actor = inject(AdminAccountsActor);
  private readonly destroyRef = inject(DestroyRef);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;

  private readonly can = (code: string) => this.rbac.can(code);

  readonly directoryAllowed = computed(() => canOpenAdminDirectory(this.can));
  readonly showCreate = computed(() => canCreateAnyAdmin(this.can));
  readonly showMatrix = computed(() => this.can(ADMIN_ACCOUNT_CODES.roleView));
  readonly showLogs = computed(() => this.can(ADMIN_ACCOUNT_CODES.auditView));
  readonly requestsAllowed = computed(() => promotionActions(this.can).view);

  readonly search = signal('');
  readonly q = signal('');
  readonly roleFilter = signal<string | null>(null);
  readonly items = signal<AdminAccountListItemDto[]>([]);
  readonly total = signal<number | undefined>(undefined);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly pendingBadge = signal<string | null>(null);
  readonly disableTarget = signal<DisableTarget | null>(null);
  readonly notice = signal('');

  readonly rows = computed(() => this.items().flatMap((dto) => toAdminAccountData(dto) ?? []));
  readonly chips = computed(() => roleFilterOptions(this.actor.roles()));
  readonly allLabel = computed(() => {
    const total = this.total();
    return total === undefined || this.roleFilter() !== null || this.q() !== ''
      ? this.s['adminAccounts.directory.filter.all']
      : aat('adminAccounts.directory.filter.allCount', { count: total });
  });

  private readonly searches = new Subject<string>();
  private pageSub: Subscription | null = null;

  ngOnInit(): void {
    if (!this.directoryAllowed()) return;
    this.actor.load();
    this.searches.pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      this.q.set(q);
      this.reload();
    });
    this.reload();
    this.loadPendingBadge();
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.searches.next(value.trim());
  }

  setRole(code: string | null): void {
    this.roleFilter.set(code);
    this.reload();
  }

  reload(): void {
    this.items.set([]);
    this.nextCursor.set(null);
    this.fetch(undefined);
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor !== null && !this.loading()) this.fetch(cursor);
  }

  private fetch(cursor: string | undefined): void {
    this.pageSub?.unsubscribe();
    this.loading.set(true);
    this.error.set('');
    const first = cursor === undefined;
    this.pageSub = this.api
      .listAdminAccounts({ cursor, limit: DIRECTORY_PAGE_SIZE, role: this.roleFilter() ?? undefined, q: this.q() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.items.set(first ? page.items : [...this.items(), ...page.items]);
          if (first) this.total.set(page.summary?.total);
          this.nextCursor.set(page.page?.hasMore ? page.page.nextCursor : null);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  /** BR-114: the real pending count; the page has no total, so a number only for a complete list. */
  private loadPendingBadge(): void {
    if (!this.requestsAllowed()) return;
    this.api
      .listPromotionRequests({ status: 'PENDING' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => this.pendingBadge.set(pendingRequestsBadge(page.items.length, page.page?.hasMore ?? false)),
        error: () => this.pendingBadge.set(null),
      });
  }

  actionsFor(row: AdminAccountData) {
    return accountActions({ can: this.can, me: this.actor.me(), roles: this.actor.roles(), target: row });
  }

  view(row: AdminAccountData): void {
    if (row.id !== undefined) this.nav.go('detail', { id: row.id });
  }

  onDisabled(result: AdminAccountStatusDto): void {
    this.notice.set(aat('adminAccounts.disable.success.message', { name: result.fullName, status: this.s[statusLabelKey(result.status)] }));
    this.reload();
  }

  initial(row: AdminAccountData): string {
    return row.fullName.charAt(0).toUpperCase();
  }

  roleNames(row: AdminAccountData): string {
    return roleNamesOf(row.roleCodes ?? [], this.actor.roles());
  }

  zonesText(zones: string): string {
    return aat('adminAccounts.directory.zones', { zones });
  }

  statusText(row: AdminAccountData): string {
    return this.s[statusLabelKey(row.status ?? 'ACTIVE')];
  }

  badgeClass(row: AdminAccountData): string {
    return statusBadgeClass(row.status ?? 'ACTIVE');
  }
}
