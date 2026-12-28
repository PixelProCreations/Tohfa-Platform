/**
 * Bulk Update Ceilings (mobile BulkPriceUpdateScreen; BR-08, BR-281): edit, review, confirm. Every price is typed in
 * its row and the server previews it; the apply is all-or-nothing.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { inputValue, Resource } from '../produce/produce.resource';
import {
  ALL_FILTER,
  bulkItems,
  bulkPayload,
  bulkPreviewRequest,
  bulkRowErrors,
  bulkRowView,
  changesPrice,
  rowKey,
  selectedRows,
  warningTotals,
  type BulkFilters,
} from './pricing-bulk.logic';
import { gradeLabel, noValue } from './pricing-ceiling.logic';
import { effectiveDateError, isSellableGrade, NOTE_MAX_LENGTH } from './pricing-forms.logic';
import { bodyFingerprint } from './pricing-idempotency.logic';
import { formatPrice, toFairPriceRow, todayInIndia } from './pricing-mappers.logic';
import { PricingCategoryChipsComponent, PricingEmptyComponent, PricingGateComponent, PricingHeaderComponent } from './pricing-parts.component';
import { KeyedWrite, PagedList } from './pricing.resource';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import {
  SELLABLE_PRICING_GRADES,
  type BulkFairPriceResult,
  type BulkPreviewResponseDto,
  type BulkPreviewRowDto,
  type FairPriceDto,
  type FairPriceFrequency,
} from './pricing.types';

const PREVIEW_DEBOUNCE_MS = 400;

type Step = 1 | 2 | 3;

const STEPS = [
  { step: 1, label: 'pricingUpdate.bulk.stepEdit' },
  { step: 2, label: 'pricingUpdate.bulk.stepReview' },
  { step: 3, label: 'pricingUpdate.bulk.stepConfirm' },
] as const;

@Component({
  selector: 'tohfa-pr-bulk',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent, PricingGateComponent, PricingCategoryChipsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingUpdate.bulk.title')" [handlesBack]="true" (back)="back()"></tohfa-pr-header>

    <ol class="pr-steps">
      @for (s of steps; track s.step) {
        <li class="pr-step" [class.done]="step() >= s.step" [class.current]="step() === s.step" [attr.aria-current]="step() === s.step ? 'step' : null">
          <span class="pr-step-number">{{ s.step }}</span>
          <span>{{ t(s.label) }}</span>
        </li>
      }
    </ol>

    @if (!dateInvalid()) {
      <tohfa-pr-gate [ready]="preview.data() !== undefined" [error]="preview.error()" (retry)="preview.reload()"></tohfa-pr-gate>
    }
    <!-- Without the stored review frequencies an apply would reset them, so their failure blocks it. -->
    @if (stored.error(); as err) {
      <tohfa-pr-gate [ready]="false" [error]="err" (retry)="stored.reload()"></tohfa-pr-gate>
    }

    @switch (step()) {
      @case (1) {
        <section class="card pr-block">
          <tohfa-pr-category-chips [categories]="store.categories()" [value]="category()" (valueChange)="setCategory($event)"></tohfa-pr-category-chips>
          <div class="pc-form-grid">
            <label class="field">
              <span class="label">{{ t('pricingUpdate.bulk.allCrops') }}</span>
              <select class="input" data-testid="pricing.bulk.crop" (change)="cropId.set(read($event))">
                <option [value]="all" [selected]="cropId() === all">{{ t('pricingUpdate.bulk.allCrops') }}</option>
                @for (c of crops(); track c.cropId) {
                  <option [value]="c.cropId" [selected]="cropId() === c.cropId">{{ c.cropName }}</option>
                }
              </select>
            </label>
            <label class="field">
              <span class="label">{{ t('pricingUpdate.bulk.allGrades') }}</span>
              <select class="input" data-testid="pricing.bulk.grade" (change)="setGrade(read($event))">
                <option [value]="all" [selected]="grade() === all">{{ t('pricingUpdate.bulk.allGrades') }}</option>
                @for (g of grades; track g) {
                  <option [value]="g" [selected]="grade() === g">{{ gradeLabel(g) }}</option>
                }
              </select>
            </label>
            <label class="field">
              <span class="label">{{ t('pricingUpdate.bulk.effectiveDateLabel') }}</span>
              <input class="input" type="date" [min]="today" [value]="effectiveFrom()" data-testid="pricing.bulk.date" (input)="effectiveFrom.set(read($event))" />
              @if (dateInvalid()) {
                <span class="error-text" role="alert">{{ t('pricing.web.dateInvalid') }}</span>
              }
            </label>
            <label class="field">
              <span class="label">{{ t('pricingUpdate.bulk.noteLabel') }}</span>
              <input class="input" type="text" [attr.maxlength]="noteMax" [placeholder]="t('pricingUpdate.bulk.notePlaceholder')" [value]="note()" (input)="note.set(read($event))" />
            </label>
          </div>
          @if (customCount() > 0) {
            <button type="button" class="btn" data-testid="pricing.bulk.reset" (click)="resetCustom()">{{ t('pricingUpdate.bulk.resetCustom', { count: customCount() }) }}</button>
          }
        </section>

        @if (preview.data() && rows().length === 0) {
          <tohfa-pr-empty [title]="t('pricingUpdate.bulk.empty')"></tohfa-pr-empty>
        }
        @if (rows().length > 0) {
          <section class="card pr-block" [attr.aria-busy]="!settled()">
            <div class="pr-table-wrap">
              <table class="pr-table">
                <thead>
                  <tr>
                    <th scope="col">
                      <label class="pr-check-label">
                        <input class="pr-check" type="checkbox" data-testid="pricing.bulk.selectAll" [checked]="allTicked()" [disabled]="ready().length === 0" (change)="toggleAll()" />
                        <span>{{ t('pricingUpdate.bulk.colCropGrade') }}</span>
                      </label>
                    </th>
                    <th scope="col">{{ t('pricingUpdate.bulk.colCurrent') }}</th>
                    <th scope="col">{{ t('pricingUpdate.bulk.colProposed') }}</th>
                    <th scope="col">{{ t('pricingUpdate.bulk.colChange') }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of rowViews(); track r.view.key) {
                    <tr [class.muted-row]="!r.view.selectable && !r.view.custom">
                      <td>
                        <label class="pr-check-label">
                          <input class="pr-check" type="checkbox" [disabled]="!r.view.selectable" [checked]="r.view.selectable && ticked()[r.view.key] === true" (change)="toggle(r.view.key)" />
                          <span>
                            <strong>{{ r.row.cropName }}</strong>
                            <span class="pr-line">{{ gradeLabel(r.row.grade) }}</span>
                          </span>
                        </label>
                      </td>
                      <td class="num">{{ price(r.row.currentCeiling) }}</td>
                      <td>
                        <input
                          class="input pr-price-input"
                          type="text"
                          inputmode="decimal"
                          autocomplete="off"
                          [class.custom]="r.view.custom"
                          [placeholder]="r.view.placeholder"
                          [attr.aria-label]="r.row.cropName + ' ' + gradeLabel(r.row.grade)"
                          [attr.data-testid]="'pricing.bulk.price.' + r.view.key"
                          [value]="r.view.input"
                          (input)="type(r.row, read($event))"
                        />
                        @if (r.view.note; as n) {
                          <p class="pr-line" [class.err]="n.error" [class.warn]="!n.error">{{ n.text }}</p>
                        }
                      </td>
                      <td>
                        @if (r.view.change.tone === 'plain') {
                          {{ r.view.change.text }}
                        } @else {
                          <span class="badge" [class.badge-err]="r.view.change.tone === 'danger'" [class.badge-muted]="r.view.change.tone === 'muted'">{{ r.view.change.text }}</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
        @if (missingCeiling()) {
          <p class="caption">{{ t('pricingUpdate.bulk.missingCeilingNote') }}</p>
        }
        @for (message of messages(); track message) {
          <p class="ck-note ck-note-error" role="alert">{{ message }}</p>
        }
        <div class="btn-row">
          <button type="button" class="btn btn-primary" [disabled]="items() === null" data-testid="pricing.bulk.toReview" (click)="step.set(2)">{{ t('pricingUpdate.bulk.continueReview') }}</button>
        </div>
      }
      @case (2) {
        <section class="card pr-block">
          <div class="pr-table-wrap">
            <table class="pr-table">
              <thead>
                <tr>
                  <th scope="col">{{ t('pricingUpdate.bulk.colCropGrade') }}</th>
                  <th scope="col">{{ t('pricingUpdate.bulk.colCurrent') }}</th>
                  <th scope="col">{{ t('pricingUpdate.bulk.colProposed') }}</th>
                  <th scope="col">{{ t('pricingUpdate.bulk.colStatus') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (row of selected(); track row.cropId + row.grade) {
                  <tr>
                    <td>
                      <strong>{{ row.cropName }}</strong>
                      <span class="pr-line">{{ gradeLabel(row.grade) }}</span>
                    </td>
                    <td class="num">{{ price(row.currentCeiling) }}</td>
                    <td class="num"><strong>{{ price(row.proposedCeiling) }}</strong></td>
                    <td>
                      <span class="badge" [class.badge-ok]="row.proposedCeiling !== null" [class.badge-err]="row.proposedCeiling === null">{{
                        t(row.proposedCeiling === null ? 'pricingUpdate.bulk.statusMissing' : 'pricingUpdate.bulk.statusReady')
                      }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
        <section class="card pr-block">
          <div class="kv">
            <h2 class="name">{{ t('pricingUpdate.bulk.reviewSummary') }}</h2>
            <span class="kv-value">{{ t('pricingUpdate.bulk.selectedCountLabel', { count: selected().length }) }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.totalRecords') }}</span>
            <span class="kv-value">{{ selected().length }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.adjustment') }}</span>
            <span class="kv-value">{{ t('pricingUpdate.bulk.adjustmentCustom') }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.effectiveFrom') }}</span>
            <span class="kv-value">{{ effectiveFrom() }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.colStatus') }}</span>
            <span class="kv-value">{{ t('pricingUpdate.bulk.warningTotals', totals()) }}</span>
          </div>
        </section>
        <div class="btn-row">
          <button type="button" class="btn" (click)="step.set(1)">{{ t('pricingUpdate.bulk.backToEdit') }}</button>
          <button type="button" class="btn btn-primary" [disabled]="items() === null" data-testid="pricing.bulk.toConfirm" (click)="step.set(3)">{{ t('pricingUpdate.bulk.continueConfirm') }}</button>
        </div>
      }
      @case (3) {
        <section class="card pr-block">
          <h2 class="name">{{ t('pricingUpdate.bulk.finalConfirmation') }}</h2>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.itemsToUpdate') }}</span>
            <span class="kv-value">{{ result()?.applied ?? selected().length }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.effectiveFrom') }}</span>
            <span class="kv-value">{{ effectiveFrom() }}</span>
          </div>
          <div class="kv">
            <span class="kv-label">{{ t('pricingUpdate.bulk.adjustment') }}</span>
            <span class="kv-value">{{ t('pricingUpdate.bulk.adjustmentCustom') }}</span>
          </div>
        </section>
        <label class="pr-check-label pr-block">
          <input class="pr-check" type="checkbox" data-testid="pricing.bulk.confirmCheck" [checked]="confirmed()" [disabled]="write.pending() || result() !== null" (change)="confirmed.set(!confirmed())" />
          <span>{{ t('pricingUpdate.bulk.confirmCheck') }}</span>
        </label>
        <p class="caption pr-block">{{ t('pricingUpdate.bulk.effectiveNote', { date: effectiveFrom() }) }}</p>
        @for (message of messages(); track message) {
          <p class="ck-note ck-note-error" role="alert">{{ message }}</p>
        }
        @if (result(); as r) {
          <p class="ck-note ck-note-success" role="status">{{ t('pricingUpdate.bulk.applied', { count: r.applied }) }}</p>
          @if (r.affectedRetailPrices; as affected) {
            @if (affected.length > 0) {
              <div class="ck-note ck-note-error">
                <div>
                  <strong>{{ t('pricingUpdate.bulk.affectedRetailHeading', { count: affected.length }) }}</strong>
                  @for (rp of affected; track rp.id) {
                    <p class="pr-line">{{ t('pricingUpdate.bulk.affectedRetailItem', { crop: rp.cropName ?? dash, grade: gradeLabel(rp.grade), price: rp.price }) }}</p>
                  }
                </div>
              </div>
            }
          }
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-testid="pricing.bulk.done" (click)="leave()">{{ t('pricingUpdate.bulk.done') }}</button>
          </div>
        } @else {
          <div class="btn-row">
            <button type="button" class="btn" [disabled]="write.pending()" (click)="step.set(2)">{{ t('pricing.web.back') }}</button>
            <button type="button" class="btn btn-primary" [disabled]="items() === null || !confirmed() || write.pending()" data-testid="pricing.bulk.apply" (click)="ask()">{{
              t(write.pending() ? 'pricingUpdate.bulk.applying' : 'pricingUpdate.bulk.apply')
            }}</button>
          </div>
        }
      }
    }
  `,
})
export class PricingBulkComponent {
  private readonly api = inject(PricingService);
  private readonly dialogs = inject(ProduceDialogs);
  private readonly nav = inject(PricingNav);
  readonly store = inject(PricingStore);

  readonly today = todayInIndia();
  readonly all = ALL_FILTER;

  readonly step = signal<Step>(1);
  /** '' is every category, as the chips have it. */
  readonly category = signal('');
  readonly cropId = signal<string>(ALL_FILTER);
  readonly grade = signal<BulkFilters['grade']>(ALL_FILTER);
  readonly effectiveFrom = signal(this.today);
  readonly note = signal('');
  readonly typed = signal<Record<string, string>>({});
  readonly ticked = signal<Record<string, boolean>>({});
  /** Rows ticked by hand; every other row's tick follows its price box. */
  private readonly handTicked = new Set<string>();
  readonly confirmed = signal(false);
  readonly errors = signal<Record<string, string>>({});
  readonly result = signal<BulkFairPriceResult | null>(null);

  readonly write = new KeyedWrite();
  readonly preview = new Resource<BulkPreviewResponseDto>();
  readonly stored = new PagedList<FairPriceDto>(true);

  readonly dateInvalid = computed(() => effectiveDateError(this.effectiveFrom(), this.today));
  readonly crops = computed(() => this.store.cropOptions().filter((c) => this.category() === '' || c.categoryId === this.category()));

  /** As text, so an edit that does not change the request does not ask again. */
  private readonly request = computed(() =>
    this.dateInvalid()
      ? ''
      : JSON.stringify(
          bulkPreviewRequest({
            categoryId: this.category() === '' ? ALL_FILTER : this.category(),
            cropId: this.cropId(),
            grade: this.grade(),
            effectiveFrom: this.effectiveFrom(),
            overrides: this.typed(),
          }),
        ),
  );
  private readonly asked = toSignal(toObservable(this.request).pipe(debounceTime(PREVIEW_DEBOUNCE_MS)), { initialValue: this.request() });
  /** The rows on screen answer the filters and prices as they are now; until then nothing may go forward. */
  readonly settled = computed(() => this.request() !== '' && this.asked() === this.request() && !this.preview.loading() && this.preview.error() === null);

  readonly rows = computed(() => this.preview.data()?.rows ?? []);
  readonly ready = computed(() => this.rows().filter((r) => r.status === 'READY'));
  readonly allTicked = computed(() => this.ready().length > 0 && this.ready().every((r) => this.ticked()[rowKey(r.cropId, r.grade)] === true));
  readonly rowViews = computed(() =>
    this.rows().map((row) => {
      const key = rowKey(row.cropId, row.grade);
      return { row, view: bulkRowView(row, this.typed()[key], this.errors()[key]) };
    }),
  );
  readonly selected = computed(() => selectedRows(this.rows(), this.ticked()));
  readonly totals = computed(() => warningTotals(this.selected()));
  private readonly frequencies = computed(() => {
    const map = new Map<string, FairPriceFrequency>();
    for (const r of this.stored.items().map((dto) => toFairPriceRow(dto, this.today))) {
      if (r.frequency !== null && isSellableGrade(r.grade)) map.set(rowKey(r.cropId, r.grade), r.frequency);
    }
    return map;
  });
  readonly items = computed(() =>
    this.settled() && this.stored.complete() ? bulkItems(this.rows(), this.ticked(), this.frequencies(), this.effectiveFrom()) : null,
  );
  readonly customCount = computed(() => Object.values(this.typed()).filter((v) => v.trim() !== '').length);
  readonly missingCeiling = computed(() => this.rows().some((r) => r.status === 'NO_BASIS' || r.currentCeiling === null));
  /** The apply's failure, and the refusals the server did not tie to a row on screen. */
  readonly messages = computed(() => {
    const error = this.write.error();
    if (error === null) return [];
    const shown = new Set(this.rows().map((r) => rowKey(r.cropId, r.grade)));
    const unplaced = Object.entries(this.errors())
      .filter(([key]) => !shown.has(key))
      .map(([, message]) => message);
    return [...new Set([produceErrorText(error), ...unplaced])];
  });

  readonly t = prt;
  readonly read = inputValue;
  readonly dash = noValue();
  readonly gradeLabel = gradeLabel;
  readonly steps = STEPS;
  readonly grades = SELLABLE_PRICING_GRADES;
  readonly noteMax = NOTE_MAX_LENGTH;
  readonly price = (money: string | null): string => formatPrice(money as Parameters<typeof formatPrice>[0]) ?? noValue();

  constructor() {
    this.store.loadCategories();
    this.store.loadCrops();
    this.stored.load((cursor) => this.api.fairPrices({ cursor }));
    effect(
      () => {
        const request = this.asked();
        // One key for every request: the table stays on screen (and keeps the focus) while it is refetched.
        untracked(() => {
          if (request !== '') this.preview.load('preview', () => this.api.previewCeilings(JSON.parse(request) as Parameters<PricingService['previewCeilings']>[0]));
        });
      },
      { allowSignalWrites: true },
    );
  }

  setCategory(id: string): void {
    this.category.set(id);
    this.cropId.set(ALL_FILTER);
  }

  setGrade(raw: string): void {
    this.grade.set(SELLABLE_PRICING_GRADES.find((g) => g === raw) ?? ALL_FILTER);
  }

  type(row: BulkPreviewRowDto, text: string): void {
    const key = rowKey(row.cropId, row.grade);
    this.typed.update((typed) => ({ ...typed, [key]: text }));
    this.errors.update(({ [key]: _dropped, ...rest }) => rest);
    if (!this.handTicked.has(key)) this.ticked.update((ticked) => ({ ...ticked, [key]: changesPrice(row, text) }));
  }

  toggle(key: string): void {
    this.handTicked.add(key);
    this.ticked.update((ticked) => ({ ...ticked, [key]: ticked[key] !== true }));
  }

  toggleAll(): void {
    this.ticked.set(this.allTicked() ? {} : Object.fromEntries(this.ready().map((r) => [rowKey(r.cropId, r.grade), true])));
  }

  /** The boxes are cleared, so the rows their price ticked are unticked too. */
  resetCustom(): void {
    this.typed.set({});
    this.ticked.update((ticked) => Object.fromEntries(Object.entries(ticked).filter(([key]) => this.handTicked.has(key))));
  }

  back(): void {
    if (this.write.pending()) return;
    if (this.result() !== null) this.leave();
    else if (this.step() === 3) this.step.set(2);
    else if (this.step() === 2) this.step.set(1);
    else this.nav.back();
  }

  leave(): void {
    this.nav.go({ view: 'fair-prices' });
  }

  ask(): void {
    const date = this.effectiveFrom();
    this.dialogs.confirm({
      title: prt('pricingUpdate.bulk.confirmDialogTitle', { count: this.selected().length, date }),
      message: prt('pricingUpdate.bulk.confirmDialogBody', { date }),
      confirmLabel: prt('pricingUpdate.bulk.confirmDialogConfirm'),
      cancelLabel: prt('pricingUpdate.bulk.confirmDialogCancel'),
      onConfirm: () => void this.apply(),
    });
  }

  private async apply(): Promise<void> {
    const items = this.items();
    if (items === null || this.write.pending()) return;
    this.errors.set({});
    const payload = bulkPayload(items, this.note());
    const answer = await this.write.run(bodyFingerprint(payload), (key) => this.api.saveCeilings(payload, key));
    if (answer.ok) {
      this.write.finish();
      this.result.set(answer.value);
      return;
    }
    const errors = bulkRowErrors(answer.error, items);
    this.errors.set(errors);
    // A refused row is shown on its own row, which only step 1 draws.
    if (this.rows().some((r) => errors[rowKey(r.cropId, r.grade)] !== undefined)) this.step.set(1);
    this.preview.reload();
  }
}
