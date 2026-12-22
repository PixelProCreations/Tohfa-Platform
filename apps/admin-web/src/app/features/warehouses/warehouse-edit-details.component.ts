/**
 * Edit Warehouse → Details tab (design 16): Basic Information, Warehouse Image, Location Details
 * and Description cards, prefilled from the mock (warehouse-edit.mock.ts).
 *
 * SPEC GAP for reconnection: PATCH /warehouses/{id} accepts only `contactPhone` and `operatingHours`
 * (BR-80a), so no field on this tab has an API counterpart yet. The image never leaves the browser;
 * an upload endpoint must strip EXIF server-side (root CLAUDE.md §2.5).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_ADD_STRINGS as A } from './warehouse-add.strings';
import { LIMITS } from './warehouse-draft';
import { EDIT_LIMITS, WAREHOUSE_TYPES, type EditDetailsDraft } from './warehouse-edit-draft';
import { WarehouseEditStore } from './warehouse-edit.store';
import { WAREHOUSE_EDIT_STRINGS as S } from './warehouse-edit.strings';
import { WAREHOUSE_EDIT_STYLES } from './warehouse-edit.styles';

/** Decimal places stored for `Warehouse.latitude/longitude`. */
const COORD_DECIMALS = 6;

@Component({
  selector: 'tohfa-warehouse-edit-details',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ...WAREHOUSE_EDIT_STYLES,
    `
      .upload {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--space-12);
        align-items: stretch;
      }
      .thumb {
        display: flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--tohfa-min-touch-target) * 1.6);
        min-height: calc(var(--tohfa-min-touch-target) * 1.6);
        padding: var(--space-4);
        border: var(--border-card);
        border-radius: var(--r-sm);
        background: var(--tohfa-neutral-chip-alt);
        color: var(--tohfa-muted);
        font-size: var(--fs-badge);
        text-align: center;
        overflow: hidden;
      }
      .thumb img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .dropzone {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-4);
        width: 100%;
        min-height: calc(var(--tohfa-min-touch-target) * 2);
        padding: var(--space-12);
        border: var(--border-dropzone);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .dropzone .icon {
        color: var(--tohfa-amber);
      }
      .dropzone:hover {
        background: var(--tohfa-page);
      }
      .dropzone.invalid {
        border-color: var(--err);
      }
      .dropzone-hint {
        font-size: var(--fs-badge);
        font-weight: var(--fw-regular);
        color: var(--tohfa-slate);
      }
      .file-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-8);
        margin-top: var(--space-6);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .location-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
      }
      .location-label {
        display: block;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .location-value {
        display: flex;
        align-items: center;
        gap: var(--space-4);
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
      }
      .location-value .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-slate);
      }
    `,
  ],
  template: `
    <div class="cols">
      <div class="col">
        <section class="ecard" aria-labelledby="whe-basic-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-basic-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ A.BASIC_INFO }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="grid">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-name">{{ A.NAME }}</label>
                <input id="whe-name" name="name" class="tohfa-input" [class.invalid]="e()['name']" [maxLength]="limits.nameMax"
                  [placeholder]="A.NAME_PLACEHOLDER" [attr.aria-invalid]="!!e()['name']"
                  [attr.aria-describedby]="e()['name'] ? 'whe-name-err' : null" [(ngModel)]="d.name" (ngModelChange)="store.touch()" />
                <p class="field-error" id="whe-name-err" *ngIf="e()['name'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-code">{{ A.CODE }}</label>
                <input id="whe-code" name="code" class="tohfa-input" autocomplete="off" [class.invalid]="e()['code']" [maxLength]="limits.codeMax"
                  [placeholder]="A.CODE_PLACEHOLDER" [attr.aria-invalid]="!!e()['code']"
                  [attr.aria-describedby]="e()['code'] ? 'whe-code-err' : null" [ngModel]="d.code" (ngModelChange)="onCode($event)" />
                <p class="field-error" id="whe-code-err" *ngIf="e()['code'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="whe-type">{{ S.TYPE }}</label>
                <select id="whe-type" name="type" class="tohfa-input" [(ngModel)]="d.type" (ngModelChange)="store.touch()">
                  <option *ngFor="let t of types" [value]="t">{{ S.TYPES[t] }}</option>
                </select>
              </div>
              <div class="field">
                <label class="tohfa-label" for="whe-status">{{ A.STATUS }}</label>
                <select id="whe-status" name="status" class="tohfa-input" [(ngModel)]="d.status" (ngModelChange)="store.touch()">
                  <option value="ACTIVE">{{ A.STATUS_OPTIONS.ACTIVE }}</option>
                  <option value="INACTIVE">{{ A.STATUS_OPTIONS.INACTIVE }}</option>
                </select>
              </div>
            </div>
          </div>
        </section>

        <section class="ecard" aria-labelledby="whe-image-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-image-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>{{ A.IMAGE }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="upload">
              <span class="thumb">
                <img *ngIf="store.imagePreview() as src; else noPhoto" [src]="src" [alt]="S.IMAGE_CURRENT" />
                <ng-template #noPhoto><span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span></ng-template>
              </span>
              <div>
                <button type="button" class="dropzone" [class.invalid]="imageError()" aria-describedby="whe-image-hint" (click)="file.click()">
                  <span class="material-symbols-outlined icon" aria-hidden="true">upload</span>
                  {{ S.IMAGE_CHANGE }}
                  <span class="dropzone-hint" id="whe-image-hint">{{ S.IMAGE_HINT }}</span>
                </button>
                <input #file type="file" class="visually-hidden" accept="image/jpeg,image/png" tabindex="-1" aria-hidden="true"
                  (change)="onFile(file)" />
                <div class="file-row" *ngIf="d.image as img">
                  <span>{{ A.imageSelected(img.name) }}</span>
                  <button type="button" class="link-btn" (click)="store.setImage(null)">{{ A.IMAGE_REMOVE }}</button>
                </div>
                <p class="field-error" role="alert" *ngIf="imageError() as k">{{ A.ERRORS[k] }}</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="col">
        <section class="ecard" aria-labelledby="whe-location-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-location-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ A.LOCATION_DETAILS }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="grid">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-address1">{{ A.ADDRESS1 }}</label>
                <input id="whe-address1" name="addressLine1" class="tohfa-input" [class.invalid]="e()['addressLine1']" [maxLength]="limits.addressMax"
                  [placeholder]="A.ADDRESS1_PLACEHOLDER" [attr.aria-invalid]="!!e()['addressLine1']"
                  [(ngModel)]="d.addressLine1" (ngModelChange)="store.touch()" />
                <p class="field-error" *ngIf="e()['addressLine1'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="whe-address2">{{ A.ADDRESS2 }}</label>
                <input id="whe-address2" name="addressLine2" class="tohfa-input" [class.invalid]="e()['addressLine2']" [maxLength]="limits.addressMax"
                  [placeholder]="A.ADDRESS2_PLACEHOLDER" [(ngModel)]="d.addressLine2" (ngModelChange)="store.touch()" />
                <p class="field-error" *ngIf="e()['addressLine2'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-state">{{ A.STATE }}</label>
                <select id="whe-state" name="state" class="tohfa-input" [class.invalid]="e()['state']" [attr.aria-invalid]="!!e()['state']"
                  [ngModel]="d.state" (ngModelChange)="onState($event)">
                  <option value="" disabled>{{ A.STATE_PLACEHOLDER }}</option>
                  <option *ngFor="let s of states" [value]="s">{{ s }}</option>
                </select>
                <p class="field-error" *ngIf="e()['state'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-district">{{ A.DISTRICT }}</label>
                <select id="whe-district" name="district" class="tohfa-input" [class.invalid]="e()['district']" [attr.aria-invalid]="!!e()['district']"
                  [disabled]="d.state === ''" [(ngModel)]="d.district" (ngModelChange)="store.touch()">
                  <option value="" disabled>{{ A.DISTRICT_PLACEHOLDER }}</option>
                  <option *ngFor="let x of districts()" [value]="x">{{ x }}</option>
                </select>
                <p class="field-error" *ngIf="e()['district'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-city">{{ A.CITY }}</label>
                <input id="whe-city" name="city" class="tohfa-input" [class.invalid]="e()['city']" [maxLength]="limits.placeMax"
                  [placeholder]="A.CITY_PLACEHOLDER" [attr.aria-invalid]="!!e()['city']" [(ngModel)]="d.city" (ngModelChange)="store.touch()" />
                <p class="field-error" *ngIf="e()['city'] as k">{{ A.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="whe-pincode">{{ A.PINCODE }}</label>
                <input id="whe-pincode" name="pincode" class="tohfa-input" inputmode="numeric" maxlength="6" autocomplete="postal-code"
                  [class.invalid]="e()['pincode']" [placeholder]="A.PINCODE_PLACEHOLDER" [attr.aria-invalid]="!!e()['pincode']"
                  [ngModel]="d.pincode" (ngModelChange)="onPincode($event)" />
                <p class="field-error" *ngIf="e()['pincode'] as k">{{ A.ERRORS[k] }}</p>
              </div>
            </div>

            <div class="location-row">
              <div>
                <span class="location-label">{{ S.LOCATION_OPTIONAL }}</span>
                <span class="location-value">
                  <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ place() }}
                </span>
                <p class="field-hint" *ngIf="coords() as c" role="status">{{ c }}</p>
                <p class="field-error" *ngIf="geoError() as g" role="alert">{{ g }}</p>
              </div>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber outline-btn" [disabled]="locating()" (click)="setLocation()">
                {{ locating() ? S.LOCATING : S.SET_LOCATION }}
              </button>
            </div>
          </div>
        </section>

        <section class="ecard" aria-labelledby="whe-description-title">
          <div class="ecard-head">
            <h2 class="ecard-title" id="whe-description-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ A.DESCRIPTION }}
            </h2>
          </div>
          <div class="ecard-body">
            <div class="field">
              <label class="visually-hidden" for="whe-description">{{ A.DESCRIPTION }}</label>
              <textarea id="whe-description" name="description" class="tohfa-input" [class.invalid]="e()['description']"
                [maxLength]="descriptionMax" [placeholder]="S.DESCRIPTION_PLACEHOLDER" aria-describedby="whe-description-count"
                [(ngModel)]="d.description" (ngModelChange)="store.touch()"></textarea>
              <p class="counter" id="whe-description-count">{{ A.counter(d.description.length, descriptionMax) }}</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  `,
})
export class WarehouseEditDetailsComponent {
  readonly store = inject(WarehouseEditStore);
  readonly A = A;
  readonly S = S;
  readonly limits = LIMITS;
  readonly types = WAREHOUSE_TYPES;
  readonly descriptionMax = EDIT_LIMITS.descriptionMax;
  readonly states = Object.keys(S.STATE_DISTRICTS);

