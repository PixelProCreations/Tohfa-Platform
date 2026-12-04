/**
 * Add Warehouse → step 1, Details (design 2.png): basic information, location, landmark + GPS,
 * image and description. Reads and writes the shared draft (WarehouseDraftService).
 *
 * The image never leaves the browser: there is no create-warehouse endpoint (BR-23). If one is
 * added, the upload must strip EXIF on the server like every other image (root CLAUDE.md §2.5).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { WAREHOUSE_FORM_STYLES } from './warehouse-add.styles';
import { WAREHOUSE_ADD_STRINGS as S } from './warehouse-add.strings';
import { LIMITS, validateImageFile, type DetailsDraft } from './warehouse-draft';
import { WarehouseDraftService } from './warehouse-draft.service';

/** Decimal places stored for `Warehouse.latitude/longitude`. */
const COORD_DECIMALS = 6;

@Component({
  selector: 'tohfa-warehouse-step-details',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_FORM_STYLES,
    `
      .card {
        padding: 0;
        overflow: hidden;
      }
      .card-head {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-16) var(--space-18);
        background: var(--tohfa-page);
        border-bottom: var(--border-card);
      }
      .head-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border-radius: var(--r-sm);
        background: var(--tohfa-neutral-chip-alt);
        color: var(--tohfa-brown);
      }
      .eyebrow {
        display: block;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .card-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .card-subtitle {
        margin: 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .columns {
        display: grid;
        grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
        gap: var(--space-24);
        padding: var(--space-18);
      }
      .landmark-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
      }
      .upload {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--space-10);
      }
      .thumb {
        display: flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--tohfa-min-touch-target) * 2);
        height: calc(var(--tohfa-min-touch-target) * 2);
        border-radius: var(--r-sm);
        background: var(--tohfa-neutral-chip-alt);
        color: var(--tohfa-muted);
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
        padding: var(--space-12);
        border: var(--border-card);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-amber-active);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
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
      @media (max-width: 1100px) {
        .columns {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <section class="tohfa-card card" aria-labelledby="wh-details-title">
      <div class="card-head">
        <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">home</span></span>
        <div>
          <span class="eyebrow">{{ S.CARD_EYEBROW }}</span>
          <h2 class="card-title" id="wh-details-title">{{ S.CARD_TITLE }}</h2>
          <p class="card-subtitle">{{ S.CARD_SUBTITLE }}</p>
        </div>
      </div>

      <div class="columns">
        <div class="stack">
          <div>
            <h3 class="section-title">{{ S.BASIC_INFO }}</h3>
            <div class="grid">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-name">{{ S.NAME }}</label>
                <input id="wh-name" name="name" class="tohfa-input" [class.invalid]="e()['name']" [maxLength]="limits.nameMax"
                  [placeholder]="S.NAME_PLACEHOLDER" [attr.aria-invalid]="!!e()['name']" [attr.aria-describedby]="e()['name'] ? 'wh-name-err' : null"
                  [(ngModel)]="d.name" (ngModelChange)="svc.touch()" />
                <p class="field-error" id="wh-name-err" *ngIf="e()['name'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-code">{{ S.CODE }}</label>
                <input id="wh-code" name="code" class="tohfa-input" [class.invalid]="e()['code']" [maxLength]="limits.codeMax"
                  [placeholder]="S.CODE_PLACEHOLDER" autocomplete="off" [attr.aria-invalid]="!!e()['code']"
                  [attr.aria-describedby]="e()['code'] ? 'wh-code-err' : null"
                  [ngModel]="d.code" (ngModelChange)="onCode($event)" />
                <p class="field-error" id="wh-code-err" *ngIf="e()['code'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="wh-location">{{ S.LOCATION }}</label>
                <input id="wh-location" name="location" class="tohfa-input" [class.invalid]="e()['location']" [maxLength]="limits.placeMax"
                  [placeholder]="S.LOCATION_PLACEHOLDER" [(ngModel)]="d.location" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['location'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label" for="wh-status">{{ S.STATUS }}</label>
                <select id="wh-status" name="status" class="tohfa-input" [(ngModel)]="d.status" (ngModelChange)="svc.touch()">
                  <option value="ACTIVE">{{ S.STATUS_OPTIONS.ACTIVE }}</option>
                  <option value="INACTIVE">{{ S.STATUS_OPTIONS.INACTIVE }}</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <h3 class="section-title">{{ S.LOCATION_DETAILS }}</h3>
            <div class="grid">
              <div class="field full">
                <label class="tohfa-label tohfa-label-required" for="wh-address1">{{ S.ADDRESS1 }}</label>
                <input id="wh-address1" name="addressLine1" class="tohfa-input" [class.invalid]="e()['addressLine1']" [maxLength]="limits.addressMax"
                  [placeholder]="S.ADDRESS1_PLACEHOLDER" [attr.aria-invalid]="!!e()['addressLine1']"
                  [(ngModel)]="d.addressLine1" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['addressLine1'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field full">
                <label class="tohfa-label" for="wh-address2">{{ S.ADDRESS2 }}</label>
                <input id="wh-address2" name="addressLine2" class="tohfa-input" [class.invalid]="e()['addressLine2']" [maxLength]="limits.addressMax"
                  [placeholder]="S.ADDRESS2_PLACEHOLDER" [(ngModel)]="d.addressLine2" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['addressLine2'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-state">{{ S.STATE }}</label>
                <select id="wh-state" name="state" class="tohfa-input" [class.invalid]="e()['state']" [attr.aria-invalid]="!!e()['state']"
                  [ngModel]="d.state" (ngModelChange)="onState($event)">
                  <option value="" disabled>{{ S.STATE_PLACEHOLDER }}</option>
                  <option *ngFor="let s of states" [value]="s">{{ s }}</option>
                </select>
                <p class="field-error" *ngIf="e()['state'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-district">{{ S.DISTRICT }}</label>
                <select id="wh-district" name="district" class="tohfa-input" [class.invalid]="e()['district']" [attr.aria-invalid]="!!e()['district']"
                  [disabled]="d.state === ''" [(ngModel)]="d.district" (ngModelChange)="svc.touch()">
                  <option value="" disabled>{{ S.DISTRICT_PLACEHOLDER }}</option>
                  <option *ngFor="let x of districts()" [value]="x">{{ x }}</option>
                </select>
                <p class="field-error" *ngIf="e()['district'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-city">{{ S.CITY }}</label>
                <input id="wh-city" name="city" class="tohfa-input" [class.invalid]="e()['city']" [maxLength]="limits.placeMax"
                  [placeholder]="S.CITY_PLACEHOLDER" [attr.aria-invalid]="!!e()['city']" [(ngModel)]="d.city" (ngModelChange)="svc.touch()" />
                <p class="field-error" *ngIf="e()['city'] as k">{{ S.ERRORS[k] }}</p>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="wh-pincode">{{ S.PINCODE }}</label>
                <input id="wh-pincode" name="pincode" class="tohfa-input" inputmode="numeric" maxlength="6" autocomplete="postal-code"
                  [class.invalid]="e()['pincode']" [placeholder]="S.PINCODE_PLACEHOLDER" [attr.aria-invalid]="!!e()['pincode']"
                  [ngModel]="d.pincode" (ngModelChange)="onPincode($event)" />
                <p class="field-error" *ngIf="e()['pincode'] as k">{{ S.ERRORS[k] }}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div>
            <h3 class="section-title spread">
              <span>{{ S.LANDMARK }}</span>
            </h3>
            <div class="landmark-row">
              <button type="button" class="link-btn" *ngIf="!showLandmark()" (click)="showLandmark.set(true)">
                <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ S.ADD_LANDMARK }}
              </button>
              <div class="field" *ngIf="showLandmark()">
                <label class="visually-hidden" for="wh-landmark">{{ S.LANDMARK_LABEL }}</label>
                <input id="wh-landmark" name="landmark" class="tohfa-input" [class.invalid]="e()['landmark']" [maxLength]="limits.landmarkMax"
                  [placeholder]="S.LANDMARK_PLACEHOLDER" [(ngModel)]="d.landmark" (ngModelChange)="svc.touch()" />
              </div>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber outline-btn" [disabled]="locating()" (click)="getLocation()">
                <span class="material-symbols-outlined icon" aria-hidden="true">my_location</span>{{ locating() ? S.LOCATING : S.GET_LOCATION }}
              </button>
            </div>
            <p class="field-hint" *ngIf="coords() as c" role="status">{{ c }}</p>
            <p class="field-error" *ngIf="geoError() as g" role="alert">{{ g }}</p>
          </div>

          <div>
            <h3 class="section-title" id="wh-image-title">{{ S.IMAGE }}</h3>
            <div class="upload">
              <span class="thumb">
                <img *ngIf="svc.imagePreview() as src; else placeholder" [src]="src" [alt]="S.IMAGE_PREVIEW" />
                <ng-template #placeholder><span class="material-symbols-outlined icon" aria-hidden="true">image</span></ng-template>
              </span>
              <div>
                <button type="button" class="dropzone" [class.invalid]="imageError() || e()['image']" aria-describedby="wh-image-hint"
                  (click)="file.click()">
                  <span class="material-symbols-outlined icon" aria-hidden="true">upload</span>
                  {{ S.IMAGE_CHOOSE }}
                  <span class="dropzone-hint" id="wh-image-hint">{{ S.IMAGE_HINT }}</span>
                </button>
                <input #file type="file" class="visually-hidden" accept="image/jpeg,image/png" tabindex="-1" aria-hidden="true"
                  (change)="onFile(file)" />
                <div class="file-row" *ngIf="d.image as img">
                  <span>{{ S.imageSelected(img.name) }}</span>
                  <button type="button" class="link-btn" (click)="svc.setImage(null)">{{ S.IMAGE_REMOVE }}</button>
                </div>
                <p class="field-error" role="alert" *ngIf="imageError() ?? e()['image'] as k">{{ S.ERRORS[k] }}</p>
              </div>
            </div>
          </div>

          <div class="field">
            <label class="section-title" for="wh-description">{{ S.DESCRIPTION }}</label>
            <textarea id="wh-description" name="description" class="tohfa-input" [class.invalid]="e()['description']"
              [maxLength]="limits.descriptionMax" [placeholder]="S.DESCRIPTION_PLACEHOLDER" aria-describedby="wh-description-count"
              [(ngModel)]="d.description" (ngModelChange)="svc.touch()"></textarea>
            <p class="counter" id="wh-description-count">{{ S.counter(d.description.length, limits.descriptionMax) }}</p>
          </div>
        </div>
      </div>
    </section>
  `,
})
export class WarehouseStepDetailsComponent {
  readonly svc = inject(WarehouseDraftService);
  readonly S = S;
  readonly limits = LIMITS;
  readonly states = Object.keys(S.STATE_DISTRICTS);

