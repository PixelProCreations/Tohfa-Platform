/**
 * Set Fair Price Ceilings (mobile UpdateFairPriceScreen): one crop, every grade at once. The ceilings go as one
 * all-or-nothing batch (BR-281), then each grade's retail price on its own. A refused retail price leaves the stored
 * ceilings in place and stays on its row for a retry with the same Idempotency-Key.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { produceErrorText } from '../produce/produce.logic';
import { inputValue } from '../produce/produce.resource';
import { frequencyLabel, gradeLabel, noValue } from './pricing-ceiling.logic';
import { PricingCropPickerComponent } from './pricing-crop-picker.component';
import {
  ceilingBatch,
  ceilingFormRows,
  effectiveDateError,
  isSellableGrade,
  NOTE_MAX_LENGTH,
  rowErrorsFromBulkFailure,
  type CropOption,
  type GradeMoney,
  type GradeText,
  type RowNote,
} from './pricing-forms.logic';
import { bodyFingerprint } from './pricing-idempotency.logic';
import { formatPrice, toFairPriceRow, toPricingMoney, toRetailPriceRow, todayInIndia } from './pricing-mappers.logic';
import { PricingHeaderComponent } from './pricing-parts.component';
import { KeyedWrite, PagedList } from './pricing.resource';
import { PERM } from './pricing-views.logic';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import {
  FAIR_PRICE_FREQUENCIES,
  SELLABLE_PRICING_GRADES,
  type BulkFairPriceResult,
  type CreateRetailPriceBody,
  type FairPriceDto,
  type FairPriceFrequency,
  type PricingGrade,
  type RetailPriceDto,
  type SellablePricingGrade,
} from './pricing.types';

@Component({
  selector: 'tohfa-pr-set-ceiling',
  standalone: true,
  imports: [PricingHeaderComponent, PricingCropPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingUpdate.fair.headerTitle')"></tohfa-pr-header>

    <button type="button" class="btn pr-picker pr-block" [disabled]="saving()" data-testid="pricing.fair.cropPicker" (click)="picking.set(true)">
      <span>
        <strong>{{ cropName() ?? t('pricingUpdate.fair.selectCrop') }}</strong>
        @if (option()?.categoryName; as category) {
          <span class="caption"> · {{ category }}</span>
        }
      </span>
      <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
    </button>

    <section class="card">
      @if (rows().length > 0) {
        <p class="label">{{ t('pricingUpdate.fair.amountLabel') }} <span class="required">{{ t('pricing.web.required') }}</span></p>
        <p class="hint">{{ t('pricingUpdate.fair.gradesHint') }}</p>
        <div class="pr-table-wrap pr-block">
          <table class="pr-table">
            <thead>
              <tr>
                <th scope="col">{{ t('pricingUpdate.fair.gradeLabel') }}</th>
                <th scope="col">{{ t('pricingUpdate.bulk.colCurrent') }}</th>
                <th scope="col">{{ t('pricingUpdate.fair.colNew') }}</th>
                @if (canSetRetail) {
                  <th scope="col">{{ t('pricingUpdate.fair.colRetail') }} <span class="required">{{ t('pricing.web.required') }}</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.grade) {
                <tr>
                  <th scope="row">{{ gradeLabel(row.grade) }}</th>
                  <td class="num">{{ price(currentCeilings().get(row.grade)) }}</td>
                  <td>
                    <input
                      class="input pr-price-input"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      [disabled]="saving()"
                      [placeholder]="t('pricingUpdate.bulk.pricePlaceholder')"
                      [attr.aria-label]="t('pricing.web.fieldLabel', { grade: gradeLabel(row.grade), column: t('pricingUpdate.fair.colNew') })"
                      [attr.data-testid]="'pricing.fair.ceiling.' + row.grade"
                      [value]="ceilings()[row.grade] ?? ''"
                      (input)="typeCeiling(row.grade, read($event))"
                    />
                    @if (row.priceInvalid) {
                      <p class="pr-line err" role="alert">{{ t('pricingUpdate.fair.rowPriceInvalid') }}</p>
                    } @else {
                      @if (rowErrors()[row.grade]; as refusal) {
                        <p class="pr-line err" role="alert">{{ t(refusal.key, refusal.params) }}</p>
                      }
                    }
                    @if (saved()[row.grade]; as money) {
                      <p class="pr-line ok">{{ t('pricingUpdate.fair.savedPrice', { price: price(money) }) }}</p>
                    }
                  </td>
                  @if (canSetRetail) {
                    <td>
                      <input
                        class="input pr-price-input"
                        type="text"
                        inputmode="decimal"
                        autocomplete="off"
                        [disabled]="saving()"
                        [placeholder]="t('pricingUpdate.bulk.pricePlaceholder')"
                        [attr.aria-label]="t('pricing.web.fieldLabel', { grade: gradeLabel(row.grade), column: t('pricingUpdate.fair.colRetail') })"
                        [attr.data-testid]="'pricing.fair.retail.' + row.grade"
                        [value]="retails()[row.grade] ?? ''"
                        (input)="typeRetail(row.grade, read($event))"
                      />
                      @if (row.retailError; as key) {
                        <p class="pr-line err" role="alert">{{ t(key) }}</p>
                      } @else if (retailFailure()?.grade === row.grade) {
                        <p class="pr-line err" role="alert">{{ retailFailure()?.text }}</p>
                      }
                      @if (currentRetail().get(row.grade); as money) {
                        <p class="pr-line">{{ t('pricingUpdate.fair.retailCurrent', { price: price(money) }) }}</p>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <div class="pc-form-grid">
        <div class="field">
          <span class="label">{{ t('pricingUpdate.fair.frequencyLabel') }} <span class="required">{{ t('pricing.web.required') }}</span></span>
          <div class="chips" role="radiogroup" [attr.aria-label]="t('pricingUpdate.fair.frequencyLabel')">
            @for (f of frequencies; track f) {
              <button type="button" class="chip" role="radio" [class.selected]="frequency() === f" [attr.aria-checked]="frequency() === f" [disabled]="saving()" (click)="picked.set(f)">{{ frequencyLabel(f) }}</button>
            }
          </div>
        </div>
        <label class="field">
          <span class="label">{{ t('pricingUpdate.fair.effectiveFromLabel') }}</span>
          <input class="input" type="date" [min]="today" [disabled]="saving()" [value]="effectiveFrom()" data-testid="pricing.fair.date" (input)="setDate(read($event))" />
          @if (dateInvalid()) {
            <span class="error-text" role="alert">{{ t('pricing.web.dateInvalid') }}</span>
          }
        </label>
        <label class="field pc-span">
          <span class="label">{{ t('pricingUpdate.fair.reasonLabel') }}</span>
          <textarea class="input" rows="4" [attr.maxlength]="noteMax" [disabled]="saving()" [placeholder]="t('pricingUpdate.fair.reasonPlaceholder')" [value]="note()" (input)="note.set(read($event))"></textarea>
          <span class="pr-count">{{ t('pricing.web.counter', { count: note().length, max: noteMax }) }}</span>
        </label>
      </div>

      <p class="caption">{{ t('pricingUpdate.fair.effectiveNote', { date: effectiveFrom() }) }}</p>
      @if (cropId() === '') {
        <p class="caption">{{ t('pricingUpdate.fair.noSelection') }}</p>
      }
      @if (formError(); as message) {
        <p class="ck-note ck-note-error" role="alert">{{ message }}</p>
      }
      @if (result(); as r) {
        <p class="ck-note ck-note-success" role="status">{{ r.applied === 1 ? t('pricingUpdate.fair.saved') : t('pricingUpdate.bulk.applied', { count: r.applied }) }}</p>
      }
      @if (retailSaved() > 0) {
        <p class="ck-note ck-note-success" role="status">{{ t('pricingUpdate.fair.retailSavedCount', { count: retailSaved() }) }}</p>
      }
      <!-- BR-09: retail prices the new ceilings left above them, as the server reported. -->
      @if (result()?.affectedRetailPrices; as affected) {
        @if (affected.length > 0) {
          <div class="ck-note ck-note-error">
            <div>
              <strong>{{ t('pricingUpdate.bulk.affectedRetailHeading', { count: affected.length }) }}</strong>
              @for (rp of affected; track rp.id) {
                <p class="pr-line">{{ t('pricingUpdate.bulk.affectedRetailItem', { crop: rp.cropName ?? cropName() ?? dash, grade: gradeLabel(rp.grade), price: rp.price }) }}</p>
              }
            </div>
          </div>
        }
      }

      <div class="btn-row">
        @if (finished()) {
          <button type="button" class="btn" data-testid="pricing.fair.done" (click)="nav.go({ view: 'fair-prices' })">{{ t('pricingUpdate.bulk.done') }}</button>
          <button type="button" class="btn btn-primary" (click)="another()">{{ t('pricingUpdate.fair.setAnotherCrop') }}</button>
        } @else {
          <button type="button" class="btn" [disabled]="saving()" (click)="nav.back()">{{ t('pricingUpdate.fair.cancel') }}</button>
          <button type="button" class="btn btn-primary" [disabled]="saveDisabled()" data-testid="pricing.fair.save" (click)="save()">{{ saving() ? t('pricingUpdate.fair.saving') : t('pricingUpdate.fair.saveAll') }}</button>
        }
      </div>
    </section>

    @if (picking()) {
      <tohfa-pr-crop-picker [title]="t('pricingUpdate.fair.selectCrop')" [selectedId]="cropId()" (picked)="choose($event)" (closed)="picking.set(false)"></tohfa-pr-crop-picker>
    }
  `,
})
export class PricingSetCeilingComponent {
  private readonly api = inject(PricingService);
  private readonly store = inject(PricingStore);
  readonly nav = inject(PricingNav);

  readonly canSetRetail = this.store.can(PERM.retailSet);
  readonly today = todayInIndia();

  readonly cropId = signal(this.nav.target().cropId ?? '');
  readonly picking = signal(false);
  readonly ceilings = signal<GradeText>({});
  readonly retails = signal<GradeText>({});
  /** The frequency picked here; until then the crop's stored one, else weekly. */
  readonly picked = signal<FairPriceFrequency | null>(null);
  readonly effectiveFrom = signal(this.today);
  readonly note = signal('');

  readonly saving = signal(false);
  readonly saved = signal<GradeMoney>({});
  readonly result = signal<BulkFairPriceResult | null>(null);
  readonly retailSaved = signal(0);
  readonly rowErrors = signal<Partial<Record<SellablePricingGrade, RowNote>>>({});
  readonly finished = signal(false);
  private readonly retailGrade = signal<PricingGrade | null>(null);

  private readonly ceilingWrite = new KeyedWrite();
  private readonly retailWrite = new KeyedWrite();
  private readonly fair = new PagedList<FairPriceDto>(true);
  private readonly retail = new PagedList<RetailPriceDto>(true);

  readonly option = computed(() => this.store.cropOptions().find((c) => c.cropId === this.cropId()) ?? null);
  private readonly fairRows = computed(() => this.fair.items().map((dto) => toFairPriceRow(dto, this.today)));
  readonly cropName = computed(() => (this.cropId() === '' ? null : (this.option()?.cropName ?? this.fairRows()[0]?.cropName ?? noValue())));
  readonly currentCeilings = computed(() => new Map(this.fairRows().map((r) => [r.grade, r.ceilingPrice])));
  readonly currentRetail = computed(() => new Map(this.retail.items().map(toRetailPriceRow).map((r) => [r.grade, r.retailPrice])));
  readonly frequency = computed<FairPriceFrequency>(() => this.picked() ?? this.fairRows().find((r) => r.frequency !== null)?.frequency ?? 'WEEKLY');

  readonly rows = computed(() =>
    ceilingFormRows({
      cropId: this.cropId(),
      grades: this.cropId() === '' ? [] : (this.option()?.supportedGrades ?? SELLABLE_PRICING_GRADES),
      ceilings: this.ceilings(),
      retails: this.retails(),
      saved: this.saved(),
      canSetRetail: this.canSetRetail,
      effectiveFrom: this.effectiveFrom(),
      frequency: this.frequency(),
    }),
  );
  private readonly batch = computed(() => ceilingBatch(this.rows(), this.note()));
  readonly dateInvalid = computed(() => effectiveDateError(this.effectiveFrom(), this.today));
  /** The stored frequency is only known once the crop's ceilings are in; saving before that could reset it. */
  readonly saveDisabled = computed(
    () =>
      this.saving() ||
      this.dateInvalid() ||
      (!this.fair.complete() && this.fair.error() === null) ||
      this.rows().some((r) => r.priceInvalid || r.retailError !== null) ||
      (this.batch().payload === null && this.batch().retail.length === 0),
  );
  readonly retailFailure = computed(() => {
    const grade = this.retailGrade();
    const error = this.retailWrite.error();
    return grade === null || error === null ? null : { grade, text: produceErrorText(error) };
  });
  readonly formError = computed(() => {
    const error = this.ceilingWrite.error();
    return error === null || Object.keys(this.rowErrors()).length > 0 ? null : produceErrorText(error);
  });

  readonly t = prt;
  readonly read = inputValue;
  readonly dash = noValue();
  readonly gradeLabel = gradeLabel;
  readonly frequencyLabel = frequencyLabel;
  readonly frequencies = FAIR_PRICE_FREQUENCIES;
  readonly noteMax = NOTE_MAX_LENGTH;
  readonly price = (money: Parameters<typeof formatPrice>[0] | undefined): string => formatPrice(money ?? null) ?? noValue();

  constructor() {
    this.store.loadCategories();
    this.store.loadCrops();
    effect(
      () => {
        const cropId = this.cropId();
        untracked(() => {
          if (cropId !== '') this.loadPrices(cropId);
        });
      },
      { allowSignalWrites: true },
    );
  }

  typeCeiling(grade: SellablePricingGrade, text: string): void {
    this.ceilings.update((c) => ({ ...c, [grade]: text }));
    this.rowErrors.update(({ [grade]: _dropped, ...rest }) => rest);
    this.finished.set(false);
  }

  typeRetail(grade: SellablePricingGrade, text: string): void {
    this.retails.update((r) => ({ ...r, [grade]: text }));
    this.finished.set(false);
  }

  /** The refusals shown were for the previous date. */
  setDate(date: string): void {
    this.effectiveFrom.set(date);
    this.rowErrors.set({});
  }

  choose(crop: CropOption): void {
    if (crop.cropId !== this.cropId()) this.reset();
    this.cropId.set(crop.cropId);
    this.picking.set(false);
  }

  another(): void {
    this.reset();
    this.cropId.set('');
    this.note.set('');
    this.picking.set(true);
  }

  async save(): Promise<void> {
    if (this.saveDisabled()) return;
    const { payload, retail } = this.batch();
    this.saving.set(true);
    this.finished.set(false);
    this.rowErrors.set({});
    this.result.set(null);
    this.retailSaved.set(0);
    const stored = (payload === null || (await this.saveCeilings(payload))) && (await this.saveRetail(retail));
    this.saving.set(false);
    this.finished.set(stored);
    this.loadPrices(this.cropId());
  }

  /** All or nothing: on a refusal no grade was stored, every typed price stays and the refused rows are marked. */
  private async saveCeilings(payload: NonNullable<ReturnType<typeof ceilingBatch>['payload']>): Promise<boolean> {
    const answer = await this.ceilingWrite.run(bodyFingerprint(payload), (key) => this.api.saveCeilings(payload, key));
    if (!answer.ok) {
      this.rowErrors.set(rowErrorsFromBulkFailure(answer.error, payload.items));
      return false;
    }
    this.ceilingWrite.finish();
    this.result.set(answer.value);
    const saved: GradeMoney = {};
    for (const row of answer.value.items) {
      const money = toPricingMoney(row.ceilingPrice);
      if (row.cropId === this.cropId() && isSellableGrade(row.grade) && money !== null) saved[row.grade] = money;
    }
    this.saved.update((s) => ({ ...s, ...saved }));
    this.ceilings.set({});
    return true;
  }

  /** One grade after another; the first refusal stops the rest, which stay typed for the next Save. */
  private async saveRetail(queue: readonly CreateRetailPriceBody[]): Promise<boolean> {
    for (const body of queue) {
      this.retailGrade.set(body.grade);
      const answer = await this.retailWrite.run(bodyFingerprint(body), (key) => this.api.saveRetailPrice(body, key));
      if (!answer.ok) return false;
      this.retailWrite.finish();
      this.retails.update((r) => ({ ...r, [body.grade]: '' }));
      this.retailSaved.update((n) => n + 1);
    }
    this.retailGrade.set(null);
    return true;
  }

  private loadPrices(cropId: string): void {
    this.fair.load((cursor) => this.api.fairPrices({ cropId, cursor }));
    if (this.canSetRetail && this.store.can(PERM.retailView)) this.retail.load((cursor) => this.api.retailPrices({ cropId, cursor }));
  }

  private reset(): void {
    this.ceilings.set({});
    this.retails.set({});
    this.saved.set({});
    this.result.set(null);
    this.retailSaved.set(0);
    this.rowErrors.set({});
    this.finished.set(false);
    this.picked.set(null);
    this.retailGrade.set(null);
    this.ceilingWrite.finish();
    this.retailWrite.finish();
  }
}
