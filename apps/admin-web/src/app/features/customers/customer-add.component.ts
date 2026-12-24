/**
 * Add Customer (view `add_customer`), aligned with the Super Admin mobile screen
 * (Dev: apps/mobile/src/roles/admin/screens/dashboard/AddCustomerScreen.tsx).
 *
 * POST /admin/customers (customer.record.create). Validation order and messages, the +91 mobile
 * rule, the Ooty / Tamil Nadu defaults and "address only when line 1 is filled" are mobile's and
 * live in customers.logic.ts (tested). The preferred-warehouse picker lists active warehouses from
 * GET /warehouses and is drawn only with `warehouse.all.view`, as on mobile.
 *
 * Business type is free text, as on mobile and in the API (a string up to 100 characters); the
 * old web dropdown offered values the API does not define.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, type OnInit, Output, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import {
  ADD_CUSTOMER_TYPES,
  CUSTOMER_CREATE_PERMISSION,
  WAREHOUSE_LIST_PERMISSION,
  buildCreateCustomerBody,
  emptyAddCustomerDraft,
  errorMessage,
  validateAddCustomer,
  type AddCustomerDraft,
  type CreateAdminCustomerResponseDto,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ADD_CONFLICT_BY_DETAIL, ADD_CUSTOMER_STRINGS } from './customers.strings';

@Component({
  selector: 'tohfa-customer-add',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-16);
        align-items: start;
      }

      .form-col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
      }

      .form-card-title {
        font-size: var(--fs-section);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
        margin: 0 0 var(--space-14);
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
        margin-bottom: var(--space-12);
      }

      .field:last-child {
        margin-bottom: 0;
      }

      .field-label {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
      }

      .req {
        color: var(--err);
      }

      .control {
        height: 44px;
        padding: 0 var(--space-12);
        border: var(--border-input);
        border-radius: var(--tohfa-radius-input);
        background: var(--tohfa-surface);
        font-family: var(--font);
        font-size: var(--fs-input);
        color: var(--tohfa-ink);
        outline: none;
        width: 100%;
      }

      .control:focus {
        border-color: var(--tohfa-amber);
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      .form-footer {
        position: sticky;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-10);
        margin-top: var(--space-20);
        padding: var(--space-12) var(--space-16);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        box-shadow: var(--shadow-card);
      }

      .form-footer .btn {
        min-height: 44px;
        min-width: 120px;
      }

      .form-error {
        flex: 1 1 auto;
        margin: 0;
        color: var(--err);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }

      @media (max-width: 960px) {
        .form-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <header class="page-header">
      <div class="page-title-wrap">
        <span class="page-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">person_add</span>
        </span>
        <div>
          <h1 class="page-title">{{ s.TITLE }}</h1>
          <p class="page-subtitle">Create a new Retail, B2B, or HORECA customer account.</p>
        </div>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-outline" [attr.aria-label]="s.CANCEL" (click)="cancel.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>Back</span>
        </button>
      </div>
    </header>

    <div *ngIf="!canCreate" class="state" role="status">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">lock</span>
      <p class="state-subtitle">{{ s.NO_PERMISSION }}</p>
    </div>

    <form *ngIf="canCreate" (ngSubmit)="save()" novalidate>
      <div class="form-grid">
        <div class="form-col">
          <section class="card" aria-labelledby="sec-personal">
            <h2 id="sec-personal" class="form-card-title">{{ s.SECTION_PERSONAL }}</h2>
            <label class="field">
              <span class="field-label">{{ s.NAME }} <span class="req" aria-hidden="true">*</span></span>
              <input class="control" name="name" [(ngModel)]="draft.name" required maxlength="100" autocomplete="off" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.MOBILE }} <span class="req" aria-hidden="true">*</span></span>
              <input
                class="control"
                name="mobile"
                type="tel"
                inputmode="tel"
                [(ngModel)]="draft.mobile"
                [placeholder]="s.MOBILE_PLACEHOLDER"
                required
                autocomplete="off"
              />
            </label>
            <label class="field">
              <span class="field-label">{{ s.EMAIL }}</span>
              <input class="control" name="email" type="email" [(ngModel)]="draft.email" autocomplete="off" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.CUSTOMER_TYPE }}</span>
              <select class="control" name="customerType" [(ngModel)]="draft.customerType">
                <option *ngFor="let t of types" [ngValue]="t">{{ s.TYPE_OPTION[t] }}</option>
              </select>
            </label>
          </section>

          <section class="card" aria-labelledby="sec-address">
            <h2 id="sec-address" class="form-card-title">{{ s.SECTION_ADDRESS }}</h2>
            <label class="field">
              <span class="field-label">{{ s.ADDRESS_LINE1 }}</span>
              <input class="control" name="addressLine1" [(ngModel)]="draft.addressLine1" maxlength="255" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.ADDRESS_LINE2 }}</span>
              <input class="control" name="addressLine2" [(ngModel)]="draft.addressLine2" maxlength="255" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.CITY }}</span>
              <input class="control" name="city" [(ngModel)]="draft.city" maxlength="100" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.STATE }}</span>
              <input class="control" name="state" [(ngModel)]="draft.state" maxlength="100" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.PIN_CODE }}</span>
              <input class="control" name="pinCode" inputmode="numeric" [(ngModel)]="draft.pinCode" maxlength="6" />
            </label>
          </section>
        </div>

        <div class="form-col">
          <section class="card" aria-labelledby="sec-business">
            <h2 id="sec-business" class="form-card-title">{{ s.SECTION_BUSINESS }}</h2>
            <label class="field">
              <span class="field-label">{{ s.BUSINESS_NAME }}</span>
              <input class="control" name="businessName" [(ngModel)]="draft.businessName" maxlength="200" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.BUSINESS_TYPE }}</span>
              <input class="control" name="businessType" [(ngModel)]="draft.businessType" maxlength="100" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.GSTIN }}</span>
              <input class="control" name="gstin" [(ngModel)]="draft.gstin" maxlength="15" autocapitalize="characters" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.BIZ_ADDRESS_LINE1 }}</span>
              <input class="control" name="bizAddressLine1" [(ngModel)]="draft.bizAddressLine1" maxlength="255" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.CITY }}</span>
              <input class="control" name="bizCity" [(ngModel)]="draft.bizCity" maxlength="100" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.STATE }}</span>
              <input class="control" name="bizState" [(ngModel)]="draft.bizState" maxlength="100" />
            </label>
            <label class="field">
              <span class="field-label">{{ s.PIN_CODE }}</span>
              <input class="control" name="bizPinCode" inputmode="numeric" [(ngModel)]="draft.bizPinCode" maxlength="6" />
            </label>
          </section>

          <section class="card" aria-labelledby="sec-prefs">
            <h2 id="sec-prefs" class="form-card-title">{{ s.SECTION_PREFERENCES }}</h2>
            <!-- Mobile hides the picker (and its note) without warehouse.all.view; so do we. -->
            <ng-container *ngIf="canViewWarehouses">
              <label class="field">
                <span class="field-label">{{ s.PREFERRED_WAREHOUSE }}</span>
                <select class="control" name="preferredWarehouseId" [(ngModel)]="draft.preferredWarehouseId">
                  <option [ngValue]="null">{{ s.WAREHOUSE_NONE }}</option>
                  <option *ngFor="let w of warehouses()" [ngValue]="w.id">{{ w.name }}</option>
                </select>
              </label>
              <p class="helper-note">{{ s.COMMUNICATION_PREFS }}</p>
            </ng-container>
          </section>
        </div>
      </div>

      <div class="form-footer">
        <p *ngIf="formError() !== null" class="form-error" role="alert">{{ formError() }}</p>
        <button type="button" class="btn btn-outline" (click)="cancel.emit()">{{ s.CANCEL }}</button>
        <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ saving() ? s.SAVING : s.SAVE }}</button>
      </div>
    </form>
  `,
})
export class CustomerAddComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  @Output() readonly cancel = new EventEmitter<void>();
  @Output() readonly created = new EventEmitter<CreateAdminCustomerResponseDto>();

  readonly s = ADD_CUSTOMER_STRINGS;
  readonly types = ADD_CUSTOMER_TYPES;
  readonly canCreate = this.rbac.can(CUSTOMER_CREATE_PERMISSION);
  readonly canViewWarehouses = this.rbac.can(WAREHOUSE_LIST_PERMISSION);

  draft: AddCustomerDraft = emptyAddCustomerDraft();
  readonly warehouses = signal<WarehouseDto[]>([]);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  ngOnInit(): void {
    if (!this.canCreate || !this.canViewWarehouses) return;
    // A failed warehouse read leaves only "None", as mobile's picker does; the form still saves.
    this.customers
      .listActiveWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (list) => this.warehouses.set(list), error: () => this.warehouses.set([]) });
  }

  save(): void {
    if (this.saving()) return;
    const invalid = validateAddCustomer(this.draft);
    if (invalid !== null) {
      this.formError.set(invalid);
      return;
    }
    this.formError.set(null);
    this.saving.set(true);
    this.customers
      .create(buildCreateCustomerBody(this.draft))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.saving.set(false);
          this.created.emit(res);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.formError.set(errorMessage(err, { conflict: this.s.ERROR_CONFLICT, conflictByDetail: ADD_CONFLICT_BY_DETAIL }));
        },
      });
  }
}
