/**
 * Add Expense modal (design 31, SA-M11-S01a), reused prefilled as "Edit Expense" from the detail
 * page (70) and the list's row menu.
 *
 * Validation mirrors BR-62 §3 (category, real date, amount > 0 in integer paise, description,
 * payment method) so the modal never sends what the server must refuse; the server re-checks.
 * One Idempotency-Key per opening, so a double-clicked Save records the expense once (BR-62 §2).
 * The supporting document is kept as a file name only — nothing is uploaded (see the service's
 * spec gap 3).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, HostListener, Input, Output, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { FINANCE_STYLES } from '../finance-reports/finance.styles';
import {
  CATEGORIES,
  PAYMENT_METHODS,
  draftFromExpense,
  emptyDraft,
  istNow,
  validateDraft,
  type DraftField,
  type Expense,
  type ExpenseDraft,
} from './expenses.logic';
import { ExpensesService } from './expenses.service';
import { EXPENSES_STRINGS as S } from './expenses.strings';

@Component({
  selector: 'tohfa-add-expense-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      :host { display: contents; }
      .dialog { max-width: calc(var(--space-32) * 16); }
      /* Routed-page mode: same card, laid out in the page flow instead of floating over a scrim. */
      .scrim.page-mode { position: static; inset: auto; z-index: auto; background: none; backdrop-filter: none; padding: var(--space-16); }
      .scrim.page-mode .dialog { max-height: none; margin: 0 auto; }
      .section { display: flex; flex-direction: column; gap: var(--space-10); padding: var(--space-14); border: var(--border-card); border-radius: var(--r-card); }
      .section h3 { margin: 0; font-size: var(--fs-cell); font-weight: var(--fw-xbold); color: var(--tohfa-brown); }
      .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12); }
      .field { display: flex; flex-direction: column; }
      .field .tohfa-label { font-size: var(--fs-badge); }
      .amount { position: relative; display: flex; align-items: center; }
      .amount .cur { position: absolute; left: var(--space-12); font-weight: var(--fw-xbold); }
      .amount input { padding-left: var(--space-28); font-weight: var(--fw-xbold); font-size: var(--fs-card); border-color: var(--tohfa-amber-border); }
      .tohfa-input { min-height: var(--tohfa-min-touch-target); border-radius: var(--tohfa-radius-input); }
      .tohfa-input.invalid { border-color: var(--err); }
      .err { margin: var(--space-4) 0 0; font-size: var(--fs-cap); color: var(--err); }
      .methods { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-10); }
      .method {
        min-height: var(--tohfa-min-touch-target);
        border: var(--border-card); border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface); color: var(--tohfa-ink);
        font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-bold); cursor: pointer;
      }
      .method.active { border-color: var(--tohfa-amber); background: var(--tohfa-page); }
      .method:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .docs { display: flex; align-items: center; gap: var(--space-10); flex-wrap: wrap; }
      .file-chip { display: inline-flex; align-items: center; gap: var(--space-4); max-width: 100%; font-size: var(--fs-cap); color: var(--tohfa-slate); }
      .file-chip span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dialog-foot { border-top: var(--border-divider); }
      @media (max-width: 640px) { .two { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <div class="tohfa-dialog-scrim scrim" [class.page-mode]="page" (click)="close()">
      <form class="tohfa-dialog dialog" role="dialog" aria-modal="true" [attr.aria-label]="title()" (click)="$event.stopPropagation()" (ngSubmit)="save()" novalidate>
        <div class="dialog-head">
          <h2><span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ title() }}</h2>
          <button type="button" class="dialog-close" [attr.aria-label]="S.CLOSE" (click)="close()"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
        </div>

        <div class="dialog-body">
          <p class="tohfa-banner tohfa-banner-danger" *ngIf="formError() as e" role="alert">{{ e }}</p>

          <section class="section">
            <h3>{{ S.SECTION_INFO }}</h3>
            <div class="two">
              <div class="field">
                <label class="tohfa-label" for="exp-category">{{ S.LABEL_CATEGORY }}</label>
                <select id="exp-category" name="category" class="tohfa-input" [class.invalid]="show('category')" [ngModel]="draft().category" (ngModelChange)="patch({ category: $event })" [attr.aria-invalid]="show('category')">
                  <option value="" disabled>{{ S.SELECT_CATEGORY }}</option>
                  <option *ngFor="let c of categories" [value]="c">{{ S.CATEGORY[c] }}</option>
                </select>
                <p class="err" *ngIf="show('category')">{{ message('category') }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="exp-date">{{ S.LABEL_DATE }}</label>
                <input id="exp-date" name="date" type="date" class="tohfa-input" [max]="today" [class.invalid]="show('date')" [ngModel]="draft().date" (ngModelChange)="patch({ date: $event ?? '' })" [attr.aria-invalid]="show('date')" />
                <p class="err" *ngIf="show('date')">{{ message('date') }}</p>
              </div>
            </div>
            <div class="field">
              <label class="tohfa-label" for="exp-amount">{{ S.LABEL_AMOUNT }}</label>
              <div class="amount">
                <span class="cur" aria-hidden="true">{{ S.CURRENCY }}</span>
                <input id="exp-amount" name="amount" type="text" inputmode="decimal" autocomplete="off" class="tohfa-input" [placeholder]="S.AMOUNT_PLACEHOLDER" [class.invalid]="show('amount')" [ngModel]="draft().amount" (ngModelChange)="patch({ amount: $event })" [attr.aria-invalid]="show('amount')" />
              </div>
              <p class="err" *ngIf="show('amount')">{{ message('amount') }}</p>
            </div>
            <div class="field">
              <label class="tohfa-label" for="exp-description">{{ S.LABEL_DESCRIPTION }}</label>
              <input id="exp-description" name="description" type="text" class="tohfa-input" [placeholder]="S.DESCRIPTION_PLACEHOLDER" [class.invalid]="show('description')" [ngModel]="draft().description" (ngModelChange)="patch({ description: $event })" [attr.aria-invalid]="show('description')" />
              <p class="err" *ngIf="show('description')">{{ message('description') }}</p>
            </div>
          </section>

          <section class="section" role="radiogroup" [attr.aria-label]="S.SECTION_PAYMENT">
            <h3>{{ S.SECTION_PAYMENT }}</h3>
            <div class="methods">
              <button *ngFor="let m of methods" type="button" role="radio" class="method" [class.active]="draft().paymentMethod === m" [attr.aria-checked]="draft().paymentMethod === m" (click)="patch({ paymentMethod: m })">
                {{ S.METHOD_PILL[m] }}
              </button>
            </div>
            <p class="err" *ngIf="show('paymentMethod')">{{ message('paymentMethod') }}</p>
          </section>

          <div class="two">
            <section class="section">
              <h3><label for="exp-vendor">{{ S.SECTION_VENDOR }}</label></h3>
              <input id="exp-vendor" name="vendor" type="text" class="tohfa-input" [placeholder]="S.VENDOR_PLACEHOLDER" [class.invalid]="show('vendor')" [ngModel]="draft().vendor" (ngModelChange)="patch({ vendor: $event })" />
              <p class="err" *ngIf="show('vendor')">{{ message('vendor') }}</p>
            </section>
            <section class="section">
              <h3>{{ S.SECTION_DOCUMENT }}</h3>
              <div class="docs">
                <button type="button" class="btn-icon" [attr.aria-label]="S.TAKE_PHOTO" (click)="camera.click()"><span class="material-symbols-outlined icon" aria-hidden="true">photo_camera</span></button>
                <button type="button" class="btn-icon" [attr.aria-label]="S.CHOOSE_IMAGE" (click)="gallery.click()"><span class="material-symbols-outlined icon" aria-hidden="true">image</span></button>
                <input #camera type="file" accept="image/*" capture="environment" hidden (change)="pick($event)" />
                <input #gallery type="file" accept="image/*,application/pdf" hidden (change)="pick($event)" />
              </div>
              <span class="file-chip" *ngIf="draft().receiptName as f">
                <span>{{ f }}</span>
                <button type="button" class="link-btn" [attr.aria-label]="S.REMOVE_DOCUMENT" (click)="patch({ receiptName: null })"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
              </span>
            </section>
          </div>
        </div>

        <div class="dialog-foot">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="close()">{{ S.CANCEL }}</button>
          <button type="submit" class="tohfa-btn tohfa-btn-primary" [disabled]="saving()">
            <span class="material-symbols-outlined icon" aria-hidden="true">save</span>{{ expense ? S.SAVE_CHANGES : S.SAVE }}
          </button>
        </div>
      </form>
    </div>
  `,
})
export class AddExpenseModalComponent implements OnInit {
  private readonly service = inject(ExpensesService);
  private readonly destroyRef = inject(DestroyRef);

  /** The expense being edited; null opens an empty "Add Expense". */
  @Input() expense: Expense | null = null;
  /** Render inline as a routed page rather than a modal overlay. */
  @Input() page = false;
  @Output() readonly saved = new EventEmitter<Expense>();
  @Output() readonly closed = new EventEmitter<void>();

  readonly S = S;
  readonly categories = CATEGORIES;
  readonly methods = PAYMENT_METHODS;
  /** The real Asia/Kolkata day bounds the date picker; the mock's own "today" is only the default. */
  readonly today = istNow(new Date()).slice(0, 10);
  private readonly idempotencyKey = crypto.randomUUID();

  readonly draft = signal<ExpenseDraft>(emptyDraft(''));
  readonly submitted = signal(false);
  readonly touched = signal<ReadonlySet<DraftField>>(new Set());
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  readonly errors = computed(() => validateDraft(this.draft(), this.today));
  readonly title = computed(() => (this.expense ? S.MODAL_EDIT_TITLE : S.MODAL_ADD_TITLE));

  ngOnInit(): void {
    this.draft.set(this.expense ? draftFromExpense(this.expense) : emptyDraft(this.service.defaultDate()));
  }

  @HostListener('document:keydown.escape')
  close(): void {
    if (!this.saving()) this.closed.emit();
  }

  patch(p: Partial<ExpenseDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
    const fields = Object.keys(p).filter((k): k is DraftField => k !== 'receiptName');
    this.touched.update((t) => new Set([...t, ...fields]));
    this.formError.set(null);
  }

  show(field: DraftField): boolean {
    return (this.submitted() || this.touched().has(field)) && this.errors()[field] !== undefined;
  }

  message(field: DraftField): string {
    const e = this.errors()[field];
    return e === undefined ? '' : S.errorText(field, e);
  }

  pick(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.patch({ receiptName: file.name });
    input.value = '';
  }

  save(): void {
    this.submitted.set(true);
    if (Object.keys(this.errors()).length > 0) {
      this.formError.set(S.FIX_ERRORS);
      return;
    }
    this.saving.set(true);
    const request = this.expense ? this.service.update(this.expense.id, this.draft()) : this.service.create(this.draft(), this.idempotencyKey);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (e) => {
        this.saving.set(false);
        this.saved.emit(e);
      },
      error: () => {
        this.saving.set(false);
        this.formError.set(S.SAVE_FAILED);
      },
    });
  }
}
