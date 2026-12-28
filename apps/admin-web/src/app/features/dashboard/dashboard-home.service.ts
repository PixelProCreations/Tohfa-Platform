/**
 * The dashboard Home's live data. Binds the feature services that already call each endpoint to the
 * tested fan-out in dashboard-home.logic.ts, which holds the source and permission table.
 *
 * WHY reuse the feature services: each is already pinned to its docs/openapi.yaml contract, so Home
 * cannot disagree with the screen its card opens. Auth headers come from auth.interceptor. The
 * gates are UI convenience only; the API re-checks every read.
 */
import { Injectable, computed, inject, signal } from '@angular/core';
import { map, shareReplay, type Subscription } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import { AdminAccountsService } from '../admin-accounts/admin-accounts.service';
import { PAGE_SIZE, listAllWarehouses } from '../approvals/approvals.logic';
import { ApprovalsService } from '../approvals/approvals.service';
import { CustomersService } from '../customers/customers.service';
import { AdminFarmerApplicationsService } from '../farmer-applications/farmer-applications.service';
import { FarmersService } from '../farmers/farmers.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WorkforceStaffService } from '../workforce/workforce-staff.service';
import type { HomeAccess } from './dashboard-home-links.logic';
import {
  HOME_PREVIEW_LIMIT,
  STAFF_COUNT_PAGE_SIZE,
  approvalsBadge,
  dateStamp,
  greetingText,
  homeKpiValues,
  initialHomeFigures,
  isHomeLoading,
  lastUpdatedText,
  loadHomeFigures,
  type Can,
  type DashboardHomeFigures,
  type HomeSources,
} from './dashboard-home.logic';

@Injectable({ providedIn: 'root' })
export class DashboardHomeService {
  private readonly auth = inject(AuthService);
  private readonly rbac = inject(RbacService);
  private readonly farmers = inject(FarmersService);
  private readonly customers = inject(CustomersService);
  private readonly accounts = inject(AdminAccountsService);
  private readonly staff = inject(WorkforceStaffService);
  private readonly notifications = inject(NotificationsService);
  private readonly approvals = inject(ApprovalsService);
  private readonly applications = inject(AdminFarmerApplicationsService);

  private readonly can: Can = (code) => this.rbac.can(code);
  private readonly state = signal<DashboardHomeFigures>(initialHomeFigures(this.can));
  /** The clock the greeting reads, moved on by each load. */
  private readonly loadedAt = signal(new Date());
  private inFlight: Subscription | undefined;

  /** What the widgets decide their links with. */
  readonly access: HomeAccess = { can: this.can, canMutate: (code) => this.rbac.canMutate(code) };
  readonly figures = this.state.asReadonly();
  readonly kpis = computed(() => homeKpiValues(this.state()));
  readonly loading = computed(() => isHomeLoading(this.state()));
  readonly greeting = computed(() => greetingText(this.loadedAt(), this.auth.user()?.fullName));
  readonly lastUpdated = computed(() => lastUpdatedText(this.state().lastUpdatedAt));
  readonly today = computed(() => dateStamp(this.loadedAt()));
  /** The session the figures were read for. */
  private readonly loadedFor = signal('');
  private readonly session = computed(() => `${this.auth.user()?.id ?? ''}:${this.rbac.activeRoles().join(',')}`);
  /**
   * The sidebar's Approvals badge. The shell sends no request for it: it is the total Home last read,
   * and there is no badge until Home has loaded. The service outlives the session, so a total read by
   * another user or role is never shown.
   */
  readonly pendingApprovalsBadge = computed(() => (this.loadedFor() === this.session() ? approvalsBadge(this.state()) : null));

  /**
   * Reads every permitted block again (first load and Refresh alike). The screen must call it on
   * init: the service outlives the page, so this is also what clears the previous user's figures.
   */
  load(): void {
    this.inFlight?.unsubscribe();
    this.loadedAt.set(new Date());
    this.loadedFor.set(this.session());
    this.inFlight = loadHomeFigures(this.can, this.sources(), () => new Date()).subscribe((figures) => this.state.set(figures));
  }

  private sources(): HomeSources {
    // The KPI and the approvals preview read the same queue page, so one request serves both.
    const listings$ = this.approvals.listPendingListings().pipe(shareReplay(1));
    return {
      farmerSummary: () => this.farmers.summary(),
      pendingListings: () => listings$,
      customerTotal: () => this.customers.list({ limit: 1 }).pipe(map((page) => page.summary.total)),
      adminTotal: () => this.accounts.listAdminAccounts({ status: 'ACTIVE', limit: 1 }).pipe(map((page) => page.summary.total)),
      staffPage: (cursor) => this.staff.list({ status: 'ACTIVE', limit: STAFF_COUNT_PAGE_SIZE, cursor }),
      tasks: () => this.notifications.tasks({ state: 'open', limit: HOME_PREVIEW_LIMIT }).pipe(map((page) => page.items)),
      approvals: {
        transfers: () => this.approvals.listPendingTransfers(),
        promotions: () => this.approvals.listPendingPromotions(),
        adjustments: () => this.approvals.listPendingAdjustments(),
        applications: () => this.applications.list({ status: 'SUBMITTED', limit: PAGE_SIZE }),
        listings: () => listings$,
        warehouses: () => listAllWarehouses((page) => this.approvals.listWarehouses(page)),
      },
      // AuditLogService.list takes no limit; this is the same route with one.
      activity: () => this.accounts.listAuditLog({ limit: HOME_PREVIEW_LIMIT }).pipe(map((page) => page.items)),
    };
  }
}
