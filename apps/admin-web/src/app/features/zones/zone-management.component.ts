/**
 * Zone Management host (`/zones?view=…`). The Super Admin mobile screen is the source of truth
 * (origin/Dev: apps/mobile/src/roles/admin/screens/zones/AdminZoneManagementScreen.tsx and
 * zonesLogic.ts); its sixteen views map one to one onto `view` here (zones.logic ZONE_VIEWS).
 *
 * Query parameters:
 *   view   the screen (ZoneView); anything else is the dashboard
 *   zone   the selected zone uuid (details, edit, status, farmer list, warehouse mapping, map)
 *   tab    the Zone Details tab (Overview | Locations | Farmers | Warehouses)
 *   from   the view a screen was opened from, for mobile's three "return to opener" screens;
 *          `home` marks a visit started from the console dashboard's "Open Map" link
 *
 * This component maps the URL to a screen, owns the header (title and the mobile Back), the
 * module-wide loading / error state (mobile `blocked`) and the "Not available yet" notice. Every
 * read lives in ZonesStore; every decision in zones.logic.
 *
 * Access: the route is guarded by zone.view; the edit and transfer writes additionally need
 * zone.manage (the views hide their submit without it). The server decides independently.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type OnInit, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ZoneAssignComponent, ZoneBulkAssignComponent } from './zone-assign.component';
import { ZoneDashboardComponent } from './zone-dashboard.component';
import { ZoneDetailsComponent } from './zone-details.component';
import { ZoneFarmersComponent } from './zone-farmers.component';
import { ZoneFormComponent } from './zone-form.component';
import { ZoneListComponent } from './zone-list.component';
import { ZoneAddLocationComponent, ZoneLocationsComponent } from './zone-locations.component';
import { ZoneMapComponent } from './zone-map.component';
import { ZoneReportsComponent } from './zone-reports.component';
import { ZoneStatusComponent } from './zone-status.component';
import { ZoneTransferComponent } from './zone-transfer.component';
import { ZoneWarehousesComponent } from './zone-warehouses.component';
import { VIEW_TITLE_KEYS, parseDetailsTab, parseZoneView, zoneBackTarget, type ZoneView } from './zones.logic';
import { ZonesStore } from './zones.store';
import { ZONE_STRINGS, zt } from './zones.strings';

/** Views that must not be replaced by a loading / error state: they are forms with nothing to read (mobile FORM_VIEWS). */
const FORM_VIEWS: readonly ZoneView[] = ['add_zone', 'add_location'];
const WAREHOUSE_VIEWS: readonly ZoneView[] = ['dashboard', 'details', 'warehouse_mapping'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Component({
  selector: 'tohfa-zone-management',
  standalone: true,
  imports: [
    CommonModule,
    CustomerStateComponent,
    ZoneDashboardComponent,
    ZoneListComponent,
    ZoneDetailsComponent,
    ZoneFormComponent,
    ZoneLocationsComponent,
    ZoneAddLocationComponent,
    ZoneMapComponent,
    ZoneFarmersComponent,
    ZoneAssignComponent,
    ZoneBulkAssignComponent,
    ZoneTransferComponent,
    ZoneWarehousesComponent,
    ZoneReportsComponent,
    ZoneStatusComponent,
  ],
  providers: [ZonesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  styles: [
    `
      :host {
        padding-bottom: var(--space-24);
      }
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-14);
        margin-bottom: var(--space-16);
      }
      .page-title-wrap {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .page-title {
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        margin: 0;
        line-height: 1.2;
      }
      .page-subtitle {
        margin: 2px 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .title-chip {
        width: 44px;
        height: 44px;
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .header-actions {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .overlay {
        position: fixed;
        inset: 0;
        background: var(--tohfa-neutral-950);
        background: color-mix(in srgb, var(--tohfa-neutral-950) 45%, transparent);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
      }
      .dialog {
        background: var(--tohfa-surface);
        border-radius: var(--r-dialog);
        box-shadow: var(--shadow-dialog);
        padding: var(--space-24);
        width: min(420px, 92vw);
      }
      .dialog h2 {
        margin: 0 0 var(--space-8);
        font-size: var(--fs-title-dialog);
      }
      .dialog p {
        margin: 0;
        color: var(--tohfa-slate);
        white-space: pre-line;
      }
    `,
  ],
  template: `
    <header class="page-header">
      <div class="page-title-wrap">
        <span class="title-chip" aria-hidden="true"><span class="material-symbols-outlined">location_on</span></span>
        <div>
          <h1 class="page-title">{{ title() }}</h1>
          <p class="page-subtitle">Manage agricultural zones, warehouse mappings, locations, and farmer coverage.</p>
        </div>
      </div>
      <div class="header-actions">
        <button type="button" class="btn" [attr.aria-label]="s['zones.ui.back']" (click)="back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ store.view() === 'dashboard' || store.fromDashboard() ? 'Back to Dashboard' : 'Back' }}</span>
        </button>
      </div>
    </header>

    <ng-container *ngIf="blocked(); else body">
      <tohfa-customer-state *ngIf="store.zonesState() === 'loading'" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state
        *ngIf="store.zonesState() === 'error'"
        kind="error"
        [message]="zonesError()"
        (retry)="store.loadZones()"
      ></tohfa-customer-state>
    </ng-container>

    <ng-template #body>
      <ng-container [ngSwitch]="store.view()">
        <tohfa-zone-dashboard *ngSwitchCase="'dashboard'"></tohfa-zone-dashboard>
        <tohfa-zone-list *ngSwitchCase="'list'"></tohfa-zone-list>
        <tohfa-zone-details *ngSwitchCase="'details'"></tohfa-zone-details>
        <tohfa-zone-form *ngSwitchCase="'add_zone'" mode="add"></tohfa-zone-form>
        <tohfa-zone-form *ngSwitchCase="'edit_zone'" mode="edit"></tohfa-zone-form>
        <tohfa-zone-locations *ngSwitchCase="'location_management'"></tohfa-zone-locations>
        <tohfa-zone-add-location *ngSwitchCase="'add_location'"></tohfa-zone-add-location>
        <tohfa-zone-map *ngSwitchCase="'zone_map'"></tohfa-zone-map>
        <tohfa-zone-farmers *ngSwitchCase="'farmer_list'"></tohfa-zone-farmers>
        <tohfa-zone-assign *ngSwitchCase="'assign_farmers'"></tohfa-zone-assign>
        <tohfa-zone-bulk-assign *ngSwitchCase="'bulk_assign'"></tohfa-zone-bulk-assign>
        <!-- assigned_farmers: mobile draws it only for an assignment result, which no endpoint can produce. -->
        <ng-container *ngSwitchCase="'assigned_farmers'"></ng-container>
        <tohfa-zone-transfer *ngSwitchCase="'farmer_transfer'"></tohfa-zone-transfer>
        <tohfa-zone-warehouses *ngSwitchCase="'warehouse_mapping'"></tohfa-zone-warehouses>
        <tohfa-zone-reports *ngSwitchCase="'zone_reports'"></tohfa-zone-reports>
        <tohfa-zone-status *ngSwitchCase="'zone_status_deactivation'"></tohfa-zone-status>
      </ng-container>
    </ng-template>

    <div *ngIf="store.notice() as n" class="overlay" (click)="store.notice.set(null)">
      <div class="dialog" role="alertdialog" aria-modal="true" [attr.aria-label]="n.title" (click)="$event.stopPropagation()">
        <h2>{{ n.title }}</h2>
        <p *ngIf="n.body">{{ n.body }}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="store.notice.set(null)">{{ s['zones.ui.close'] }}</button>
        </div>
      </div>
    </div>
  `,
})
export class ZoneManagementComponent implements OnInit {
  readonly store = inject(ZonesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  readonly s = ZONE_STRINGS;

  readonly title = computed(() => zt(VIEW_TITLE_KEYS[this.store.view()]));
  /** Mobile `blocked`: loading and failure replace every view that reads zones; an EMPTY list is a real answer. */
  readonly blocked = computed(() => {
    const state = this.store.zonesState();
    return (state === 'loading' || state === 'error') && !FORM_VIEWS.includes(this.store.view());
  });
  readonly zonesError = computed(() => errorMessage(this.store.zonesError()));

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.store.dispose());
    this.store.loadZones();
    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const view = parseZoneView(params['view']);
      const zone = typeof params['zone'] === 'string' && UUID_RE.test(params['zone']) ? (params['zone'] as string) : null;
      const rawFrom = params['from'];
      this.store.view.set(view);
      this.store.zoneId.set(zone);
      this.store.tab.set(parseDetailsTab(params['tab']));
      this.store.fromDashboard.set(rawFrom === 'home');
      this.store.from.set(typeof rawFrom === 'string' && rawFrom !== 'home' ? parseZoneView(rawFrom) : null);
      this.loadFor(view, zone);
    });
  }

  /** The reads each view needs, as mobile enables its hooks per view. */
  private loadFor(view: ZoneView, zone: string | null): void {
    if (WAREHOUSE_VIEWS.includes(view)) this.store.loadWarehouses();
    if (zone !== null) this.store.loadDetail(zone);
    if (view === 'details' || view === 'farmer_list') this.store.loadZoneFarmers(zone);
    if (view === 'assign_farmers' || view === 'bulk_assign') this.store.loadAllFarmers();
  }

  /** Mobile handleHeaderBack; the dashboard (or a view entered from the console dashboard) leaves the module. */
  back(): void {
    const view = this.store.view();
    if (view === 'assign_farmers' && this.store.assignStep() > 1) {
      this.store.assignStep.update((step) => (step - 1) as 1 | 2 | 3 | 4);
      return;
    }
    if (view === 'bulk_assign' && this.store.bulkStep() === 2) {
      this.store.bulkStep.set(1);
      return;
    }
    const target = zoneBackTarget(view, this.store.from());
    if (target === null || (this.store.fromDashboard() && view !== 'dashboard')) {
      this.store.leaveModule();
      return;
    }
    this.store.go(target, { tab: target === 'details' ? this.store.tab() : undefined });
  }
}
