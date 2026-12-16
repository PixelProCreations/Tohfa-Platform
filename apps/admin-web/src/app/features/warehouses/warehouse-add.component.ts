/**
 * Add Warehouse Profile — the wizard shell hosting the four steps (designs 4–7: Details, Contact,
 * Storage, Operations) and the review step behind Save & Review.
 *
 * The shell owns the page header (per-step title, Back to Warehouses), the step tabs and the sticky
 * footer. Every step reads and writes the same draft in WarehouseDraftService, so switching tabs,
 * Previous/Next, and leaving the page and coming back (within this session) all keep what was typed.
 *
 * Next validates only the current step; Save & Review validates all four and jumps to the first
 * one with an error. Create is shown but disabled: BR-23 fixes the warehouses at four and BR-23b
 * says no endpoint creates one, so docs/openapi.yaml has nothing to send the draft to.
 *
 * The route is guarded by `warehouse.capacity.set` (the same code the Inventory dashboard uses to
 * show its "Add Warehouse" link); rbac.json has no warehouse-create code because BR-23b forbids it.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  ViewChild,
  computed,
  inject,
  signal,
  type ElementRef,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DialogFocusDirective } from '../farmers/dialog-focus.directive';
import { WAREHOUSE_ADD_STRINGS as S } from './warehouse-add.strings';
import {
  DAY_KEYS,
  WIZARD_STEPS,
  firstInvalidStep,
  nextStep,
  previousStep,
  validateStep,
  type WizardStep,
} from './warehouse-draft';
import { WarehouseDraftService } from './warehouse-draft.service';
import { WarehouseStepContactComponent } from './warehouse-step-contact.component';
import { WarehouseStepDetailsComponent } from './warehouse-step-details.component';
import { WarehouseStepOperationsComponent } from './warehouse-step-operations.component';
import { WarehouseStepStorageComponent } from './warehouse-step-storage.component';

type View = WizardStep | 'review';

interface ReviewRow {
  label: string;
  value: string;
}

/** Material Symbols names for the four tabs, matching the design's tab icons. */
const STEP_ICONS: Record<WizardStep, string> = {
  details: 'badge',
  contact: 'call',
  storage: 'inventory_2',
  operations: 'settings',
};

