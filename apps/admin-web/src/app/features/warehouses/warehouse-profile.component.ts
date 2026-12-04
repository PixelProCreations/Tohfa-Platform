/**
 * Warehouse Profile (route `/warehouses/:id`, design "Warehouse Profile").
 *
 * Reached from the Warehouses list (row name / View). Guarded by GET /warehouses/{id}'s own
 * `warehouse.own.view`.
 *
 * DATA IS MOCKED (warehouse-view.mock.ts via WarehouseViewService), by request, with the design's
 * values. The service keeps the real calls' signatures:
 * - Name, ID, status, type, coordinates: `warehouse()` (GET /warehouses/{id}).
 * - Region, location line, Storage Locations, Current Stock: `profile()` (no endpoint yet).
 * - Assigned Admin / Assigned SWA: `subWarehouseAdmins()` (GET /admin/sub-warehouse-admins).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import { mapLink, pickAssignedAdmin } from './warehouse-view.logic';
import {
  WarehouseViewService,
  type SubWarehouseAdmin,
  type WarehouseDetail,
  type WarehouseProfileView,
} from './warehouse-view.service';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';
import { formatKg } from './warehouses-list.logic';

interface SectionTile {
  key: string;
  icon: string;
  label: string;
  link: string[];
}

@Component({
  selector: 'tohfa-warehouse-profile',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      /* ---------- Hero banner ---------- */
      .hero {
        display: grid;
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 3fr);
        align-items: center;
        gap: var(--space-20);
        padding: var(--space-18) var(--space-20);
        border-radius: var(--r-card);
        background: linear-gradient(90deg, var(--tohfa-amber), var(--tohfa-amber-active));
        color: var(--tohfa-neutral-white);
      }
      /* All banner text is white: styles.css colours h1/h2 and p directly, so every descendant
         inherits the banner's colour explicitly instead. */
      .hero * {
        color: inherit;
      }
      .hero-id {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        padding-right: var(--space-20);
        border-right: 1px solid var(--tohfa-amber-border);
      }
      .hero-chip {
        flex: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-hover);
      }
      .hero-chip .icon {
        font-size: var(--icon-nav);
      }
      .hero-name {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-xbold);
      }
      .hero-code {
        margin: var(--space-4) 0 var(--space-6);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .hero-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-4) var(--space-8);
        border-radius: var(--r-xs);
        background: var(--tohfa-amber-hover);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .hero-badge::before {
        content: '';
        width: var(--space-6);
        height: var(--space-6);
        border-radius: var(--r-circle);
        background: currentColor;
      }
      .hero-stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        text-align: center;
      }
      .hero-stats .icon {
        font-size: var(--icon-filter);
      }
      .hero-stats dt {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-4);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .hero-stats dd {
        margin: var(--space-6) 0 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }

      /* ---------- Body grid ---------- */
      .grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-16);
        align-items: start;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
      }
      .overview .field {
        padding-bottom: var(--space-10);
        border-bottom: var(--border-divider);
      }
      .note {
        display: flex;
        gap: var(--space-8);
        margin: var(--space-14) 0 0;
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-md);
        background: var(--info-bg);
        border: 1px solid var(--info-bd);
        color: var(--info);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
      }
      .note .icon {
        font-size: var(--icon-row-action);
      }
      .map-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
        margin-top: var(--space-14);
        padding: var(--space-10) var(--space-12);
        border: var(--border-input);
        border-radius: var(--r-md);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .map-row .label {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        color: var(--tohfa-ink);
      }
      .map-row .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-brown);
      }
      .map-row a {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        color: var(--tohfa-brown);
        text-decoration: none;
      }

      /* ---------- Section tiles ---------- */
      .tiles {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .tile {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-10) var(--space-12);
        border: var(--border-card);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        text-decoration: none;
      }
      .tile:hover,
      .tile:focus-visible {
        border-color: var(--tohfa-amber);
        box-shadow: var(--tohfa-focus-ring);
      }
      .tile .label {
        flex: 1;
      }
      .tile .chevron {
        color: var(--tohfa-muted);
        font-size: var(--icon-chevron);
      }

      @media (max-width: 1200px) {
        .hero,
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
        .hero-id {
          border-right: none;
          padding-right: 0;
        }
        .tiles {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <a class="back" routerLink="/warehouses">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_LIST }}
    </a>

    <header class="page-head">
      <div class="head-title">
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">home</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.PROFILE_TITLE }}</h1>
          <p class="page-subtitle">{{ S.PROFILE_SUBTITLE }}</p>
        </div>
      </div>
      <a
        *ngIf="canEdit && warehouse() as w"
        class="tohfa-btn tohfa-btn-primary"
        [routerLink]="['/warehouses', w.id, 'edit']"
        [attr.aria-label]="S.editWarehouse(w.name)"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.EDIT }}
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="loading()" role="status">{{ S.LOADING }}</p>
    <div class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">
      {{ S.LOAD_ERROR }}
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="load()">{{ S.RETRY }}</button>
    </div>

    <ng-container *ngIf="warehouse() as w">
      <section class="hero" [attr.aria-label]="w.name">
        <div class="hero-id">
          <span class="hero-chip" aria-hidden="true">
            <span class="material-symbols-outlined icon">warehouse</span>
          </span>
          <div>
            <h2 class="hero-name">{{ w.name }}</h2>
            <p class="hero-code">{{ S.warehouseId(w.code) }}</p>
            <span class="hero-badge">{{ w.isActive ? S.ACTIVE : S.INACTIVE }}</span>
          </div>
        </div>
        <dl class="hero-stats">
          <div>
            <dt><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.STAT_LOCATIONS }}</dt>
            <dd>{{ locationsText() }}</dd>
          </div>
          <div>
            <dt><span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.STAT_STOCK }}</dt>
            <dd>{{ stockText() }}</dd>
          </div>
          <div>
            <dt><span class="material-symbols-outlined icon" aria-hidden="true">groups</span>{{ S.STAT_ADMIN }}</dt>
            <dd>{{ adminCodeText() }}</dd>
          </div>
          <div>
            <dt><span class="material-symbols-outlined icon" aria-hidden="true">home_work</span>{{ S.STAT_TYPE }}</dt>
            <dd>{{ S.TYPE[w.type] }}</dd>
          </div>
        </dl>
      </section>

      <div class="grid">
        <div class="col">
          <section class="card">
            <h2 class="card-head">
              <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.INFO_TITLE }}</span>
            </h2>
            <div class="card-body">
              <dl class="fields">
                <div class="field"><dt>{{ S.F_NAME }}</dt><dd>{{ w.name }}</dd></div>
                <div class="field"><dt>{{ S.F_ID }}</dt><dd>{{ w.code }}</dd></div>
                <div class="field">
                  <dt>{{ S.F_STATUS }}</dt>
                  <dd>
                    <span class="tohfa-badge tohfa-badge-sm" [ngClass]="w.isActive ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
                      {{ w.isActive ? S.ACTIVE : S.INACTIVE }}
                    </span>
                  </dd>
                </div>
                <div class="field"><dt>{{ S.F_TYPE }}</dt><dd>{{ S.TYPE[w.type] }}</dd></div>
                <div class="field">
                  <dt>{{ S.F_REGION }}</dt>
                  <dd>{{ profile()?.region ?? S.DASH }}</dd>
                </div>
                <div class="field"><dt>{{ S.F_ASSIGNED_SWA }}</dt><dd>{{ adminNameText() }}</dd></div>
              </dl>
            </div>
          </section>

          <section class="card">
            <h2 class="card-head">
              <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ S.LOCATION_TITLE }}</span>
            </h2>
            <div class="card-body">
              <dl class="fields">
                <div class="field full"><dt>{{ S.F_LOCATION }}</dt><dd>{{ addressText() }}</dd></div>
              </dl>
              <div class="map-row">
                <span class="label"><span class="material-symbols-outlined icon" aria-hidden="true">map</span>{{ S.MAP_PREVIEW }}</span>
                <a *ngIf="mapUrl() as url; else noMap" [href]="url" target="_blank" rel="noopener noreferrer">
                  {{ S.OPEN_MAP }}<span class="visually-hidden"> {{ S.OPENS_NEW_TAB }}</span>
                  <span class="material-symbols-outlined icon" aria-hidden="true">open_in_new</span>
                </a>
                <ng-template #noMap><span class="muted">{{ S.NO_COORDINATES }}</span></ng-template>
              </div>
            </div>
          </section>
        </div>

        <section class="card overview">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.OVERVIEW_TITLE }}</span>
          </h2>
          <div class="card-body">
            <dl class="fields">
              <div class="field"><dt>{{ S.STAT_LOCATIONS }}</dt><dd>{{ locationsText() }}</dd></div>
              <div class="field">
                <dt>{{ S.ACTIVE }}</dt>
                <dd [ngClass]="w.isActive ? 'ok-text' : 'err-text'">{{ w.isActive ? S.YES : S.NO }}</dd>
              </div>
              <div class="field"><dt>{{ S.STAT_ADMIN }}</dt><dd>{{ adminCodeText() }}</dd></div>
              <div class="field"><dt>{{ S.STAT_STOCK }}</dt><dd>{{ stockText() }}</dd></div>
            </dl>
            <p class="note">
              <span class="material-symbols-outlined icon" aria-hidden="true">info</span>
              <span>{{ S.OVERVIEW_NOTE }}</span>
            </p>
          </div>
        </section>
      </div>

      <section class="card" *ngIf="tiles().length > 0">
        <h2 class="card-head">
          <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">grid_view</span>{{ S.SECTIONS_TITLE }}</span>
        </h2>
        <div class="card-body">
          <ul class="tiles">
            <li *ngFor="let t of tiles()">
              <a class="tile" [routerLink]="t.link">
                <span class="row-chip" aria-hidden="true"><span class="material-symbols-outlined icon">{{ t.icon }}</span></span>
                <span class="label">{{ t.label }}</span>
                <span class="material-symbols-outlined chevron" aria-hidden="true">chevron_right</span>
              </a>
            </li>
          </ul>
        </div>
      </section>
    </ng-container>
  `,
})
export class WarehouseProfileComponent implements OnInit {
  private readonly service = inject(WarehouseViewService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  private readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  // UI gating only; every call is re-checked by the API's requirePermission.
  /** PATCH /warehouses/{id}'s code: the header Edit button. */
  readonly canEdit = this.rbac.canMutate('warehouse.profile.edit');
  /** Each tile is shown with its target route's own guard code, so no tile leads to Forbidden. */
  private readonly canViewWarehouse = this.rbac.can('warehouse.own.view');
  private readonly canViewLocations = this.rbac.can('inventory.batch.view');
  private readonly canViewDocuments = this.rbac.can('warehouse.document.view');

  readonly warehouse = signal<WarehouseDetail | null>(null);
  readonly profile = signal<WarehouseProfileView | null>(null);
  readonly admin = signal<SubWarehouseAdmin | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  readonly locationsText = computed(() => {
    const p = this.profile();
    return p ? String(p.storageLocationCount) : S.DASH;
  });

  readonly stockText = computed(() => {
    const p = this.profile();
    return p ? S.kg(formatKg(p.currentStockGrams)) : S.DASH;
  });

  readonly adminCodeText = computed(() => {
    const a = this.admin();
    return a ? (a.adminCode ?? a.fullName) : S.DASH;
  });

  readonly adminNameText = computed(() => this.admin()?.fullName ?? S.DASH);

  readonly addressText = computed(() => this.profile()?.locationLine ?? S.DASH);

  readonly mapUrl = computed(() => {
    const w = this.warehouse();
    return w ? mapLink(w.latitude, w.longitude) : null;
  });

  readonly tiles = computed((): SectionTile[] => {
    const base = ['/warehouses', this.id];
    const tiles: SectionTile[] = [];
    if (this.canViewLocations) {
      tiles.push({ key: 'storage', icon: 'home', label: S.TILE_STORAGE, link: [...base, 'storage'] });
    }
    if (this.canViewWarehouse) {
      tiles.push({ key: 'operating', icon: 'schedule', label: S.TILE_OPERATING, link: [...base, 'operating'] });
      tiles.push({ key: 'contact', icon: 'call', label: S.TILE_CONTACT, link: [...base, 'contact'] });
    }
    if (this.canViewDocuments) {
      tiles.push({ key: 'documents', icon: 'description', label: S.TILE_DOCUMENTS, link: [...base, 'documents'] });
    }
    return tiles;
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      warehouse: this.service.warehouse(this.id),
      profile: this.service.profile(this.id),
      admin: this.service.subWarehouseAdmins(this.id).pipe(map((r) => pickAssignedAdmin(r.items))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ warehouse, profile, admin }) => {
          this.warehouse.set(warehouse);
          this.profile.set(profile);
          this.admin.set(admin);
          this.loading.set(false);
        },
        error: () => {
          this.warehouse.set(null);
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }
}
