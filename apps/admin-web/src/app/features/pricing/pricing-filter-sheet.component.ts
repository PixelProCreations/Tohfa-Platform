/** The Filters popup of the ceiling list, the retail list and the history (mobile PricingFilterSheet, RetailFilterSheet). */
import { ChangeDetectionStrategy, Component, inject, input, output, signal, type OnInit } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import { GRADE_ALL, GRADE_FILTER_OPTIONS, gradeFilterLabel, noValue, parseInForceDate, type CeilingFilterState } from './pricing-ceiling.logic';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';

@Component({
  selector: 'tohfa-pr-filter-sheet',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-produce-modal [title]="t('pricingCeiling.filter.title')" (closed)="closed.emit()">
      @if (showCategory()) {
        <label class="field">
          <span class="label">{{ t('pricingCeiling.filter.category') }}</span>
          <select class="select" data-autofocus (change)="setCategory(read($event))">
            <option value="" [selected]="!draft().categoryId">{{ t('pricingCeiling.filter.all') }}</option>
            @for (c of store.categories(); track c.id) {
              <option [value]="c.id" [selected]="draft().categoryId === c.id">{{ c.name }}</option>
            }
          </select>
        </label>
      }
      <label class="field">
        <span class="label">{{ t('pricingCeiling.filter.grade') }}</span>
        <select class="select" (change)="setGrade(read($event))">
          @for (g of grades; track g) {
            <option [value]="g" [selected]="draft().grade === g">{{ gradeLabel(g) }}</option>
          }
        </select>
      </label>
      @if (showDate()) {
        <label class="field">
          <span class="label">{{ t('pricingCeiling.filter.inForceOn') }}</span>
          <input class="input" type="text" inputmode="numeric" [placeholder]="t('pricingCeiling.filter.datePlaceholder')" [value]="draft().inForceOn" (input)="setDate(read($event))" />
          @if (dateError()) {
            <span class="error-text" role="alert">{{ t('pricingCeiling.filter.dateInvalid') }}</span>
          }
        </label>
      }
      <!-- A field of the mobile design with no API filter: the dash, disabled. -->
      <label class="field">
        <span class="label">{{ unavailable() }}</span>
        <input class="input" type="text" disabled [value]="dash" />
        <span class="hint">{{ t('pricingCeiling.filter.notAvailable') }}</span>
      </label>
      <div class="btn-row">
        <button type="button" class="btn" (click)="cleared.emit()">{{ t('pricingCeiling.filter.reset') }}</button>
        <button type="button" class="btn btn-primary" (click)="apply()">{{ t('pricingCeiling.filter.apply') }}</button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class PricingFilterSheetComponent implements OnInit {
  readonly store = inject(PricingStore);
  readonly applied = input.required<CeilingFilterState>();
  readonly showCategory = input(true);
  readonly showDate = input(false);
  /** The label of the disabled field. */
  readonly unavailable = input.required<string>();
  readonly appliedChange = output<CeilingFilterState>();
  readonly cleared = output<void>();
  readonly closed = output<void>();

  readonly t = prt;
  readonly read = inputValue;
  readonly dash = noValue();
  readonly grades = GRADE_FILTER_OPTIONS;
  readonly gradeLabel = gradeFilterLabel;
  readonly draft = signal<CeilingFilterState>({ grade: GRADE_ALL, inForceOn: '' });
  readonly dateError = signal(false);

  ngOnInit(): void {
    this.draft.set(this.applied());
    if (this.showCategory()) this.store.loadCategories();
  }

  setCategory(id: string): void {
    this.draft.update((d) => ({ ...d, categoryId: id === '' ? undefined : id }));
  }

  setGrade(value: string): void {
    this.draft.update((d) => ({ ...d, grade: GRADE_FILTER_OPTIONS.find((g) => g === value) ?? GRADE_ALL }));
  }

  setDate(inForceOn: string): void {
    this.draft.update((d) => ({ ...d, inForceOn }));
    this.dateError.set(false);
  }

  apply(): void {
    if (this.showDate() && parseInForceDate(this.draft().inForceOn).kind === 'invalid') this.dateError.set(true);
    else this.appliedChange.emit(this.draft());
  }
}