  readonly locating = signal(false);
  readonly geoError = signal<string | null>(null);
  readonly imageError = signal<'image_type' | 'image_size' | null>(null);

  readonly e = computed(() => this.store.errors().details);
  readonly districts = computed(() => {
    this.store.revision();
    return S.STATE_DISTRICTS[this.d.state] ?? [];
  });
  readonly place = computed(() => {
    this.store.revision();
    const text = S.joinPlace([this.d.city, this.d.district, this.d.state]);
    return text === '' ? S.LOCATION_NOT_SET : text;
  });
  readonly coords = computed(() => {
    this.store.revision();
    const { latitude, longitude } = this.d;
    return latitude === null || longitude === null
      ? null
      : A.coords(latitude.toFixed(COORD_DECIMALS), longitude.toFixed(COORD_DECIMALS));
  });

  /** The draft object is replaced on load, so always read it through the store. */
  get d(): EditDetailsDraft {
    return this.store.draft.details;
  }

  onCode(value: string): void {
    this.d.code = (value ?? '').toUpperCase().replace(/\s/g, '');
    this.store.touch();
  }

  onPincode(value: string): void {
    this.d.pincode = (value ?? '').replace(/\D/g, '').slice(0, 6);
    this.store.touch();
  }

  onState(value: string): void {
    this.d.state = value;
    if (!(S.STATE_DISTRICTS[value] ?? []).includes(this.d.district)) this.d.district = '';
    this.store.touch();
  }

  onFile(input: HTMLInputElement): void {
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (file === null) return;
    this.imageError.set(this.store.setImage(file));
  }

  setLocation(): void {
    this.geoError.set(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      this.geoError.set(A.GEO_UNAVAILABLE);
      return;
    }
    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const round = (n: number): number => Number(n.toFixed(COORD_DECIMALS));
        this.d.latitude = round(pos.coords.latitude);
        this.d.longitude = round(pos.coords.longitude);
        this.locating.set(false);
        this.store.touch();
      },
      () => {
        this.locating.set(false);
        this.geoError.set(A.GEO_DENIED);
      },
    );
  }
}
