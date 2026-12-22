/**
 * Add Warehouse → step 3, Storage (design 4.png).
 *
 * The four stat tiles follow BR-66's derivation for a warehouse that does not exist yet: it holds
 * no ACTIVE batches, so used is 0 and available is the whole capacity. Capacity uses the
 * `capacityKg` format of setWarehouseCapacity (≤ 9 integer digits, 3 decimals).
 *
 * The design labels the temperature-controlled and humidity-monitored capacity inputs "Total Storage
 * Capacity", like the main field. That visible text is kept to match the design; a visually hidden
 * suffix names the area for screen readers, and each is validated not to exceed the total.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatKg } from '../inventory/inventory-dashboard.logic';
import { WAREHOUSE_FORM_STYLES } from './warehouse-add.styles';
import { WAREHOUSE_ADD_STRINGS as S } from './warehouse-add.strings';
import { CAPACITY_UNITS, LIMITS, STORAGE_TYPES, storageStats, type StorageDraft } from './warehouse-draft';
import { WarehouseDraftService } from './warehouse-draft.service';

const PERCENT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

@Component({
  selector: 'tohfa-warehouse-step-storage',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_FORM_STYLES,
    `
      .wrap {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      @media (max-width: 1100px) {
        .stats {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .stat {
        display: flex;
        gap: var(--space-12);
        align-items: flex-start;
      }
      .stat.tinted {
        border-color: var(--ok-bd);
        background: var(--ok-bg);
      }
      .stat.tinted-info {
        border-color: var(--info-bd, var(--tohfa-border));
        background: var(--info-bg);
      }
      .stat-body {
        flex: 1;
        min-width: 0;
      }
      .stat-label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .stat-value {
        display: block;
        margin: var(--space-4) 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .stat-value.used {
        color: var(--ok);
      }
      .stat-value.available {
        color: var(--info);
      }
      .chip-total {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .chip-used {
        background: var(--tohfa-surface);
        color: var(--ok);
      }
      .chip-available {
        background: var(--tohfa-surface);
        color: var(--info);
      }
      .chip-locations {
        background: var(--purple-bg);
        color: var(--purple);
      }
      .bar {
        height: var(--space-6);
        border-radius: var(--r-pill);
        background: var(--tohfa-surface);
        overflow: hidden;
      }
      .bar span {
        display: block;
        height: 100%;
        background: var(--ok);
      }
      .bar.available span {
        background: var(--info);
      }
      .stat-hint {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
    `,
  ],
  template: `
    <div class="wrap">
      <ul class="stats" [attr.aria-label]="S.STATS_LABEL">
        <li class="tohfa-card stat">
          <span class="tohfa-kpi-chip chip-total" aria-hidden="true"><span class="material-symbols-outlined icon">deployed_code</span></span>
          <span class="stat-body">
            <span class="stat-label">{{ S.STAT_TOTAL }}</span>
            <span class="stat-value">{{ S.kgUpper(kg(stats().totalGrams)) }}</span>
          </span>
        </li>
        <li class="tohfa-card stat tinted">
          <span class="tohfa-kpi-chip chip-used" aria-hidden="true"><span class="material-symbols-outlined icon">stacks</span></span>
          <span class="stat-body">
            <span class="stat-label">{{ S.STAT_USED }}</span>
            <span class="stat-value used">{{ S.kgUpper(kg(stats().usedGrams)) }}</span>
            <span class="bar" aria-hidden="true"><span [style.width.%]="usedPct()"></span></span>
            <span class="stat-hint">{{ S.percent(pct(usedPct())) }}</span>
          </span>
        </li>
        <li class="tohfa-card stat tinted-info">
          <span class="tohfa-kpi-chip chip-available" aria-hidden="true"><span class="material-symbols-outlined icon">package_2</span></span>
          <span class="stat-body">
            <span class="stat-label">{{ S.STAT_AVAILABLE }}</span>
            <span class="stat-value available">{{ S.kgUpper(kg(stats().availableGrams)) }}</span>
            <span class="bar available" aria-hidden="true"><span [style.width.%]="availablePct()"></span></span>
            <span class="stat-hint">{{ S.percent(pct(availablePct())) }}</span>
          </span>
        </li>
        <li class="tohfa-card stat">
          <span class="tohfa-kpi-chip chip-locations" aria-hidden="true"><span class="material-symbols-outlined icon">shelves</span></span>
          <span class="stat-body">
            <span class="stat-label">{{ S.STAT_LOCATIONS }}</span>
            <span class="stat-value">{{ stats().locations }}</span>
            <span class="stat-hint">{{ S.STAT_LOCATIONS_HINT }}</span>
          </span>
        </li>
      </ul>

      <div class="cols">
        <div class="col">
          <section class="ecard" aria-labelledby="wh-storage-title">
            <div class="ecard-head">
              <h2 class="ecard-title" id="wh-storage-title">
                <span class="material-symbols-outlined icon" aria-hidden="true">settings</span>{{ S.STORAGE_CONFIG }}
              </h2>
            </div>
            <div class="ecard-body">
              <div class="grid">
                <div class="field">
                  <label class="tohfa-label tohfa-label-required" for="wh-storage-type">{{ S.STORAGE_TYPE }}</label>
                  <select id="wh-storage-type" name="storageType" class="tohfa-input" [class.invalid]="e()['storageType']"
                    [attr.aria-invalid]="!!e()['storageType']" [(ngModel)]="s.storageType" (ngModelChange)="svc.touch()">
                    <option value="" disabled>{{ S.STORAGE_TYPE_PLACEHOLDER }}</option>
                    <option *ngFor="let t of storageTypes" [value]="t">{{ S.STORAGE_TYPES[t] }}</option>
                  </select>
                  <p class="field-error" *ngIf="e()['storageType'] as k">{{ S.ERRORS[k] }}</p>
                </div>
                <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'capacity', unitKey: 'capacityUnit', id: 'wh-capacity', label: S.CAPACITY, srSuffix: null, placeholder: S.CAPACITY_PLACEHOLDER, full: false }"></ng-container>
                <div class="field full">
                  <label class="tohfa-label" for="wh-locations">{{ S.LOCATIONS }}</label>
                  <input id="wh-locations" name="locationCount" class="tohfa-input" inputmode="numeric" [class.invalid]="e()['locationCount']"
                    [attr.aria-invalid]="!!e()['locationCount']" [placeholder]="S.LOCATIONS_PLACEHOLDER"
                    [(ngModel)]="s.locationCount" (ngModelChange)="svc.touch()" />
                  <p class="field-error" *ngIf="e()['locationCount'] as k">{{ S.ERRORS[k] }}</p>
                </div>
              </div>
            </div>
          </section>

          <section class="ecard" aria-labelledby="wh-temp-title">
            <div class="ecard-head">
              <h3 class="ecard-title" id="wh-temp-title">
                <span class="material-symbols-outlined icon" aria-hidden="true">ac_unit</span>{{ S.TEMPERATURE }}
              </h3>
              <button type="button" role="switch" class="switch" aria-labelledby="wh-temp-title"
                [attr.aria-checked]="s.temperatureControlled" (click)="toggle('temperatureControlled')"></button>
            </div>
            <div class="ecard-body" *ngIf="s.temperatureControlled">
              <div class="grid">
                <ng-container *ngTemplateOutlet="rangeField; context: { key: 'minTemperature', id: 'wh-min-temp', label: S.MIN_TEMP, placeholder: S.MIN_TEMP_PLACEHOLDER, unit: S.CELSIUS }"></ng-container>
                <ng-container *ngTemplateOutlet="rangeField; context: { key: 'maxTemperature', id: 'wh-max-temp', label: S.MAX_TEMP, placeholder: S.MAX_TEMP_PLACEHOLDER, unit: S.CELSIUS }"></ng-container>
                <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'temperatureCapacity', unitKey: 'temperatureUnit', id: 'wh-temp-capacity', label: S.CAPACITY, srSuffix: S.TEMP_CAPACITY_SR, placeholder: S.AREA_CAPACITY_PLACEHOLDER, full: true }"></ng-container>
              </div>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="ecard" aria-labelledby="wh-humidity-title">
            <div class="ecard-head">
              <h3 class="ecard-title" id="wh-humidity-title">
                <span class="material-symbols-outlined icon" aria-hidden="true">water_drop</span>{{ S.HUMIDITY }}
              </h3>
              <button type="button" role="switch" class="switch" aria-labelledby="wh-humidity-title"
                [attr.aria-checked]="s.humidityMonitored" (click)="toggle('humidityMonitored')"></button>
            </div>
            <div class="ecard-body" *ngIf="s.humidityMonitored">
              <div class="grid">
                <ng-container *ngTemplateOutlet="rangeField; context: { key: 'minHumidity', id: 'wh-min-humidity', label: S.MIN_HUMIDITY, placeholder: S.MIN_HUMIDITY_PLACEHOLDER, unit: S.PERCENT_SIGN }"></ng-container>
                <ng-container *ngTemplateOutlet="rangeField; context: { key: 'maxHumidity', id: 'wh-max-humidity', label: S.MAX_HUMIDITY, placeholder: S.MAX_HUMIDITY_PLACEHOLDER, unit: S.PERCENT_SIGN }"></ng-container>
                <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'humidityCapacity', unitKey: 'humidityUnit', id: 'wh-humidity-capacity', label: S.CAPACITY, srSuffix: S.HUMIDITY_CAPACITY_SR, placeholder: S.AREA_CAPACITY_PLACEHOLDER, full: true }"></ng-container>
              </div>
            </div>
          </section>

          <section class="ecard" aria-labelledby="wh-special-title">
            <div class="ecard-head">
              <h3 class="ecard-title" id="wh-special-title">
                <span class="material-symbols-outlined icon" aria-hidden="true">warning</span>{{ S.SPECIAL_HANDLING }}
              </h3>
            </div>
            <div class="ecard-body">
              <div class="field">
                <label class="visually-hidden" for="wh-special">{{ S.SPECIAL_HANDLING }}</label>
                <textarea id="wh-special" name="specialHandling" class="tohfa-input" [maxLength]="limits.notesMax"
                  [placeholder]="S.SPECIAL_HANDLING_PLACEHOLDER" aria-describedby="wh-special-count"
                  [(ngModel)]="s.specialHandling" (ngModelChange)="svc.touch()"></textarea>
                <p class="counter" id="wh-special-count">{{ S.counter(s.specialHandling.length, limits.notesMax) }}</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>

    <ng-template #capacityField let-valueKey="valueKey" let-unitKey="unitKey" let-id="id" let-label="label" let-srSuffix="srSuffix" let-placeholder="placeholder" let-full="full">
      <div class="field" [class.full]="full">
        <label class="tohfa-label tohfa-label-required" [attr.for]="id">{{ label }}<span class="visually-hidden" *ngIf="srSuffix">{{ srSuffix }}</span></label>
        <div class="group" [class.invalid]="e()[valueKey]">
          <input [id]="id" [name]="valueKey" class="tohfa-input" inputmode="decimal" [placeholder]="placeholder"
            [attr.aria-invalid]="!!e()[valueKey]" [ngModel]="text(valueKey)" (ngModelChange)="setText(valueKey, $event)" />
          <label class="visually-hidden" [attr.for]="id + '-unit'">{{ S.UNIT_LABEL }}</label>
          <select [id]="id + '-unit'" class="tohfa-input unit" [ngModel]="text(unitKey)" (ngModelChange)="setText(unitKey, $event)">
            <option *ngFor="let u of units" [value]="u">{{ S.UNITS[u] }}</option>
          </select>
        </div>
        <p class="field-error" *ngIf="errorText(valueKey) as msg">{{ msg }}</p>
      </div>
    </ng-template>

    <ng-template #rangeField let-key="key" let-id="id" let-label="label" let-placeholder="placeholder" let-unit="unit">
      <div class="field">
        <label class="tohfa-label" [attr.for]="id">{{ label }}</label>
        <div class="group" [class.invalid]="e()[key]">
          <input [id]="id" [name]="key" class="tohfa-input" inputmode="decimal" [placeholder]="placeholder"
            [attr.aria-invalid]="!!e()[key]" [ngModel]="text(key)" (ngModelChange)="setText(key, $event)" />
          <span class="affix suffix" aria-hidden="true">{{ unit }}</span>
        </div>
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseStepStorageComponent {
  readonly svc = inject(WarehouseDraftService);
  readonly S = S;
  readonly limits = LIMITS;
  readonly storageTypes = STORAGE_TYPES;
  readonly units = CAPACITY_UNITS;

  readonly e = computed(() => this.svc.errors().storage);
  readonly stats = computed(() => {
    this.svc.revision();
    return storageStats(this.s);
  });
  readonly usedPct = computed(() => this.stats().utilizationPercent ?? 0);
  readonly availablePct = computed(() => (this.stats().totalGrams > 0 ? 100 - this.usedPct() : 0));

  get s(): StorageDraft {
    return this.svc.draft.storage;
  }

  kg(grams: number): string {
    return formatKg(grams);
  }

  pct(value: number): string {
    return PERCENT.format(value);
  }

  /** Every text-like field of the storage step, read by key from the shared templates. */
  text(key: keyof StorageDraft): string {
    return String(this.s[key]);
  }

  setText(key: keyof StorageDraft, value: string): void {
    (this.s as unknown as Record<string, unknown>)[key] = value ?? '';
    this.svc.touch();
  }

  toggle(key: 'temperatureControlled' | 'humidityMonitored'): void {
    this.s[key] = !this.s[key];
    this.svc.touch();
  }

  errorText(key: keyof StorageDraft): string | null {
    const k = this.e()[key];
    return k === undefined ? null : S.ERRORS[k];
  }
}
