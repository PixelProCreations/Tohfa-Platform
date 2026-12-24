/**
 * GST & Business Details (view `gst_detail`, URL `?view=gst_detail&id=<uuid>`), ported from the
 * Super Admin mobile screen (Dev: apps/mobile/src/roles/admin/screens/customers-management/
 * GstBusinessDetailScreen.tsx, BR-323).
 *
 *   GET   /admin/customers/{id}   customer.detail.view
 *   PATCH /admin/customers/{id}   customer.profile.edit; GSTIN / registered name / GST address also
 *                                 need customer.gst_details.manage (BR-323 rule 6)
 *
 * A summary card (name, code, type, Recorded / Incomplete, missing items, invoices issued, last
 * updated) and a full-page form. Editable only with BOTH codes, read-only otherwise; the server
 * enforces the same split. Save sends ONLY the changed fields (gst-business.logic buildPatchBody);
 * a 422 is mapped back onto the fields; anything else is the worded problem (a 409's detail is
 * shown as the server wrote it, as on Add Customer). It moves no money, so no Idempotency-Key; the
 * button is disabled while the request is in flight so a double click cannot send it twice.
 * GST is recorded, not verified: the registration status and verification reference are fixed text.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  type OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent } from './customers-parts.component';
import { errorMessage, type AdminCustomerDetailDto } from './customers.logic';
import { CustomersService } from './customers.service';
import { ADD_CONFLICT_BY_DETAIL, DETAIL_STRINGS, ERROR_STRINGS, GST_BUSINESS_STRINGS } from './customers.strings';
import {
  GST_BILLING_FIELDS,
  GST_IDENTITY_FIELDS,
  GST_REGISTRATION_FIELDS,
  buildPatchBody,
  canSave,
  customerTypeLabel,
  fieldErrorsFromServer,
  formFromDetail,
  gstDetailAccess,
  gstFieldInput,
  gstFieldLabel,
  invoicesText,
  isBusinessType,
  isGstFieldEditable,
  lastUpdatedText,
  missingText,
  recordStatusOf,
  statusText,
  validateGstForm,
  type GstFormErrors,
  type GstFormField,
  type GstFormValues,
} from './gst-business.logic';

type LoadState = { kind: 'loading' } | { kind: 'notFound' } | { kind: 'error'; message: string } | { kind: 'ready' };

@Component({
  selector: 'tohfa-customer-gst-detail',
  standalone: true,
  // FormsModule turns the <form> into NgForm, so Enter / Save never does a native (page-reloading) submit.
  imports: [CommonModule, FormsModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [
    `
      .gst-layout {
        display: grid;
        grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }

      .gst-side {
        position: sticky;
        top: var(--space-16);
      }

      .side-card {
        padding: 0;
        overflow: hidden;
      }

      .side-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 13px 16px;
        background: #faf6ef;
        border-bottom: var(--border-divider);
      }

      .side-head h2 {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .summary-rows {
        display: flex;
        flex-direction: column;
        margin: 0;
        padding: var(--space-6) var(--space-16);
      }

      .gst-main {
        min-width: 0;
      }

      .form-section-card {
        padding: 0;
        overflow: hidden;
        margin-bottom: var(--space-16);
      }

      .form-section-head {
        padding: 13px 18px;
        background: #faf6ef;
        border-bottom: var(--border-divider);
      }

      .form-section-head h2 {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }

      .form-card {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
        padding: var(--space-18);
      }

      .field.full {
        grid-column: 1 / -1;
      }

      @media (max-width: 1050px) {
        .gst-layout {
          grid-template-columns: 1fr;
        }
        .gst-side {
          position: static;
        }
      }

      .readonly-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14) var(--space-20);
        padding: var(--space-18);
      }

      .ro-item {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }

      .ro-item.full {
        grid-column: 1 / -1;
      }

      .ro-label {
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-muted);
      }

      .ro-val {
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        overflow-wrap: anywhere;
      }

      .ro-val.empty {
        color: var(--tohfa-muted);
        font-weight: var(--fw-regular, 400);
      }

      @media (max-width: 680px) {
        .form-card,
        .readonly-grid {
          grid-template-columns: 1fr;
        }
      }

      .summary-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-10) 0;
        border-bottom: 1px solid var(--tohfa-divider);
        margin: 0;
      }

      .summary-row:last-child {
        border-bottom: 0;
      }

      .summary-row dt {
        font-size: var(--fs-dense);
        color: var(--tohfa-muted);
      }

      .summary-row dd {
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        text-align: right;
      }

      .summary-row dd.danger {
        color: var(--err);
      }

      .note {
        margin: var(--space-10) 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .field {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
      }

      .field-label {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
      }

      .control {
        min-height: 44px;
        padding: var(--space-10) var(--space-12);
        border: var(--border-input);
        border-radius: var(--tohfa-radius-input);
        background: var(--tohfa-surface);
        font-family: var(--font);
        font-size: var(--fs-input);
        color: var(--tohfa-ink);
        outline: none;
        width: 100%;
        box-sizing: border-box;
      }

      textarea.control {
        min-height: 88px;
        resize: vertical;
      }

      .control:focus {
        border-color: var(--tohfa-amber);
        box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
      }

      /* GSTIN reads upper-case as typed (mobile autoCapitalize="characters"); its example placeholder does not. */
      .control.upper {
        text-transform: uppercase;
      }

      .control.upper::placeholder {
        text-transform: none;
      }

      .control.invalid {
        border-color: var(--err);
      }

      .control:disabled,
      .control[readonly] {
        background: var(--tohfa-page);
        color: var(--tohfa-slate);
      }

      .helper {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-muted);
      }

      .field-error {
        margin: 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--err);
      }

      .locked {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
      }

      .locked .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-muted);
      }

      .save-bar {
        position: sticky;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-10);
        margin-top: var(--space-16);
        padding: var(--space-12) var(--space-16);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        box-shadow: var(--shadow-card);
      }

      .save-bar .btn {
        min-height: 44px;
        min-width: 120px;
      }

      .save-bar .field-error {
        flex: 1 1 auto;
      }

      .notice {
        margin: var(--space-12) 0 0;
        padding: var(--space-10) var(--space-14);
        border-radius: var(--r-card);
        background: var(--ok-bg);
        color: var(--ok);
        font-weight: var(--fw-semi);
      }
    `,
  ],
  template: `
    <tohfa-customer-page-header
      [title]="mode === 'edit' ? 'Edit GST & Business Details' : s.DETAILS_TITLE"
      [subtitle]="
        mode === 'edit'
          ? 'Update business identity, GSTIN registration, and billing address.'
          : 'View registered business identity, GSTIN status, and billing details.'
      "
      icon="apartment"
      [backText]="mode === 'edit' ? 'Back to GST Details' : 'Back to GST & Business'"
      (back)="back.emit()"
    >
      <button
        *ngIf="mode === 'view' && access.editable && state().kind === 'ready'"
        type="button"
        class="btn btn-primary"
        [attr.aria-label]="s.DETAILS_EDIT_A11Y"
        [title]="s.DETAILS_EDIT_A11Y"
        (click)="edit.emit()"
      >
        <span class="material-symbols-outlined" aria-hidden="true">edit</span>
        <span>Edit</span>
      </button>
    </tohfa-customer-page-header>

    <div class="content-narrow">
      <tohfa-customer-state
        *ngIf="!access.canView"
        kind="empty"
        icon="lock"
        [title]="s.NOT_AVAILABLE_TITLE"
        [subtitle]="s.NOT_AVAILABLE_SUBTITLE"
      ></tohfa-customer-state>

      <ng-container *ngIf="access.canView" [ngSwitch]="state().kind">
        <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'notFound'" kind="empty" icon="search_off" [title]="notFound"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="loadError()" (retry)="load()"></tohfa-customer-state>

        <ng-container *ngSwitchCase="'ready'">
          <ng-container *ngIf="detail() as d">
            <div class="gst-layout">
              <aside class="gst-side">
                <div class="card side-card">
                  <div class="side-head">
                    <h2>Record Summary</h2>
                    <span class="badge" [ngClass]="incomplete() ? 'tone-warning' : 'tone-success'">{{ statusLabel() }}</span>
                  </div>
                  <dl class="summary-rows" [attr.aria-label]="s.DETAILS_TITLE">
                    <div class="summary-row"><dt>{{ s.ROW.customerName }}</dt><dd>{{ d.name }}</dd></div>
                    <div class="summary-row"><dt>{{ s.ROW.customerId }}</dt><dd>{{ d.customerCode }}</dd></div>
                    <div class="summary-row"><dt>{{ s.ROW.customerType }}</dt><dd>{{ typeLabel(d) }}</dd></div>
                    <div class="summary-row">
                      <dt>{{ s.ROW.recordStatus }}</dt>
                      <dd><span class="badge" [ngClass]="incomplete() ? 'tone-warning' : 'tone-success'">{{ statusLabel() }}</span></dd>
                    </div>
                    <div class="summary-row">
                      <dt>{{ s.ROW.missing }}</dt>
                      <dd [class.danger]="(d.missingRequired ?? []).length > 0">{{ missing(d) }}</dd>
                    </div>
                    <div class="summary-row"><dt>{{ s.ROW.invoices }}</dt><dd>{{ invoices(d) }}</dd></div>
                    <div class="summary-row"><dt>{{ s.ROW.lastUpdated }}</dt><dd>{{ updated(d) }}</dd></div>
                  </dl>
                </div>

                <p *ngIf="!business(d)" class="note">{{ s.NOT_BUSINESS }}</p>
                <p *ngIf="!access.editable" class="note">{{ s.READ_ONLY_NOTE }}</p>
                <p *ngIf="masked()" class="note">{{ s.HIDDEN_NOTE }}</p>
              </aside>

              <!-- VIEW MODE: clean read-only detail cards -->
              <div *ngIf="mode === 'view'" class="gst-main">
                <p *ngIf="justSaved || saved()" class="notice" style="margin: 0 0 var(--space-14);" role="status" aria-live="polite">
                  {{ s.SAVED }}
                </p>

                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.identity }}</h2>
                  </div>
                  <div class="readonly-grid">
                    <div *ngFor="let f of identityFields" class="ro-item" [class.full]="input(f).multiline">
                      <span class="ro-label">{{ label(f) }}</span>
                      <span class="ro-val" [class.empty]="!valueOf(f).trim()">{{ valueOf(f).trim() || '—' }}</span>
                    </div>
                  </div>
                </div>

                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.gst }}</h2>
                  </div>
                  <div class="readonly-grid">
                    <div *ngFor="let f of registrationFields" class="ro-item" [class.full]="input(f).multiline">
                      <span class="ro-label">{{ label(f) }}</span>
                      <span class="ro-val" [class.empty]="!valueOf(f).trim()">{{ valueOf(f).trim() || '—' }}</span>
                    </div>
                    <div class="ro-item">
                      <span class="ro-label">{{ s.GST_STATUS }}</span>
                      <span class="ro-val">{{ s.GST_STATUS_VALUE }}</span>
                    </div>
                    <div class="ro-item">
                      <span class="ro-label">{{ s.VERIFICATION_REF }}</span>
                      <span class="ro-val">{{ s.VERIFICATION_REF_VALUE }}</span>
                    </div>
                  </div>
                </div>

                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.billing }}</h2>
                  </div>
                  <div class="readonly-grid">
                    <div *ngFor="let f of billingFields" class="ro-item" [class.full]="input(f).multiline">
                      <span class="ro-label">{{ label(f) }}</span>
                      <span class="ro-val" [class.empty]="!valueOf(f).trim()">{{ valueOf(f).trim() || '—' }}</span>
                    </div>
                    <div class="ro-item">
                      <span class="ro-label">{{ s.COUNTRY }}</span>
                      <span class="ro-val">{{ s.COUNTRY_VALUE }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- EDIT MODE: separate editable form screen -->
              <form *ngIf="mode === 'edit'" class="gst-main" novalidate (ngSubmit)="save()">
                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.identity }}</h2>
                  </div>
                  <div class="form-card">
                    <ng-container *ngFor="let f of identityFields">
                      <ng-container *ngTemplateOutlet="field; context: { $implicit: f }"></ng-container>
                    </ng-container>
                  </div>
                </div>

                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.gst }}</h2>
                  </div>
                  <div class="form-card">
                    <ng-container *ngFor="let f of registrationFields">
                      <ng-container *ngTemplateOutlet="field; context: { $implicit: f }"></ng-container>
                    </ng-container>
                    <div class="field">
                      <span class="field-label" id="gst-status-label">{{ s.GST_STATUS }}</span>
                      <div class="control locked" aria-labelledby="gst-status-label" role="note">
                        <span>{{ s.GST_STATUS_VALUE }}</span>
                        <span class="material-symbols-outlined" aria-hidden="true">info</span>
                      </div>
                    </div>
                    <div class="field">
                      <span class="field-label" id="gst-ref-label">{{ s.VERIFICATION_REF }}</span>
                      <div class="control locked" aria-labelledby="gst-ref-label" role="note">
                        <span>{{ s.VERIFICATION_REF_VALUE }}</span>
                        <span class="material-symbols-outlined" aria-hidden="true">lock</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="card form-section-card">
                  <div class="form-section-head">
                    <h2>{{ s.SECTION.billing }}</h2>
                  </div>
                  <div class="form-card">
                    <ng-container *ngFor="let f of billingFields">
                      <ng-container *ngTemplateOutlet="field; context: { $implicit: f }"></ng-container>
                    </ng-container>
                    <div class="field">
                      <span class="field-label" id="gst-country-label">{{ s.COUNTRY }}</span>
                      <div class="control locked" aria-labelledby="gst-country-label" role="note">
                        <span>{{ s.COUNTRY_VALUE }}</span>
                        <span class="material-symbols-outlined" aria-hidden="true">lock</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div *ngIf="access.editable || formError() !== null" class="save-bar">
                  <p *ngIf="formError() !== null" class="field-error" role="alert">{{ formError() }}</p>
                  <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="back.emit()">Cancel</button>
                  <button *ngIf="access.editable" type="submit" class="btn btn-primary" [disabled]="!saveEnabled()">
                    {{ saving() ? s.SAVING : s.SAVE }}
                  </button>
                </div>
                <p *ngIf="saved()" class="notice" role="status" aria-live="polite">{{ s.SAVED }}</p>
              </form>
            </div>
          </ng-container>
        </ng-container>
      </ng-container>
    </div>

    <ng-template #field let-f>
      <label class="field" [class.full]="input(f).multiline">
        <span class="field-label">{{ label(f) }}</span>
        <textarea
          *ngIf="input(f).multiline; else single"
          class="control"
          [class.invalid]="errorOf(f) !== undefined"
          [attr.aria-invalid]="errorOf(f) !== undefined"
          [attr.aria-describedby]="describedBy(f)"
          [value]="valueOf(f)"
          [readonly]="!editable(f)"
          (input)="setField(f, $any($event.target).value)"
        ></textarea>
        <ng-template #single>
          <input
            #control
            class="control"
            [attr.data-field]="f"
            [class.invalid]="errorOf(f) !== undefined"
            [attr.aria-invalid]="errorOf(f) !== undefined"
            [attr.aria-describedby]="describedBy(f)"
            [type]="input(f).type"
            [attr.inputmode]="input(f).inputMode ?? null"
            [attr.maxlength]="input(f).maxLength ?? null"
            [placeholder]="input(f).placeholder ?? ''"
            [class.upper]="input(f).uppercase === true"
            [value]="valueOf(f)"
            [readonly]="!editable(f)"
            autocomplete="off"
            (input)="setField(f, $any($event.target).value)"
          />
        </ng-template>
        <p *ngIf="f === 'gstin'" class="helper" [id]="'gst-help-' + f">{{ s.GSTIN_HELPER }}</p>
        <p *ngIf="errorOf(f) !== undefined" class="field-error" [id]="'gst-err-' + f">{{ errorOf(f) }}</p>
      </label>
    </ng-template>
  `,
})
export class CustomerGstDetailComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly rbac = inject(RbacService);

  /** The customer uuid; '' when the URL carried none (shown as not found, nothing is requested). */
  @Input({ required: true }) customerId = '';
  @Input() mode: 'view' | 'edit' = 'view';
  @Input() justSaved = false;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly edit = new EventEmitter<void>();
  @Output() readonly savedDone = new EventEmitter<void>();
  @ViewChild('control') private firstControl: ElementRef<HTMLInputElement> | undefined;

  readonly s = GST_BUSINESS_STRINGS;
  readonly notFound = DETAIL_STRINGS.NOT_FOUND;
  readonly identityFields = GST_IDENTITY_FIELDS;
  readonly registrationFields = GST_REGISTRATION_FIELDS;
  readonly billingFields = GST_BILLING_FIELDS;
  readonly access = gstDetailAccess((code) => this.rbac.can(code));

  readonly state = signal<LoadState>({ kind: 'loading' });
  readonly detail = signal<AdminCustomerDetailDto | null>(null);
  private readonly initial = signal<GstFormValues | null>(null);
  readonly values = signal<GstFormValues>(formFromDetail({} as AdminCustomerDetailDto));
  readonly errors = signal<GstFormErrors>({});
  readonly formError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly masked = computed(() => this.detail()?.piiMasked === true);
  readonly incomplete = computed(() => {
    const d = this.detail();
    return d === null || recordStatusOf(d) === 'INCOMPLETE';
  });
  readonly saveEnabled = computed(() => {
    const initial = this.initial();
    return this.access.editable && initial !== null && !this.saving() && canSave(initial, this.values(), this.options());
  });

  private loadSub: Subscription | undefined;

  ngOnInit(): void {
    this.destroyRef.onDestroy(() => this.loadSub?.unsubscribe());
    if (this.access.canView) this.load();
  }

  load(): void {
    this.loadSub?.unsubscribe();
    if (this.customerId === '') {
      this.state.set({ kind: 'notFound' });
      return;
    }
    this.state.set({ kind: 'loading' });
    this.loadSub = this.customers.get(this.customerId).subscribe({
      next: (dto) => {
        this.accept(dto);
        this.state.set({ kind: 'ready' });
      },
      error: (err: unknown) => {
        const notFound = (err as { problem?: { code?: unknown } } | null)?.problem?.code === 'NOT_FOUND';
        this.state.set(notFound ? { kind: 'notFound' } : { kind: 'error', message: errorMessage(err) });
      },
    });
  }

  /** The form starts from (or, after a save, restarts from) the server's record. */
  private accept(dto: AdminCustomerDetailDto): void {
    const start = formFromDetail(dto);
    this.detail.set(dto);
    this.initial.set(start);
    this.values.set(start);
    this.errors.set({});
  }

  private options(): { canManageGst: boolean } {
    return { canManageGst: this.access.canManageGst };
  }

  loadError(): string {
    const st = this.state();
    return st.kind === 'error' ? st.message : '';
  }

  errorOf(f: GstFormField): string | undefined {
    return this.errors()[f];
  }

  valueOf(f: GstFormField): string {
    return this.values()[f];
  }

  label(f: GstFormField): string {
    return gstFieldLabel(f);
  }

  input(f: GstFormField) {
    return gstFieldInput(f);
  }

  editable(f: GstFormField): boolean {
    return isGstFieldEditable(f, this.access.editable, this.masked());
  }

  describedBy(f: GstFormField): string | null {
    const ids = [f === 'gstin' ? `gst-help-${f}` : null, this.errors()[f] !== undefined ? `gst-err-${f}` : null].filter((x) => x !== null);
    return ids.length === 0 ? null : ids.join(' ');
  }

  typeLabel(d: AdminCustomerDetailDto): string {
    return customerTypeLabel(d.customerType);
  }

  statusLabel(): string {
    const d = this.detail();
    return d === null ? '' : statusText(recordStatusOf(d));
  }

  missing(d: AdminCustomerDetailDto): string {
    return missingText(d.missingRequired);
  }

  invoices(d: AdminCustomerDetailDto): string {
    return invoicesText(d.invoicesIssued);
  }

  updated(d: AdminCustomerDetailDto): string {
    return lastUpdatedText(d.updatedAt ?? d.createdAt);
  }

  business(d: AdminCustomerDetailDto): boolean {
    return isBusinessType(d.customerType);
  }

  /** Mobile's pencil focuses the first input (the legal/business name). */
  focusFirstInput(): void {
    const el = this.firstControl?.nativeElement ?? (this.host.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input.control');
    el?.focus();
  }

  setField(f: GstFormField, value: string): void {
    this.values.set({ ...this.values(), [f]: value });
    if (this.errors()[f] !== undefined) {
      const next = { ...this.errors() };
      delete next[f];
      this.errors.set(next);
    }
    this.saved.set(false);
  }

  save(): void {
    const initial = this.initial();
    if (!this.access.editable || initial === null || this.saving()) return;
    const values = this.values();
    const clientErrors = validateGstForm(values);
    this.errors.set(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;
    const body = buildPatchBody(initial, values, this.options());
    if (Object.keys(body).length === 0) return;
    this.formError.set(null);
    this.saving.set(true);
    this.customers
      .update(this.customerId, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.accept(updated);
          this.saved.set(true);
          this.savedDone.emit();
        },
        error: (err: unknown) => {
          this.saving.set(false);
          const problem = (err as { problem?: { code?: unknown; errors?: Record<string, string[]> } } | null)?.problem;
          if (problem?.code === 'VALIDATION_FAILED') {
            const mapped = fieldErrorsFromServer(problem.errors);
            this.errors.set(mapped.fields);
            this.formError.set(mapped.other[0] ?? (Object.keys(mapped.fields).length === 0 ? errorMessage(err) : null));
            return;
          }
          // A 409 names the clashing identifier (e.g. a GSTIN already on another customer, BR-160g).
          this.formError.set(errorMessage(err, { conflict: ERROR_STRINGS['CONFLICT']!, conflictByDetail: ADD_CONFLICT_BY_DETAIL }));
        },
      });
  }
}
