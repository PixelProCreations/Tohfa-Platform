/**
 * Edit Warehouse → Storage tab (design 18): four capacity tiles, Storage Configuration, Humidity
 * Monitoring, Temperature Controlled Storage and Special Handling cards.
 *
 * The tiles show the loaded capacity record (BR-66 shape) and active-location count, not the draft:
 * they show what is stored, not what is typed. Everything is served by the mock
 * (warehouse-edit.mock.ts). Total Storage Capacity is editable only for a caller holding
 * `warehouse.capacity.set`. The location tile needs `inventory.batch.view`.
 *
 * SPEC GAP for reconnection: storage type, number of locations (derived from the location records),
 * temperature and humidity monitoring and special handling have no API field.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatKg, parseKgToGrams } from '../inventory/inventory-dashboard.logic';
import { WAREHOUSE_ADD_STRINGS as A } from './warehouse-add.strings';
import { CAPACITY_UNITS, LIMITS } from './warehouse-draft';
import { EDIT_STORAGE_TYPES, type EditStorageDraft } from './warehouse-edit-draft';
import { WarehouseEditStore } from './warehouse-edit.store';
import { WAREHOUSE_EDIT_STRINGS as S } from './warehouse-edit.strings';
import { WAREHOUSE_EDIT_STYLES } from './warehouse-edit.styles';

const PERCENT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });
const FULL = 100;

type ToggleKey = 'temperatureControlled' | 'humidityMonitored';

@Component({
  selector: 'tohfa-warehouse-edit-storage',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ...WAREHOUSE_EDIT_STYLES,
    `
      :host {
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
      .stat {
        display: flex;
        gap: var(--space-12);
        align-items: flex-start;
        padding: var(--space-14);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
      }
      .stat.tinted {
        border-color: var(--ok-bd);
        background: var(--ok-bg);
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
      .stat.tinted .stat-label {
        color: var(--ok);
      }
      .stat-line {
        display: flex;
        align-items: baseline;
        gap: var(--space-6);
        margin: var(--space-4) 0;
      }
      .stat-value {
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .stat-pct {
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--ok);
      }
      .chip-total,
      .chip-locations {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .chip-ok {
        background: var(--tohfa-surface);
        color: var(--ok);
      }
      .bar {
        display: block;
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
      .stat-hint {
        display: block;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .range {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
      }
      @media (max-width: 1100px) {
        .stats {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <ul class="stats" [attr.aria-label]="A.STATS_LABEL">
      <li class="stat">
        <span class="tohfa-kpi-chip chip-total" aria-hidden="true"><span class="material-symbols-outlined icon">deployed_code</span></span>
        <span class="stat-body">
          <span class="stat-label">{{ A.STAT_TOTAL }}</span>
          <span class="stat-line"><span class="stat-value">{{ tiles().total }}</span></span>
        </span>
      </li>
      <li class="stat tinted">
        <span class="tohfa-kpi-chip chip-ok" aria-hidden="true"><span class="material-symbols-outlined icon">stacks</span></span>
        <span class="stat-body">
          <span class="stat-label">{{ A.STAT_USED }}</span>
          <span class="stat-line">
            <span class="stat-value">{{ tiles().used }}</span>
            <span class="stat-pct" *ngIf="tiles().usedPct as p">{{ p }}</span>
          </span>
          <span class="bar" aria-hidden="true"><span [style.width.%]="tiles().usedBar"></span></span>
        </span>
      </li>
      <li class="stat tinted">
        <span class="tohfa-kpi-chip chip-ok" aria-hidden="true"><span class="material-symbols-outlined icon">package_2</span></span>
        <span class="stat-body">
          <span class="stat-label">{{ A.STAT_AVAILABLE }}</span>
          <span class="stat-line">
            <span class="stat-value">{{ tiles().available }}</span>
            <span class="stat-pct" *ngIf="tiles().availablePct as p">{{ p }}</span>
          </span>
          <span class="bar" aria-hidden="true"><span [style.width.%]="tiles().availableBar"></span></span>
        </span>
      </li>
      <li class="stat">
        <span class="tohfa-kpi-chip chip-locations" aria-hidden="true"><span class="material-symbols-outlined icon">location_on</span></span>
        <span class="stat-body">
          <span class="stat-label">{{ A.STAT_LOCATIONS }}</span>
          <span class="stat-line"><span class="stat-value">{{ tiles().locations }}</span></span>
          <span class="stat-hint">{{ S.STAT_LOCATIONS_HINT }}</span>
        </span>
      </li>
    </ul>

    <div class="cols">
      <div class="col">
        <section class="ecard" aria-labelledby="whe-storage-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-storage-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">settings</span>{{ A.STORAGE_CONFIG }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="grid">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-storage-type">{{ A.STORAGE_TYPE }}</label>
                <select id="whe-storage-type" name="storageType" class="tohfa-input" [class.invalid]="e()['storageType']"
                  [attr.aria-invalid]="!!e()['storageType']" [(ngModel)]="s.storageType" (ngModelChange)="store.touch()">
                  <option value="" disabled>{{ A.STORAGE_TYPE_PLACEHOLDER }}</option>
                  <option *ngFor="let t of storageTypes" [value]="t">{{ S.STORAGE_TYPES[t] }}</option>
                </select>
                <p class="field-error" *ngIf="e()['storageType'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'capacity', unitKey: 'capacityUnit', id: 'whe-capacity', srSuffix: null, disabled: !store.canSetCapacity }"></ng-container>
              <div class="field full">
                <label class="tohfa-label" for="whe-locations">{{ A.LOCATIONS }}</label>
                <input id="whe-locations" name="locationCount" class="tohfa-input" inputmode="numeric" [class.invalid]="e()['locationCount']"
                  [attr.aria-invalid]="!!e()['locationCount']" [placeholder]="A.LOCATIONS_PLACEHOLDER"
                  [(ngModel)]="s.locationCount" (ngModelChange)="store.touch()" />
                <p class="field-error" *ngIf="e()['locationCount'] as k">{{ A.ERRORS[k] }}</p>
              </div>
            </div>
          </div>
        </section>

        <section class="ecard" aria-labelledby="whe-temp-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-temp-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">ac_unit</span>{{ S.TEMPERATURE }}
            </h2>
            <button type="button" role="switch" class="switch" aria-labelledby="whe-temp-title"
              [attr.aria-checked]="s.temperatureControlled" (click)="toggle('temperatureControlled')"></button>
          </div>
          <div class="ecard-body">
            <div class="range">
              <ng-container *ngTemplateOutlet="rangeField; context: { key: 'minTemperature', id: 'whe-min-temp', label: S.MIN, sr: S.MIN_TEMP_SR, disabled: !s.temperatureControlled }"></ng-container>
              <ng-container *ngTemplateOutlet="rangeField; context: { key: 'maxTemperature', id: 'whe-max-temp', label: S.MAX, sr: S.MAX_TEMP_SR, disabled: !s.temperatureControlled }"></ng-container>
            </div>
            <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'temperatureCapacity', unitKey: 'temperatureUnit', id: 'whe-temp-capacity', srSuffix: A.TEMP_CAPACITY_SR, disabled: !s.temperatureControlled }"></ng-container>
          </div>
        </section>
      </div>

      <div class="col">
        <section class="ecard" aria-labelledby="whe-humidity-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-humidity-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">water_drop</span>{{ A.HUMIDITY }}
            </h2>
            <button type="button" role="switch" class="switch" aria-labelledby="whe-humidity-title"
              [attr.aria-checked]="s.humidityMonitored" (click)="toggle('humidityMonitored')"></button>
          </div>
          <div class="ecard-body">
            <div class="range">
              <ng-container *ngTemplateOutlet="rangeField; context: { key: 'minHumidity', id: 'whe-min-humidity', label: S.MIN, sr: S.MIN_HUMIDITY_SR, disabled: !s.humidityMonitored }"></ng-container>
              <ng-container *ngTemplateOutlet="rangeField; context: { key: 'maxHumidity', id: 'whe-max-humidity', label: S.MAX, sr: S.MAX_HUMIDITY_SR, disabled: !s.humidityMonitored }"></ng-container>
            </div>
            <ng-container *ngTemplateOutlet="capacityField; context: { valueKey: 'humidityCapacity', unitKey: 'humidityUnit', id: 'whe-humidity-capacity', srSuffix: A.HUMIDITY_CAPACITY_SR, disabled: !s.humidityMonitored }"></ng-container>
          </div>
        </section>

        <section class="ecard" aria-labelledby="whe-special-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-special-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">warning</span>{{ A.SPECIAL_HANDLING }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="field">
              <label class="visually-hidden" for="whe-special">{{ A.SPECIAL_HANDLING }}</label>
              <textarea id="whe-special" name="specialHandling" class="tohfa-input" [maxLength]="limits.notesMax"
                [placeholder]="A.SPECIAL_HANDLING_PLACEHOLDER" aria-describedby="whe-special-count"
                [(ngModel)]="s.specialHandling" (ngModelChange)="store.touch()"></textarea>
              <p class="counter" id="whe-special-count">{{ A.counter(s.specialHandling.length, limits.notesMax) }}</p>
            </div>
          </div>
        </section>
      </div>
    </div>

    <ng-template #capacityField let-valueKey="valueKey" let-unitKey="unitKey" let-id="id" let-srSuffix="srSuffix" let-disabled="disabled">
      <div class="field">
        <label class="tohfa-label tohfa-label-required" [attr.for]="id">{{ A.CAPACITY }}<span class="visually-hidden" *ngIf="srSuffix">{{ srSuffix }}</span></label>
        <div class="group" [class.invalid]="e()[valueKey] || serverError(valueKey)">
          <input [id]="id" [name]="valueKey" class="tohfa-input" inputmode="decimal" [placeholder]="A.CAPACITY_PLACEHOLDER" [disabled]="disabled"
            [attr.aria-invalid]="!!e()[valueKey]" [ngModel]="text(valueKey)" (ngModelChange)="setText(valueKey, $event)" />
          <label class="visually-hidden" [attr.for]="id + '-unit'">{{ A.UNIT_LABEL }}</label>
          <select [id]="id + '-unit'" class="tohfa-input unit" [disabled]="disabled" [ngModel]="text(unitKey)" (ngModelChange)="setText(unitKey, $event)">
            <option *ngFor="let u of units" [value]="u">{{ A.UNITS[u] }}</option>
          </select>
        </div>
        <p class="field-hint" *ngIf="valueKey === 'capacity' && !store.canSetCapacity">{{ S.CAPACITY_READ_ONLY }}</p>
        <p class="field-error" *ngIf="errorText(valueKey) as msg">{{ msg }}</p>
        <p class="field-server-error" role="alert" *ngIf="serverError(valueKey) as msg">{{ msg }}</p>
      </div>
    </ng-template>

    <ng-template #rangeField let-key="key" let-id="id" let-label="label" let-sr="sr" let-disabled="disabled">
      <div class="field">
        <label class="tohfa-label" [attr.for]="id"><span aria-hidden="true">{{ label }}</span><span class="visually-hidden">{{ sr }}</span></label>
        <input [id]="id" [name]="key" class="tohfa-input" inputmode="decimal" [class.invalid]="e()[key]" [disabled]="disabled"
          [attr.aria-invalid]="!!e()[key]" [ngModel]="text(key)" (ngModelChange)="setText(key, $event)" />
        <p class="field-error" *ngIf="errorText(key) as msg">{{ msg }}</p>
      </div>
    </ng-template>
  `,
})
export class WarehouseEditStorageComponent {
  readonly store = inject(WarehouseEditStore);
  readonly A = A;
  readonly S = S;
  readonly limits = LIMITS;
  readonly storageTypes = EDIT_STORAGE_TYPES;
  readonly units = CAPACITY_UNITS;

  readonly e = computed(() => this.store.errors().storage);

  /** Server values only: capacity and usage from BR-66, the count from the location records. */
  readonly tiles = computed(() => {
    this.store.revision();
    const cap = this.store.capacity();
    const kg = (value: string | null | undefined): string => {
      const grams = parseKgToGrams(value);
      return grams === null ? S.STAT_EMPTY : A.kgUpper(formatKg(grams));
    };
    const used = cap?.utilizationPercent ?? null;
    const available = used === null ? null : FULL - used;
    const bar = (p: number | null): number => (p === null ? 0 : Math.min(FULL, Math.max(0, p)));
    const locations = this.store.activeLocations();
    return {
      total: kg(cap?.capacityKg),
      used: kg(cap?.usedKg),
      available: kg(cap?.availableKg),
      usedPct: used === null ? null : A.percent(PERCENT.format(used)),
      availablePct: available === null ? null : A.percent(PERCENT.format(available)),
      usedBar: bar(used),
      availableBar: bar(available),
      locations: locations === null ? S.STAT_EMPTY : String(locations),
    };
  });

  get s(): EditStorageDraft {
    return this.store.draft.storage;
  }

  text(key: keyof EditStorageDraft): string {
    return String(this.s[key]);
  }

  setText(key: keyof EditStorageDraft, value: string): void {
    (this.s as unknown as Record<string, unknown>)[key] = value ?? '';
    this.store.touch();
  }

  toggle(key: ToggleKey): void {
    this.s[key] = !this.s[key];
    this.store.touch();
  }

  errorText(key: keyof EditStorageDraft): string | null {
    const k = this.e()[key];
    return k === undefined ? null : A.ERRORS[k];
  }

  serverError(key: keyof EditStorageDraft): string | null {
    return key === 'capacity' ? (this.store.serverErrors()['storage.capacity'] ?? null) : null;
  }
}