@Component({
  selector: 'tohfa-warehouse-add',
  standalone: true,
  imports: [
    CommonModule,
    DialogFocusDirective,
    WarehouseStepDetailsComponent,
    WarehouseStepContactComponent,
    WarehouseStepStorageComponent,
    WarehouseStepOperationsComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Header ---------- */
      .head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-14);
      }
      .head-lead {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .head-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .head-chip .icon {
        font-size: var(--icon-nav);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
        outline: none;
      }
      .page-subtitle {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .back {
        flex: none;
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }

      /* ---------- Step tabs ---------- */
      .tabs {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-10);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .tab {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-6);
        width: 100%;
        min-height: calc(var(--tohfa-min-touch-target) * 1.4);
        padding: var(--space-10);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .tab .icon {
        color: var(--tohfa-brown);
      }
      .tab:hover {
        background: var(--tohfa-page);
      }
      .tab:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .tab.active,
      .tab.active:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .tab.active .icon {
        color: var(--tohfa-neutral-white);
      }

      /* ---------- Body: each step's width per its design, footer aligned to it ---------- */
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .body[data-view='contact'] {
        max-width: calc(var(--content-width) * 0.72);
      }
      .body[data-view='storage'],
      .body[data-view='operations'] {
        max-width: calc(var(--content-width) * 0.82);
      }

      /* ---------- Sticky footer ---------- */
      .footer {
        position: sticky;
        bottom: 0;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-16) var(--space-18);
        border: 1px solid var(--tohfa-amber-border);
        border-radius: var(--r-card);
        background: var(--tohfa-amber-tint);
      }
      .footer .tohfa-btn {
        min-width: calc(var(--tohfa-min-touch-target) * 2);
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .footer-note {
        flex: 1 1 280px;
        margin: 0;
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        color: var(--err);
      }

      /* ---------- Review ---------- */
      .review {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
      }
      .review-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        margin: 0 0 var(--space-12);
      }
      .review-title {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-body);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }
      .review-title .icon {
        color: var(--tohfa-amber);
      }
      .edit {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .rows {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
        gap: var(--space-8) var(--space-12);
        margin: 0;
        font-size: var(--fs-dense);
      }
      .rows dt {
        color: var(--tohfa-slate);
        font-weight: var(--fw-semi);
      }
      .rows dd {
        margin: 0;
        overflow-wrap: anywhere;
        white-space: pre-line;
      }
      .banner {
        margin: 0;
      }

      /* ---------- Leave dialog ---------- */
      .dialog-title {
        margin: 0 0 var(--space-8);
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
      }
      .dialog-body {
        margin: 0 0 var(--space-18);
        color: var(--tohfa-slate);
        font-size: var(--fs-body);
      }
      .dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
      }
      .dialog-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }

      @media (max-width: 900px) {
        .head {
          flex-direction: column;
        }
        .tabs {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .review {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="head">
      <div class="head-lead">
        <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">home</span></span>
        <div>
          <h1 class="page-title" tabindex="-1" #title>{{ head().title }}</h1>
          <p class="page-subtitle">{{ head().subtitle }}</p>
        </div>
      </div>
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber back" (click)="back()">
        <span class="material-symbols-outlined icon" aria-hidden="true">chevron_left</span>{{ fromDashboard ? 'Back to Dashboard' : S.BACK_TO_WAREHOUSES }}
      </button>
    </header>

    <nav [attr.aria-label]="S.STEPS_LABEL">
      <ol class="tabs">
        <li *ngFor="let step of steps; let i = index">
          <button type="button" class="tab" [class.active]="view() === step"
            [attr.aria-current]="view() === step ? 'step' : null"
            [attr.aria-label]="S.stepOf(i + 1, steps.length, S.STEP[step])" (click)="goTo(step)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ icons[step] }}</span>
            {{ S.STEP[step] }}
          </button>
        </li>
      </ol>
    </nav>

    <div class="body" [attr.data-view]="view()">
      <ng-container [ngSwitch]="view()">
        <tohfa-warehouse-step-details *ngSwitchCase="'details'"></tohfa-warehouse-step-details>
        <tohfa-warehouse-step-contact *ngSwitchCase="'contact'"></tohfa-warehouse-step-contact>
        <tohfa-warehouse-step-storage *ngSwitchCase="'storage'"></tohfa-warehouse-step-storage>
        <tohfa-warehouse-step-operations *ngSwitchCase="'operations'"></tohfa-warehouse-step-operations>

        <ng-container *ngSwitchCase="'review'">
          <p class="tohfa-banner tohfa-banner-info banner" id="wh-create-unavailable" role="status">
            <span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.CREATE_UNAVAILABLE }}
          </p>
          <div class="review">
            <section class="tohfa-card" *ngFor="let section of review()" [attr.aria-labelledby]="'wh-review-' + section.step">
              <div class="review-head">
                <h2 class="review-title" [id]="'wh-review-' + section.step">
                  <span class="material-symbols-outlined icon" aria-hidden="true">{{ icons[section.step] }}</span>{{ S.STEP[section.step] }}
                </h2>
                <button type="button" class="tohfa-btn tohfa-btn-secondary edit"
                  [attr.aria-label]="S.editStep(S.STEP[section.step])" (click)="goTo(section.step)">
                  <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.BTN_EDIT }}
                </button>
              </div>
              <dl class="rows">
                <ng-container *ngFor="let row of section.rows">
                  <dt>{{ row.label }}</dt>
                  <dd>{{ row.value }}</dd>
                </ng-container>
              </dl>
            </section>
          </div>
        </ng-container>
      </ng-container>

      <footer class="footer">
        <p class="footer-note" role="alert" *ngIf="blocked()">{{ S.FIX_ERRORS }}</p>
        <ng-container [ngSwitch]="view()">
          <ng-container *ngSwitchCase="'details'">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="cancel()">{{ S.BTN_CANCEL }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="next()">{{ S.BTN_NEXT }}</button>
          </ng-container>
          <ng-container *ngSwitchCase="'operations'">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="previous()">{{ S.BTN_PREVIOUS }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="saveAndReview()">{{ S.BTN_SAVE_REVIEW }}</button>
          </ng-container>
          <ng-container *ngSwitchCase="'review'">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="previous()">{{ S.BTN_PREVIOUS }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" disabled aria-describedby="wh-create-unavailable">
              {{ S.BTN_CREATE }}
            </button>
          </ng-container>
          <ng-container *ngSwitchDefault>
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="previous()">{{ S.BTN_PREVIOUS }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="next()">{{ S.BTN_NEXT }}</button>
          </ng-container>
        </ng-container>
      </footer>
    </div>

    <div class="tohfa-dialog-scrim" *ngIf="confirmLeave()" (click)="confirmLeave.set(false)">
      <div class="tohfa-dialog" role="alertdialog" aria-modal="true" aria-labelledby="wh-leave-title" aria-describedby="wh-leave-body"
        tohfaDialogFocus (dialogClose)="confirmLeave.set(false)" (click)="$event.stopPropagation()">
        <h2 class="dialog-title" id="wh-leave-title">{{ S.LEAVE_TITLE }}</h2>
        <p class="dialog-body" id="wh-leave-body">{{ S.LEAVE_BODY }}</p>
        <div class="dialog-actions">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" data-autofocus (click)="confirmLeave.set(false)">{{ S.LEAVE_STAY }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-danger-l" (click)="discard()">{{ S.LEAVE_DISCARD }}</button>
        </div>
      </div>
    </div>
  `,
})
export class WarehouseAddComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly rbac = inject(RbacService);
  readonly svc = inject(WarehouseDraftService);
  readonly S = S;
  readonly steps = WIZARD_STEPS;
  readonly icons = STEP_ICONS;

  readonly view = signal<View>('details');
  readonly confirmLeave = signal(false);
  /** Set by a Next / Save & Review press that found errors; cleared once the step is clean. */
  private readonly pressed = signal(false);

  @ViewChild('title') private titleRef?: ElementRef<HTMLElement>;

  readonly head = computed(() => S.HEAD[this.view()]);

  readonly blocked = computed(() => {
    const v = this.view();
    if (!this.pressed() || v === 'review') return false;
    return Object.keys(this.svc.errors()[v]).length > 0;
  });

  readonly review = computed(() => {
    this.svc.revision();
    return this.buildReview();
  });

  readonly fromDashboard = this.route.snapshot.queryParamMap.get('from') === 'dashboard';
  /** A Main Warehouse Admin may lack the consolidated list, so Back falls back to Inventory. */
  private readonly backTarget = this.fromDashboard
    ? '/dashboard'
    : this.rbac.can('warehouse.all.view')
      ? '/warehouses'
      : '/inventory';

  goTo(view: View): void {
    this.pressed.set(false);
    this.view.set(view);
    // Move focus to the new step's title so keyboard and screen-reader users land at its top.
    queueMicrotask(() => this.titleRef?.nativeElement.focus());
  }

  next(): void {
    const v = this.view();
    if (v === 'review') return;
    this.svc.markAttempted(v);
    if (Object.keys(validateStep(v, this.svc.draft)).length > 0) {
      this.pressed.set(true);
      return;
    }
    const to = nextStep(v);
    if (to !== null) this.goTo(to);
  }

  previous(): void {
    const v = this.view();
    const to = v === 'review' ? 'operations' : previousStep(v);
    if (to !== null) this.goTo(to);
  }

  saveAndReview(): void {
    for (const step of WIZARD_STEPS) this.svc.markAttempted(step);
    const invalid = firstInvalidStep(this.svc.draft);
    if (invalid !== null) {
      this.goTo(invalid);
      this.pressed.set(true);
      return;
    }
    this.goTo('review');
  }

  /** Back keeps the draft (the service outlives this page); Cancel asks to discard it. */
  back(): void {
    void this.router.navigateByUrl(this.backTarget);
  }

  cancel(): void {
    if (this.svc.isDirty()) this.confirmLeave.set(true);
    else this.discard();
  }

  discard(): void {
    this.confirmLeave.set(false);
    this.svc.reset();
    void this.router.navigateByUrl(this.backTarget);
  }

  /** The draft survives in-app navigation, but not a reload or a closed tab. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.svc.isDirty()) event.preventDefault();
  }

  private buildReview(): { step: WizardStep; rows: ReviewRow[] }[] {
    const { details: d, contact: c, storage: s, operations: o } = this.svc.draft;
    const v = (value: string): string => (value.trim() === '' ? S.REVIEW_EMPTY : value.trim());
    const mobile = (digits: string): string => (digits === '' ? S.REVIEW_EMPTY : S.mobileValue(digits));
    const yesNo = (flag: boolean): string => (flag ? S.YES : S.NO);
    const capacity = (value: string, unit: 'KG' | 'TONNE'): string =>
      value.trim() === '' ? S.REVIEW_EMPTY : S.capacityValue(value.trim(), S.UNITS[unit]);

    return [
      {
        step: 'details',
        rows: [
          { label: S.NAME, value: v(d.name) },
          { label: S.CODE, value: v(d.code) },
          { label: S.LOCATION, value: v(d.location) },
          { label: S.STATUS, value: S.STATUS_OPTIONS[d.status] },
          { label: S.ADDRESS1, value: v(d.addressLine1) },
          { label: S.ADDRESS2, value: v(d.addressLine2) },
          { label: S.STATE, value: v(d.state) },
          { label: S.DISTRICT, value: v(d.district) },
          { label: S.CITY, value: v(d.city) },
          { label: S.PINCODE, value: v(d.pincode) },
          { label: S.LANDMARK_LABEL, value: v(d.landmark) },
          {
            label: S.REVIEW_GPS,
            value: d.latitude === null || d.longitude === null ? S.REVIEW_EMPTY : `${d.latitude}, ${d.longitude}`,
          },
          { label: S.IMAGE, value: d.image === null ? S.REVIEW_EMPTY : d.image.name },
          { label: S.DESCRIPTION, value: v(d.description) },
        ],
      },
      {
        step: 'contact',
        rows: [
          { label: S.CONTACT_NAME, value: v(c.contactName) },
          { label: S.DESIGNATION, value: v(c.designation) },
          { label: S.MOBILE, value: mobile(c.mobile) },
          { label: S.ALT_MOBILE, value: mobile(c.alternateMobile) },
          { label: S.EMAIL, value: v(c.email) },
          { label: S.ALT_EMAIL, value: v(c.alternateEmail) },
          { label: S.LANDLINE, value: v(c.landline) },
          { label: S.EMERGENCY_NAME, value: v(c.emergencyName) },
          { label: S.EMERGENCY_MOBILE, value: mobile(c.emergencyMobile) },
          { label: S.CONTACT_NOTES, value: v(c.notes) },
        ],
      },
      {
        step: 'storage',
        rows: [
          { label: S.STORAGE_TYPE, value: s.storageType === '' ? S.REVIEW_EMPTY : S.STORAGE_TYPES[s.storageType] },
          { label: S.CAPACITY, value: capacity(s.capacity, s.capacityUnit) },
          { label: S.LOCATIONS, value: v(s.locationCount) },
          {
            label: S.TEMPERATURE,
            value: s.temperatureControlled
              ? `${S.range(s.minTemperature, s.maxTemperature, S.CELSIUS)}\n${capacity(s.temperatureCapacity, s.temperatureUnit)}`
              : S.NO,
          },
          {
            label: S.HUMIDITY,
            value: s.humidityMonitored
              ? `${S.range(s.minHumidity, s.maxHumidity, S.PERCENT_SIGN)}\n${capacity(s.humidityCapacity, s.humidityUnit)}`
              : S.NO,
          },
          { label: S.SPECIAL_HANDLING, value: v(s.specialHandling) },
        ],
      },
      {
        step: 'operations',
        rows: [
          {
            label: S.OPERATING_DAYS,
            value: o.days.length === 0 ? S.REVIEW_EMPTY : DAY_KEYS.filter((day) => o.days.includes(day)).map((day) => S.DAYS[day]).join(', '),
          },
          { label: S.SCHEDULE, value: S.hours(o.openingTime, o.closingTime) },
          { label: S.RECEIVING_HOURS, value: o.receivingEnabled ? S.hours(o.receivingStart, o.receivingEnd) : S.NO },
          { label: S.QUALITY, value: yesNo(o.qualityCheckArea) },
          {
            label: S.HOLIDAYS,
            value: o.holidays.length === 0 ? S.NO_HOLIDAYS : o.holidays.map((h) => S.holidayValue(h.date, h.reason)).join('\n'),
          },
          { label: S.OPS_NOTES, value: v(o.notes) },
        ],
      },
    ];
  }
}
