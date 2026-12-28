/**
 * Set / Edit Retail Price (mobile EditRetailPriceScreen): one crop, every grade at once. There is no bulk retail
 * endpoint, so the typed grades go one after another and stop at the first refusal: grades stored before it stay
 * stored and are never sent again, and the next Save sends only what is left. The change reason is on the mobile
 * form but has no API field, so it is not sent (mobile stub).
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { produceErrorText } from '../produce/produce.logic';
import { inputValue } from '../produce/produce.resource';
import { gradeLabel, noValue } from './pricing-ceiling.logic';
import { PricingCropPickerComponent } from './pricing-crop-picker.component';
import { nextDayIso, retailFormRows, type CropOption, type GradeMoney, type GradeText } from './pricing-forms.logic';
import { bodyFingerprint } from './pricing-idempotency.logic';
import { formatPrice, toFairPriceRow, toPricingMoney, toRetailPriceRow, todayInIndia } from './pricing-mappers.logic';
import { PricingGateComponent, PricingHeaderComponent } from './pricing-parts.component';
import { KeyedWrite, PagedList } from './pricing.resource';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import { SELLABLE_PRICING_GRADES, type FairPriceDto, type PricingGrade, type RetailPriceDto, type SellablePricingGrade } from './pricing.types';

@Component({
  selector: 'tohfa-pr-edit-retail',
  standalone: true,
  imports: [PricingHeaderComponent, PricingGateComponent, PricingCropPickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="locked() ? t('pricingOverview.edit.title') : t('pricingOverview.edit.createTitle')"></tohfa-pr-header>

    @if (!locked()) {
      <p class="label">{{ t('pricingOverview.edit.selectCrop') }}</p>
      <button type="button" class="btn pr-picker pr-block" [disabled]="saving()" data-testid="pricing.retail.cropPicker" (click)="picking.set(true)">
        <span>{{ cropName() ?? t('pricingOverview.edit.selectCropPlaceholder') }}</span>
        <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
      </button>
    }
    @if (noCeilings()) {
      <p class="ck-note ck-note-error" role="alert">{{ t('pricingOverview.edit.noCeilingWarning') }}</p>
    }

    <section class="card">
      <h2 class="name">{{ t('pricingOverview.edit.section') }}</h2>
      <div class="kv">
        <span class="kv-label">{{ t('pricingOverview.edit.productCrop') }}</span>
        <span class="kv-value">{{ cropName() ?? t('pricingOverview.edit.selectCropPlaceholder') }}</span>
      </div>
      <div class="kv">
        <span class="kv-label">{{ t('pricingOverview.edit.category') }}</span>
        <span class="kv-value">{{ categoryName() }}</span>
      </div>
      <div class="kv pr-block">
        <span class="kv-label">{{ t('pricingOverview.edit.pricingUnit') }}</span>
        <span class="kv-value">{{ t('pricing.web.unit') }}</span>
      </div>

      @if (cropId() !== '' && !ready()) {
        <tohfa-pr-gate [ready]="false" [error]="fair.error() ?? retail.error()" (retry)="loadPrices(cropId())"></tohfa-pr-gate>
      }
      @if (cropId() !== '' && ready()) {
        <p class="label">{{ t('pricingOverview.edit.newPriceLabel') }}</p>
        <p class="hint">{{ t('pricingUpdate.fair.gradesHint') }}</p>
        <div class="pr-table-wrap pr-block">
          <table class="pr-table">
            <thead>
              <tr>
                <th scope="col">{{ t('pricingUpdate.fair.gradeLabel') }}</th>
                <th scope="col">{{ t('pricingUpdate.retail.colCurrent') }}</th>
                <th scope="col">{{ t('pricingUpdate.retail.colCeiling') }}</th>
                <th scope="col">{{ t('pricingUpdate.fair.colNew') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.grade) {
                <tr>
                  <th scope="row">{{ gradeLabel(row.grade) }}</th>
                  <td class="num">
                    {{ price(row.current?.retailPrice) }}
                    @if (row.current && !saved()[row.grade]) {
                      <p class="pr-line">{{ t('pricingUpdate.retail.rowSince', { date: row.current.effectiveFrom }) }}</p>
                    }
                  </td>
                  <td class="num">{{ price(row.ceiling) }}</td>
                  <td>
                    <input
                      class="input pr-price-input"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      [disabled]="saving()"
                      [placeholder]="t('pricingUpdate.bulk.pricePlaceholder')"
                      [attr.aria-label]="t('pricing.web.fieldLabel', { grade: gradeLabel(row.grade), column: t('pricingUpdate.fair.colNew') })"
                      [attr.data-testid]="'pricing.retail.price.' + row.grade"
                      [value]="prices()[row.grade] ?? ''"
                      (input)="type(row.grade, read($event))"
                    />
                    @if (row.error; as key) {
                      <p class="pr-line err" role="alert">{{ t(key) }}</p>
                    } @else if (failure()?.grade === row.grade) {
                      <p class="pr-line err" role="alert">{{ failure()?.text }}</p>
                    } @else if (failure() && row.body) {
                      <p class="pr-line">{{ t('pricingUpdate.retail.rowNotSent') }}</p>
                    }
                    @if (saved()[row.grade]; as money) {
                      <p class="pr-line ok">{{ t('pricingUpdate.fair.savedPrice', { price: price(money) }) }}</p>
                    } @else if (row.typed && row.startsTomorrow) {
                      <p class="pr-line">{{ t('pricingUpdate.retail.rowStartsTomorrow', { date: tomorrow }) }}</p>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      <label class="field">
        <span class="label">{{ t('pricingOverview.edit.effectiveFrom') }}</span>
        <input class="input" type="text" readonly [value]="today" />
      </label>
      <label class="field">
        <span class="label">{{ t('pricingOverview.edit.reasonLabel') }}</span>
        <textarea class="input" rows="3" [placeholder]="t('pricingOverview.edit.reasonPlaceholder')" [value]="reason()" (input)="reason.set(read($event))"></textarea>
      </label>

      <p class="ck-note" [class.ck-note-error]="anyAbove()" role="status">{{ callout() }}</p>
      @if (savedCount() > 0) {
        <p class="ck-note ck-note-success" role="status">{{ t('pricingUpdate.fair.retailSavedCount', { count: savedCount() }) }}</p>
        @if (failure()) {
          <p class="ck-note ck-note-error" role="alert">{{ t('pricingUpdate.retail.partialSaved') }}</p>
        }
      }

      <div class="btn-row">
        @if (finished()) {
          <button type="button" class="btn" (click)="nav.back()">{{ t('pricingUpdate.bulk.done') }}</button>
          <button type="button" class="btn btn-primary" (click)="another()">{{ t('pricingUpdate.fair.setAnotherCrop') }}</button>
        } @else {
          <button type="button" class="btn" [disabled]="saving()" (click)="nav.back()">{{ t('pricingOverview.edit.cancel') }}</button>
          <button type="button" class="btn btn-primary" [disabled]="saveDisabled()" data-testid="pricing.retail.save" (click)="save()">{{ saving() ? t('pricingOverview.edit.saving') : t('pricingUpdate.retail.saveAll') }}</button>
        }
      </div>
    </section>

    @if (picking()) {
      <tohfa-pr-crop-picker [title]="t('pricingOverview.edit.selectCrop')" [selectedId]="cropId()" (picked)="choose($event)" (closed)="picking.set(false)"></tohfa-pr-crop-picker>
    }
  `,
})
export class PricingEditRetailComponent {
  private readonly api = inject(PricingService);
  private readonly store = inject(PricingStore);
  readonly nav = inject(PricingNav);

  readonly today = todayInIndia();
  readonly tomorrow = nextDayIso(this.today);

  readonly cropId = signal(this.nav.target().cropId ?? '');
  /** Opened on a known crop: it is shown, not picked, until "Set another crop". */
  readonly locked = signal(this.cropId() !== '');
  readonly picking = signal(false);
  readonly prices = signal<GradeText>({});
  readonly reason = signal('');

  readonly saving = signal(false);
  readonly saved = signal<GradeMoney>({});
  readonly finished = signal(false);
  private readonly sending = signal<PricingGrade | null>(null);
  private readonly write = new KeyedWrite();

  readonly fair = new PagedList<FairPriceDto>(true);
  readonly retail = new PagedList<RetailPriceDto>(true);
  private readonly fairRows = computed(() => this.fair.items().map((dto) => toFairPriceRow(dto, this.today)));
  private readonly retailRows = computed(() => this.retail.items().map(toRetailPriceRow));
  /** Both lists in full: the ceiling is the check, and the current price carries the markup, GST flag and start day. */
  readonly ready = computed(() => this.fair.complete() && this.retail.complete());

  private readonly option = computed(() => this.store.cropOptions().find((c) => c.cropId === this.cropId()) ?? null);
  readonly cropName = computed(() =>
    this.cropId() === '' ? null : (this.option()?.cropName ?? this.retailRows()[0]?.cropName ?? this.fairRows()[0]?.cropName ?? noValue()),
  );
  readonly categoryName = computed(
    () => this.retailRows()[0]?.category?.name ?? this.fairRows()[0]?.category?.name ?? this.option()?.categoryName ?? noValue(),
  );

  readonly rows = computed(() =>
    retailFormRows({
      cropId: this.cropId(),
      grades: this.option()?.supportedGrades ?? SELLABLE_PRICING_GRADES,
      prices: this.prices(),
      today: this.today,
      ceilingOf: (g) =>
        this.fairRows().find((r) => r.grade === g)?.ceilingPrice ?? this.retailRows().find((r) => r.grade === g)?.ceilingPrice ?? null,
      currentOf: (g) => this.retailRows().find((r) => r.grade === g) ?? null,
    }),
  );
  readonly noCeilings = computed(() => this.cropId() !== '' && this.ready() && this.rows().every((r) => r.ceiling === null));
  readonly anyAbove = computed(() => this.rows().some((r) => r.aboveCeiling));
  readonly callout = computed(() => {
    if (!this.rows().some((r) => r.typed)) return prt('pricingOverview.edit.calloutEmpty');
    return prt(this.anyAbove() ? 'pricingOverview.edit.calloutAbove' : 'pricingOverview.edit.calloutWithin');
  });
  readonly savedCount = computed(() => Object.keys(this.saved()).length);
  readonly failure = computed(() => {
    const grade = this.sending();
    const error = this.write.error();
    return grade === null || error === null ? null : { grade, text: produceErrorText(error) };
  });
  readonly saveDisabled = computed(
    () =>
      this.saving() ||
      this.cropId() === '' ||
      !this.ready() ||
      this.rows().some((r) => r.error !== null) ||
      this.rows().every((r) => r.body === null),
  );

  readonly t = prt;
  readonly read = inputValue;
  readonly gradeLabel = gradeLabel;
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

  loadPrices(cropId: string): void {
    this.fair.load((cursor) => this.api.fairPrices({ cropId, cursor }));
    this.retail.load((cursor) => this.api.retailPrices({ cropId, cursor }));
  }

  /** A changed price is a new request (and a new key), so the old refusal of that grade no longer applies. */
  type(grade: SellablePricingGrade, text: string): void {
    this.prices.update((p) => ({ ...p, [grade]: text }));
    if (this.failure()?.grade === grade) this.write.finish();
    this.finished.set(false);
  }

  choose(crop: CropOption): void {
    if (crop.cropId !== this.cropId()) this.reset();
    this.cropId.set(crop.cropId);
    this.picking.set(false);
  }

  another(): void {
    this.reset();
    this.cropId.set('');
    this.locked.set(false);
    this.reason.set('');
    this.picking.set(true);
  }

  async save(): Promise<void> {
    if (this.saveDisabled()) return;
    const queue = this.rows().flatMap((r) => (r.body === null ? [] : [r.body]));
    this.saving.set(true);
    this.finished.set(false);
    let stored = true;
    for (const body of queue) {
      this.sending.set(body.grade);
      const answer = await this.write.run(bodyFingerprint(body), (key) => this.api.saveRetailPrice(body, key));
      stored = answer.ok;
      // The refused grade keeps its key, so an unchanged retry replays it.
      if (!answer.ok) break;
      this.write.finish();
      const money = toPricingMoney(body.price);
      if (money !== null) this.saved.update((s) => ({ ...s, [body.grade]: money }));
      this.prices.update((p) => ({ ...p, [body.grade]: '' }));
    }
    if (stored) this.sending.set(null);
    this.saving.set(false);
    this.finished.set(stored);
  }

  private reset(): void {
    this.prices.set({});
    this.saved.set({});
    this.sending.set(null);
    this.finished.set(false);
    this.write.finish();
  }
}
