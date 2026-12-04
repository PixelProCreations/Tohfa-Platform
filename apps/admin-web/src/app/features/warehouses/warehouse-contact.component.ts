/**
 * Warehouse Contact (route `/warehouses/:id/contact`), read-only.
 *
 * NO REFERENCE DESIGN EXISTS for this screen. It is laid out like Operating Information and
 * Storage Information (back link, icon-chip header, tinted-header cards, label / value rows) so the
 * warehouse sections read as one set.
 *
 * Reached from the Warehouse Profile's "Warehouse Contact" tile. Guarded like the profile, by
 * GET /warehouses/{id}'s `warehouse.own.view`. Edit is shown only with
 * `canMutate('warehouse.profile.edit')` (PATCH /warehouses/{id}) and opens `/warehouses/:id/edit/contact`.
 *
 * DATA IS MOCKED (warehouse-view.mock.ts via WarehouseViewService), by request. The API's
 * `Warehouse` carries only `contactPhone`; every other contact field has no endpoint yet.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  WarehouseViewService,
  type WarehouseContactView,
  type WarehouseDetail,
} from './warehouse-view.service';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';

@Component({
  selector: 'tohfa-warehouse-contact',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      .grid {
        display: grid;
        grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
      }
      .field dd a {
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .field dd a:hover,
      .field dd a:focus-visible {
        color: var(--tohfa-amber-active);
        text-decoration: underline;
      }
      .value-icon {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
      .value-icon .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-brown);
      }
      .notes {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      @media (max-width: 1200px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <a class="back" [routerLink]="['/warehouses', id]">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_PROFILE }}
    </a>

    <header class="page-head">
      <div class="head-title">
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">call</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.CONTACT_TITLE }}</h1>
          <p class="page-subtitle">{{ S.CONTACT_SUBTITLE }}</p>
        </div>
      </div>
      <a
        *ngIf="canEdit"
        class="tohfa-btn tohfa-btn-primary"
        [routerLink]="['/warehouses', id, 'edit', 'contact']"
        [attr.aria-label]="S.editContact(warehouse()?.name ?? S.CONTACT_TITLE)"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.EDIT }}
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="loading()" role="status">{{ S.LOADING }}</p>
    <div class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">
      {{ S.CONTACT_ERROR }}
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="load()">{{ S.RETRY }}</button>
    </div>

    <div class="grid" *ngIf="contact() as c">
      <section class="card">
        <h2 class="card-head">
          <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ S.PRIMARY_CONTACT_TITLE }}</span>
        </h2>
        <div class="card-body">
          <dl class="fields">
            <div class="field"><dt>{{ S.C_NAME }}</dt><dd>{{ c.primary.name }}</dd></div>
            <div class="field"><dt>{{ S.C_DESIGNATION }}</dt><dd>{{ c.primary.designation }}</dd></div>
            <div class="field">
              <dt>{{ S.C_PHONE }}</dt>
              <dd>
                <a class="value-icon" [href]="tel(c.primary.phone)" [attr.aria-label]="S.callNumber(S.C_PHONE, c.primary.phone)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">smartphone</span>{{ c.primary.phone }}
                </a>
              </dd>
            </div>
            <div class="field">
              <dt>{{ S.C_ALT_PHONE }}</dt>
              <dd>
                <a class="value-icon" [href]="tel(c.primary.alternatePhone)" [attr.aria-label]="S.callNumber(S.C_ALT_PHONE, c.primary.alternatePhone)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">smartphone</span>{{ c.primary.alternatePhone }}
                </a>
              </dd>
            </div>
            <div class="field">
              <dt>{{ S.C_WAREHOUSE_EMAIL }}</dt>
              <dd>
                <a class="value-icon" [href]="mail(c.primary.warehouseEmail)" [attr.aria-label]="S.emailAddress(S.C_WAREHOUSE_EMAIL, c.primary.warehouseEmail)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">mail</span>{{ c.primary.warehouseEmail }}
                </a>
              </dd>
            </div>
            <div class="field">
              <dt>{{ S.C_PERSONAL_EMAIL }}</dt>
              <dd>
                <a class="value-icon" [href]="mail(c.primary.personalEmail)" [attr.aria-label]="S.emailAddress(S.C_PERSONAL_EMAIL, c.primary.personalEmail)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">mail</span>{{ c.primary.personalEmail }}
                </a>
              </dd>
            </div>
            <div class="field">
              <dt>{{ S.C_LANDLINE }}</dt>
              <dd>
                <a class="value-icon" [href]="tel(c.primary.landline)" [attr.aria-label]="S.callNumber(S.C_LANDLINE, c.primary.landline)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">call</span>{{ c.primary.landline }}
                </a>
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <div class="col">
        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">emergency</span>{{ S.EMERGENCY_CONTACT_TITLE }}</span>
          </h2>
          <div class="card-body">
            <dl class="fields">
              <div class="field"><dt>{{ S.C_EMERGENCY_NAME }}</dt><dd>{{ c.emergency.name }}</dd></div>
              <div class="field">
                <dt>{{ S.C_EMERGENCY_PHONE }}</dt>
                <dd>
                  <a class="value-icon" [href]="tel(c.emergency.phone)" [attr.aria-label]="S.callNumber(S.C_EMERGENCY_PHONE, c.emergency.phone)">
                    <span class="material-symbols-outlined icon" aria-hidden="true">call</span>{{ c.emergency.phone }}
                  </a>
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.ADDITIONAL_INFO_TITLE }}</span>
          </h2>
          <div class="card-body">
            <dl class="fields">
              <div class="field full"><dt>{{ S.C_NOTES }}</dt><dd class="notes">{{ c.notes }}</dd></div>
            </dl>
          </div>
        </section>
      </div>
    </div>
  `,
})
export class WarehouseContactComponent implements OnInit {
  private readonly service = inject(WarehouseViewService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';

  // UI gating only; the API re-checks PATCH /warehouses/{id} with requirePermission.
  readonly canEdit = this.rbac.canMutate('warehouse.profile.edit');

  readonly warehouse = signal<WarehouseDetail | null>(null);
  readonly contact = signal<WarehouseContactView | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({ warehouse: this.service.warehouse(this.id), contact: this.service.contact(this.id) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ warehouse, contact }) => {
          this.warehouse.set(warehouse);
          this.contact.set(contact);
          this.loading.set(false);
        },
        error: () => {
          this.contact.set(null);
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  /** `tel:` link for a displayed number (spaces removed). */
  tel(display: string): string {
    return `tel:${display.replace(/\s+/g, '')}`;
  }

  mail(address: string): string {
    return `mailto:${address}`;
  }
}
