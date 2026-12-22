/**
 * Inventory → Stock Physical Count & Adjustment (design 28), opened from the Verify tab
 * (`/inventory/stock/count?warehouseId=&productId=`), guarded by
 * `inventory.stock_verification.perform` like the Verify tab.
 *
 * The counted quantity re-computes the variance live in integer grams (BR-107: counted - system);
 * a non-zero variance is what becomes a stock adjustment that someone other than the raiser
 * approves (BR-107 step 3, BR-37). Evidence photos have EXIF stripped server-side (BR-164); here a
 * picked file is only listed locally.
 *
 * DATA IS MOCK, served by StockTabsService: nothing is recorded or submitted, no API calls.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { formatKg, parseKgToGrams } from './inventory-dashboard.logic';
import {
  adjustmentDirection,
  formatDateTime,
  parseCountInput,
  toggleChecklist,
  varianceGrams,
  type StockWarehouse,
  type VerifyProduct,
} from './stock-tabs.logic';
import type { AdjustmentReason, CountChecklistItem, CountSession } from './stock-tabs.mock';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const REASONS: readonly AdjustmentReason[] = ['COUNTING_ERROR', 'DAMAGED', 'SPOILED', 'THEFT_LOSS', 'DATA_ENTRY'];

@Component({
  selector: 'tohfa-stock-physical-count',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      .page { padding: 0 0 var(--space-24); display: flex; flex-direction: column; gap: var(--space-16); }
      .page-head { display: flex; align-items: center; gap: var(--space-12); }
      .back-tile {
        display: inline-flex; align-items: center; justify-content: center;
        width: 36px; height: 36px; flex: none;
        border: var(--border-card); border-radius: 10px;
        background: var(--tohfa-surface); color: var(--tohfa-ink); text-decoration: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber); color: var(--tohfa-brown);
      }
      .back-tile .material-symbols-outlined { font-size: var(--icon-btn); }
      .head-chip {
        width: var(--tohfa-min-touch-target); height: var(--tohfa-min-touch-target); flex: none;
        display: inline-flex; align-items: center; justify-content: center;
        border-radius: var(--r-md); background: var(--tohfa-amber-tint); color: var(--err);
      }
      .head-chip .icon { font-size: var(--icon-nav); }
      .title { margin: 0; font-size: var(--fs-title); font-weight: var(--fw-xbold); line-height: 1.2; }
      .subtitle { margin: var(--space-4) 0 0; font-size: var(--fs-dense); color: var(--info); }
      .row3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-16); }
      .row2 { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: var(--space-16); }
      .card-title .material-symbols-outlined { color: var(--tohfa-brown); }

      /* Details */
      .details { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-12); }
      .kv { display: flex; flex-direction: column; gap: var(--space-4); }
      .kv-row {
        display: flex; align-items: center; justify-content: space-between; gap: var(--space-8);
        padding: var(--space-6) 0; font-size: var(--fs-cap);
      }
      .kv-row .k { display: inline-flex; align-items: center; gap: var(--space-6); color: var(--tohfa-slate); font-weight: var(--fw-semi); }
      .kv-row .k .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }
      .kv-row .v { font-weight: var(--fw-bold); text-align: right; }
      .photo {
        min-width: var(--tohfa-min-touch-target); align-self: start;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-4);
        padding: var(--space-14) var(--space-10);
        background: var(--tohfa-page); border: var(--border-card); border-radius: var(--r-md);
        font-size: var(--fs-cap); color: var(--tohfa-slate); text-align: center;
      }
      .photo .icon { color: var(--tohfa-muted); }
      .photo .link { text-decoration: underline; font-size: var(--fs-badge); }
      .sys-bar {
        display: flex; align-items: center; justify-content: space-between; gap: var(--space-8);
        margin-top: var(--space-14); padding: var(--space-14);
        background: var(--tohfa-amber-tint); border-radius: var(--r-md);
        font-weight: var(--fw-bold);
      }
      .sys-bar .k { display: inline-flex; align-items: center; gap: var(--space-6); color: var(--tohfa-brown); font-size: var(--fs-cap); }
      .sys-bar .v { font-size: var(--fs-card); font-weight: var(--fw-xbold); }

      /* Physical count */
      .field-label { display: block; margin: 0 0 var(--space-8); font-size: var(--fs-cap); font-weight: var(--fw-bold); }
      .qty-input {
        display: flex; align-items: center; gap: var(--space-8);
        min-height: var(--tohfa-min-touch-target); padding: 0 var(--space-12);
        border: 1px solid var(--tohfa-border); border-radius: var(--tohfa-radius-input); background: var(--tohfa-surface);
      }
      .qty-input:focus-within { border-color: var(--tohfa-amber); box-shadow: var(--tohfa-focus-ring); }
      .qty-input.invalid { border-color: var(--err); }
      .qty-input input {
        flex: 1; min-width: 0; border: none; outline: none; background: transparent;
        font-family: var(--font); font-size: var(--fs-card); font-weight: var(--fw-xbold); color: var(--tohfa-ink);
      }
      .qty-input .unit { font-size: var(--fs-cap); font-weight: var(--fw-bold); color: var(--tohfa-slate); }
      .note { margin: var(--space-12) 0; }
      .note .icon { font-size: var(--icon-row-action); }
      .checklist { list-style: none; margin: 0; padding: 0; }
      .checklist li { border-top: var(--border-divider); }
      .checklist li:first-child { border-top: none; }
      .checklist label {
        display: flex; align-items: center; gap: var(--space-10);
        padding: var(--space-8) 0; font-size: var(--fs-cap); font-weight: var(--fw-semi); cursor: pointer;
      }
      .sub-title { margin: var(--space-4) 0 var(--space-6); font-size: var(--fs-cap); font-weight: var(--fw-bold); }

      /* Variance review */
      .compare { display: grid; grid-template-columns: 1fr auto 1fr 1fr; align-items: center; gap: var(--space-8); margin-bottom: var(--space-14); }
      .box {
        display: flex; flex-direction: column; align-items: center; gap: var(--space-4);
        padding: var(--space-10) var(--space-6); border: var(--border-card); border-radius: var(--r-md);
        font-weight: var(--fw-xbold); font-size: var(--fs-cell);
      }
      .box small { font-size: var(--fs-badge-s); font-weight: var(--fw-bold); color: var(--tohfa-slate); letter-spacing: 0.3px; }
      .box.neg { background: var(--err-bg); border-color: var(--err-bd); color: var(--err); }
      .box.neg small { color: var(--err); }
      .box.pos { background: var(--ok-bg); border-color: var(--ok-bd); color: var(--ok); }
      .box.pos small { color: var(--ok); }
      .arrow { color: var(--tohfa-slate); font-size: var(--icon-row-action); }
      .stack { display: flex; flex-direction: column; gap: var(--space-12); }
      textarea.tohfa-input { resize: vertical; font-size: var(--fs-cap); font-weight: var(--fw-semi); }
      .evidence { display: flex; flex-wrap: wrap; gap: var(--space-8); }
      .tile {
        width: var(--tohfa-min-touch-target); min-height: var(--tohfa-min-touch-target);
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-4);
        padding: var(--space-6); border: var(--border-card); border-radius: var(--r-sm);
        background: var(--tohfa-page); font-size: var(--fs-badge-s); color: var(--tohfa-slate); text-align: center;
        overflow: hidden; word-break: break-word;
      }
      .tile.add {
        cursor: pointer; background: var(--tohfa-surface); color: var(--tohfa-amber);
        border: 1px dashed var(--tohfa-amber); font-weight: var(--fw-bold);
      }
      .tile.add:focus-within { box-shadow: var(--tohfa-focus-ring); }
      .tile .icon { font-size: var(--icon-row-action); }

      /* Adjustment request */
      .req-row {
        display: flex; align-items: center; justify-content: space-between; gap: var(--space-12);
        padding: var(--space-10) 0; border-top: var(--border-divider); font-size: var(--fs-cap);
      }
      .req-row:first-of-type { border-top: none; }
      .req-row .k { display: inline-flex; align-items: center; gap: var(--space-6); color: var(--tohfa-slate); font-weight: var(--fw-semi); flex: none; }
      .req-row .k .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }
      .req-row .v { font-weight: var(--fw-bold); text-align: right; }
      .req-row .v.inline { display: inline-flex; align-items: center; gap: var(--space-8); }
      .files { margin: var(--space-6) 0 0; padding-left: var(--space-18); font-size: var(--fs-cap); }

      /* Approval */
      .approval { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-14); }
      .timeline { list-style: none; margin: 0; padding: 0; }
      .timeline li { display: grid; grid-template-columns: auto 1fr; gap: var(--space-10); padding-bottom: var(--space-14); position: relative; }
      .dot {
        width: var(--space-18); height: var(--space-18); border-radius: var(--r-circle);
        display: inline-flex; align-items: center; justify-content: center;
        background: var(--ok); color: var(--tohfa-surface);
      }
      .dot .icon { font-size: var(--fs-cap); }
      .dot.pending { background: var(--tohfa-neutral-chip-alt); }
      .step { font-size: var(--fs-cap); font-weight: var(--fw-xbold); }
      .step.pending { color: var(--tohfa-slate); }
      .step-at { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); font-weight: var(--fw-semi); }
      .info { padding: var(--space-12); background: var(--tohfa-amber-tint); border: 1px solid var(--tohfa-amber-border); border-radius: var(--r-md); }
      .info h3 { margin: 0 0 var(--space-8); font-size: var(--fs-cap); font-weight: var(--fw-xbold); color: var(--tohfa-brown); }
      .info .kv-row { padding: var(--space-4) 0; }

      .footer-actions { display: flex; justify-content: flex-end; gap: var(--space-12); }

      @media (max-width: 1200px) {
        .row3, .row2 { grid-template-columns: 1fr; }
      }
    `,
  ],
  template: `
    <div class="page">
      <header class="page-head">
        <a routerLink="/inventory/stock" [queryParams]="{ tab: 'verify' }" class="back-tile" aria-label="Back to Stock Verification" title="Back to Stock Verification">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">fact_check</span></span>
        <h1 class="title">{{ S.COUNT_TITLE }}</h1>
      </header>

      <div class="row3">
        <!-- Product & Stock Details -->
        <section class="card">
          <div class="card-head"><h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">stacks</span>{{ S.DETAILS_TITLE }}</h2></div>
          <div class="details">
            <div class="kv">
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.WAREHOUSE }}</span><span class="v">{{ warehouseName() }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.PRODUCT }}</span><span class="v">{{ product()?.cropName ?? S.NONE }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">star</span>{{ S.GRADE }}</span><span class="v">{{ product() ? S.grade(product()!.grade) : S.NONE }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">sell</span>{{ S.BATCH }}</span><span class="v">{{ product()?.batchCode ?? S.NONE }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ S.STORAGE_LOCATION }}</span><span class="v">{{ product()?.storageLocation ?? S.NONE }}</span></div>
            </div>
            <div class="photo" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
              <span>{{ product()?.cropName }}</span>
              <span class="link">{{ S.BROWSE_FILES }}</span>
            </div>
          </div>
          <div class="sys-bar">
            <span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">inventory</span>{{ S.SYSTEM_QUANTITY }}</span>
            <span class="v">{{ kg(systemGrams()) }}</span>
          </div>
        </section>

        <!-- Physical Count -->
        <section class="card">
          <div class="card-head"><h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">hourglass_top</span>{{ S.PHYSICAL_COUNT_TITLE }}</h2></div>
          <label class="field-label" for="pc-qty">{{ S.PHYSICAL_COUNT_LABEL }}</label>
          <div class="qty-input" [class.invalid]="countedGrams() === null">
            <input id="pc-qty" type="text" inputmode="decimal" autocomplete="off" [ngModel]="countText()" (ngModelChange)="countText.set($event)"
              [attr.aria-invalid]="countedGrams() === null" aria-describedby="pc-note" />
            <span class="unit">{{ S.KG_UNIT }}</span>
          </div>
          <p id="pc-note" class="tohfa-banner note" [ngClass]="noteClass()" role="status">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ noteIcon() }}</span>{{ noteText() }}
          </p>
          <h3 class="sub-title">{{ S.CHECKLIST_TITLE }}</h3>
          <ul class="checklist">
            <li *ngFor="let c of checklist()">
              <label><input type="checkbox" class="tohfa-checkbox" [checked]="c.checked" (change)="toggle(c.id)" />{{ S.checklist(c.id) }}</label>
            </li>
          </ul>
        </section>

        <!-- Variance Review -->
        <section class="card">
          <div class="card-head"><h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">balance</span>{{ S.VARIANCE_REVIEW }}</h2></div>
          <div class="compare">
            <div class="box">{{ kg(systemGrams()) }}<small>{{ S.SYSTEM }}</small></div>
            <span class="material-symbols-outlined arrow" aria-hidden="true">arrow_forward</span>
            <div class="box">{{ kg(countedGrams()) }}<small>{{ S.PHYSICAL }}</small></div>
            <div class="box" [class.neg]="(variance() ?? 0) < 0" [class.pos]="(variance() ?? 0) > 0">{{ signed(variance()) }}<small>{{ S.VARIANCE }}</small></div>
          </div>
          <div class="stack">
            <div>
              <label class="field-label" for="pc-reason">{{ S.REASON }}</label>
              <select id="pc-reason" class="tohfa-input" [ngModel]="reason()" (ngModelChange)="setReason($event)">
                <option *ngFor="let r of reasons" [value]="r">{{ S.reason(r) }}</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="pc-notes">{{ S.NOTES }}</label>
              <textarea id="pc-notes" class="tohfa-input" rows="3" [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea>
            </div>
            <div>
              <span class="field-label">{{ S.evidenceCount(evidence().length) }}</span>
              <div class="evidence">
                <span class="tile" *ngFor="let e of evidence()">
                  <span class="material-symbols-outlined icon" aria-hidden="true">image</span>{{ e }}
                </span>
                <label class="tile add">
                  <span class="material-symbols-outlined icon" aria-hidden="true">upload</span>{{ S.ADD_MORE }}
                  <input class="visually-hidden" type="file" accept="image/*" multiple [attr.aria-label]="S.ADD_EVIDENCE_LABEL" (change)="addEvidence($event)" />
                </label>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="row2">
        <!-- Adjustment Request -->
        <section class="card">
          <div class="card-head"><h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">description</span>{{ S.ADJUSTMENT_REQUEST }}</h2></div>
          <div class="req-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">tag</span>{{ S.REQUEST_ID }}</span><span class="v">{{ session()?.requestCode ?? S.NONE }}</span></div>
          <div class="req-row">
            <span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">swap_vert</span>{{ S.ADJUSTMENT_TYPE }}</span>
            <span class="v">
              <span *ngIf="direction() as d; else noAdj" class="pill" [ngClass]="d === 'ADJUSTMENT_DOWN' ? 'err' : 'ok'">
                <span class="material-symbols-outlined icon" aria-hidden="true">{{ d === 'ADJUSTMENT_DOWN' ? 'arrow_downward' : 'arrow_upward' }}</span>{{ d }} · {{ signed(variance()) }}
              </span>
              <ng-template #noAdj><span class="pill">{{ S.NO_ADJUSTMENT }}</span></ng-template>
            </span>
          </div>
          <div class="req-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">help</span>{{ S.REASON }}</span><span class="v">{{ S.reason(reason()) }}</span></div>
          <div class="req-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">notes</span>{{ S.NOTES }}</span><span class="v">{{ notes() || S.NONE }}</span></div>
          <div class="req-row">
            <span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">photo_library</span>{{ S.EVIDENCE }}</span>
            <span class="v inline">
              <span class="pill ok"><span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.filesAttached(evidence().length) }}</span>
              <button type="button" class="tohfa-btn btn-plain" [attr.aria-expanded]="filesOpen()" (click)="filesOpen.set(!filesOpen())">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ filesOpen() ? S.HIDE_FILES : S.VIEW_FILES }}
              </button>
            </span>
          </div>
          <ul class="files" *ngIf="filesOpen()"><li *ngFor="let e of evidence()">{{ e }}</li></ul>
        </section>

        <!-- Approval Status -->
        <section class="card">
          <div class="card-head">
            <h2 class="card-title grow"><span class="material-symbols-outlined" aria-hidden="true">schedule</span>{{ S.APPROVAL_STATUS }}</h2>
            <span class="pill" [ngClass]="approvalTone()">{{ S.approval(session()?.approvalStatus ?? 'PENDING') }}</span>
          </div>
          <div class="approval">
            <ol class="timeline">
              <li *ngFor="let t of session()?.timeline ?? []">
                <span class="dot" [class.pending]="t.at === null">
                  <span *ngIf="t.at !== null" class="material-symbols-outlined icon" aria-hidden="true">check</span>
                </span>
                <span>
                  <span class="step" [class.pending]="t.at === null">{{ S.timeline(t.step) }}</span>
                  <span class="step-at">{{ t.at === null ? S.PENDING : when(t.at) }}</span>
                </span>
              </li>
            </ol>
            <div class="info">
              <h3>{{ S.APPROVAL_INFO }}</h3>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ S.APPROVED_BY }}</span><span class="v">{{ session()?.approvedBy ?? S.NOT_ASSIGNED }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ S.APPROVED_AT }}</span><span class="v">{{ session()?.approvedAt ? when(session()!.approvedAt!) : S.NONE }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">chat</span>{{ S.COMMENTS }}</span><span class="v">{{ session()?.comments ?? S.NONE }}</span></div>
            </div>
          </div>
        </section>
      </div>

      <div class="footer-actions">
        <a class="tohfa-btn btn-plain" routerLink="/inventory/stock">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_STOCK }}
        </a>
        <a class="tohfa-btn btn-plain" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger' }">
          <span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span>{{ S.VIEW_LEDGER_HISTORY }}
        </a>
        <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="approvalModalOpen.set(true)">
          <span class="material-symbols-outlined icon" aria-hidden="true">check</span>Approval
        </button>
      </div>

      <div class="tohfa-dialog-scrim" *ngIf="approvalModalOpen()" (click)="approvalModalOpen.set(false)">
        <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px;">
            <h3 style="margin: 0; font-size: 16px; font-weight: 800;">Stock Adjustment Approval</h3>
            <button type="button" class="tohfa-btn tohfa-btn-secondary" style="min-height: 32px; padding: 0 10px;" (click)="approvalModalOpen.set(false)">Close</button>
          </div>
          <p style="margin: 0 0 14px; font-size: 13px; color: var(--tohfa-slate);">
            Adjustment request {{ session()?.requestCode ?? 'ADJ-000128' }} is queued for dual-control review in Approvals Inbox.
          </p>
          <div style="display: flex; justify-content: flex-end; gap: 10px;">
            <a routerLink="/approvals" class="tohfa-btn tohfa-btn-primary" (click)="approvalModalOpen.set(false)">Open Approvals Inbox</a>
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="approvalModalOpen.set(false)">Done</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class StockPhysicalCountComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly reasons = REASONS;

  readonly warehouses = signal<readonly StockWarehouse[]>([]);
  readonly product = signal<VerifyProduct | null>(null);
  readonly session = signal<CountSession | null>(null);
  readonly countText = signal('');
  readonly checklist = signal<readonly CountChecklistItem[]>([]);
  readonly reason = signal<AdjustmentReason>('COUNTING_ERROR');
  readonly notes = signal('');
  readonly evidence = signal<readonly string[]>([]);
  readonly filesOpen = signal(false);
  readonly approvalModalOpen = signal(false);

  readonly warehouseName = computed(() => {
    const id = this.product()?.warehouseId;
    return this.warehouses().find((w) => w.id === id)?.name ?? S.NONE;
  });
  readonly systemGrams = computed(() => parseKgToGrams(this.product()?.systemQtyKg));
  readonly countedGrams = computed(() => parseCountInput(this.countText()));
  readonly variance = computed(() => {
    const counted = this.countedGrams();
    const system = this.systemGrams();
    return counted === null || system === null ? null : varianceGrams(counted, system);
  });
  readonly direction = computed(() => {
    const v = this.variance();
    return v === null ? null : adjustmentDirection(v);
  });
  readonly noteClass = computed(() => {
    const v = this.variance();
    if (this.countedGrams() === null) return 'tohfa-banner-danger';
    return v === 0 ? 'tohfa-banner-success' : 'tohfa-banner-warning';
  });
  readonly noteIcon = computed(() => (this.variance() === 0 ? 'check_circle' : 'warning'));
  readonly noteText = computed(() => {
    const v = this.variance();
    const counted = this.countedGrams();
    const system = this.systemGrams();
    if (counted === null) return S.INVALID_COUNT;
    if (v === 0 || system === null) return S.NO_VARIANCE;
    return S.varianceDetected(formatKg(system), formatKg(counted));
  });
  readonly approvalTone = computed(() => {
    const s = this.session()?.approvalStatus;
    return s === 'APPROVED' ? 'ok' : s === 'REJECTED' ? 'err' : 'warn';
  });

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    forkJoin({
      warehouses: this.service.listWarehouses(),
      products: this.service.listVerifyProducts(),
      session: this.service.getCountSession(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((d) => {
        const wanted = q.get('productId') ?? d.session.productId;
        const warehouseId = q.get('warehouseId');
        const product =
          d.products.find((p) => p.id === wanted) ??
          d.products.find((p) => warehouseId === null || p.warehouseId === warehouseId) ??
          null;
        this.warehouses.set(d.warehouses);
        this.product.set(product);
        this.session.set(d.session);
        // The mock session is the Tomato count; another product starts a fresh count at its system figure.
        const own = product !== null && product.id === d.session.productId;
        this.countText.set(own ? d.session.countedQtyKg : (product?.systemQtyKg ?? ''));
        this.checklist.set(own ? d.session.checklist : d.session.checklist.map((c) => ({ ...c, checked: false })));
        this.reason.set(d.session.reason);
        this.notes.set(own ? d.session.notes : '');
        this.evidence.set(own ? d.session.evidence : []);
      });
  }

  toggle(id: CountChecklistItem['id']): void {
    this.checklist.update((items) => toggleChecklist(items, id));
  }

  setReason(value: string): void {
    this.reason.set(REASONS.find((r) => r === value) ?? 'COUNTING_ERROR');
  }

  /** Lists the picked files locally only; uploading (with EXIF stripping, BR-164) is not wired. */
  addEvidence(event: Event): void {
    const input = event.target as HTMLInputElement;
    const names = Array.from(input.files ?? []).map((f) => f.name);
    if (names.length > 0) this.evidence.update((e) => [...e, ...names]);
    input.value = '';
  }

  kg(grams: number | null): string {
    return grams === null ? S.NONE : S.kg(formatKg(grams));
  }

  signed(grams: number | null): string {
    if (grams === null) return S.NONE;
    return S.signedKg(formatKg(Math.abs(grams)), grams < 0 ? 'minus' : grams > 0 ? 'plus' : 'none');
  }

  when(iso: string): string {
    return formatDateTime(iso);
  }
}