  readonly showLandmark = signal(this.svc.draft.details.landmark !== '');
  readonly locating = signal(false);
  readonly geoError = signal<string | null>(null);
  readonly imageError = signal<'image_type' | 'image_size' | null>(null);

  readonly e = computed(() => this.svc.errors().details);
  readonly districts = computed(() => {
    this.svc.revision();
    return S.STATE_DISTRICTS[this.d.state] ?? [];
  });
  readonly coords = computed(() => {
    this.svc.revision();
    const { latitude, longitude } = this.d;
    return latitude === null || longitude === null
      ? null
      : S.coords(latitude.toFixed(COORD_DECIMALS), longitude.toFixed(COORD_DECIMALS));
  });

  /** The draft object is replaced on reset, so always read it through the service. */
  get d(): DetailsDraft {
    return this.svc.draft.details;
  }

  onCode(value: string): void {
    this.d.code = (value ?? '').toUpperCase().replace(/\s/g, '');
    this.svc.touch();
  }

  onPincode(value: string): void {
    this.d.pincode = (value ?? '').replace(/\D/g, '').slice(0, 6);
    this.svc.touch();
  }

  onState(value: string): void {
    this.d.state = value;
    if (!(S.STATE_DISTRICTS[value] ?? []).includes(this.d.district)) this.d.district = '';
    this.svc.touch();
  }

  onFile(input: HTMLInputElement): void {
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (file === null) return;
    const error = validateImageFile(file, LIMITS.imageMaxBytes);
    this.imageError.set(error);
    if (error === null) this.svc.setImage(file);
  }

  getLocation(): void {
    this.geoError.set(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      this.geoError.set(S.GEO_UNAVAILABLE);
      return;
    }
    this.locating.set(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const round = (n: number): number => Number(n.toFixed(COORD_DECIMALS));
        this.d.latitude = round(pos.coords.latitude);
        this.d.longitude = round(pos.coords.longitude);
        this.locating.set(false);
        this.svc.touch();
      },
      () => {
        this.locating.set(false);
        this.geoError.set(S.GEO_DENIED);
      },
    );
  }
}
