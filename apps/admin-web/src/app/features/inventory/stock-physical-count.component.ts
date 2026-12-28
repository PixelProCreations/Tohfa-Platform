/**
 * Physical Count (design 28, mobile M3S11): record what is on the shelf for one batch
 * (`POST /admin/stock-verifications`, BR-107), guarded by `inventory.stock_verification.perform`.
 *
 * `?batchId=` names the batch; without it the screen offers the ACTIVE batches, narrowed by
 * `?warehouseId=`, `?cropId=` and `?grade=`. Only the count and optional notes are sent: the server
 * snapshots the system quantity and derives the variance, so none is guessed here. A recorded count
 * opens its Variance Review, where the adjustment is raised.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { parseKgToGrams } from './inventory-dashboard.logic';
import { kgText } from './stock-tabs.format';
import type { BatchDto } from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';
import { COUNT_NOTES_MAX, buildCountBody, createAttemptKeys, recordCountError } from './stock-verification.logic';
import { StockVerificationService } from './stock-verification.service';

const COUNT_SLOT = 'count';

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
      .cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-16); align-items: start; }
      .kv { display: flex; flex-direction: column; gap: var(--space-4); }
      .kv-row {
        display: flex; align-items: center; justify-content: space-between; gap: var(--space-8);
        padding: var(--space-6) 0; font-size: var(--fs-cap);
      }
      .kv-row .k { display: inline-flex; align-items: center; gap: var(--space-6); color: var(--tohfa-slate); font-weight: var(--fw-semi); }
      .kv-row .k .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }
      .kv-row .v { font-weight: var(--fw-bold); text-align: right; }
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
      textarea.tohfa-input { resize: vertical; }
      .picker { display: flex; flex-direction: column; gap: var(--space-10); }
      .footer-actions {
        position: sticky; bottom: 0; display: flex; justify-content: flex-end; gap: var(--space-12);
        padding: var(--space-14) 0; background: var(--tohfa-page); border-top: var(--border-divider);
      }
      @media (max-width: 1000px) { .cols { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <form class="page" (ngSubmit)="submit()">
      <header class="page-head">
        <a routerLink="/inventory/stock" [queryParams]="{ tab: 'verify' }" class="back-tile" [attr.aria-label]="S.BACK_TO_COUNTS" [attr.title]="S.BACK_TO_COUNTS">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">fact_check</span></span>
        <h1 class="title">{{ S.COUNT_TITLE }}</h1>
      </header>

      <p class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="actionError() as message">{{ message }}</p>

      <div class="cols">
        <section class="card">
          <div class="card-head">
            <h2 class="card-title grow"><span class="material-symbols-outlined" aria-hidden="true">stacks</span>{{ S.DETAILS_TITLE }}</h2>
            <button type="button" class="tohfa-btn btn-plain" *ngIf="batch() && !saving()" (click)="changeBatch()">{{ S.CHANGE_BATCH }}</button>
          </div>

          <p class="state" role="status" *ngIf="loading() && options().length === 0">{{ S.LOADING }}</p>
          <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="loadError() as message">
            <span class="grow">{{ message }}</span>
            <button type="button" class="tohfa-btn btn-plain" (click)="retryLoad()">{{ S.RETRY }}</button>
          </div>

          <div class="picker" *ngIf="batch() === null && presetId() === ''">
            <label class="field-label" for="pc-batch">{{ S.BATCH_TO_COUNT }}</label>
            <select id="pc-batch" name="batch" class="tohfa-input control" [ngModel]="''" (ngModelChange)="pick($event)" [disabled]="options().length === 0">
              <option value="">{{ !loading() && loadError() === null && options().length === 0 ? S.NO_BATCHES : S.CHOOSE_BATCH }}</option>
              <option *ngFor="let b of options()" [value]="b.id">{{ S.batchOption(S.crop(b.cropName ?? null), b.grade, b.batchCode) }}</option>
            </select>
            <button type="button" class="tohfa-btn btn-outline" *ngIf="nextCursor() !== null" [disabled]="loading()" (click)="loadOptions()">
              {{ loading() ? S.LOADING : S.MORE_BATCHES }}
            </button>
          </div>

          <ng-container *ngIf="batch() as b">
            <div class="kv">
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.WAREHOUSE }}</span><span class="v">{{ warehouseNames().get(b.warehouseId) ?? S.NONE }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.PRODUCT }}</span><span class="v">{{ S.crop(b.cropName ?? null) }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">star</span>{{ S.GRADE }}</span><span class="v">{{ S.grade(b.grade) }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">sell</span>{{ S.BATCH }}</span><span class="v">{{ b.batchCode }}</span></div>
              <div class="kv-row"><span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ S.STORAGE_LOCATION }}</span><span class="v">{{ b.storageLocation || S.NONE }}</span></div>
            </div>
            <div class="sys-bar">
              <span class="k"><span class="material-symbols-outlined icon" aria-hidden="true">inventory</span>{{ S.SYSTEM_QUANTITY }}</span>
              <span class="v">{{ systemQty() }}</span>
            </div>
          </ng-container>
        </section>

        <section class="card">
          <div class="card-head"><h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">hourglass_top</span>{{ S.PHYSICAL_COUNT_TITLE }}</h2></div>
          <label class="field-label" for="pc-qty">{{ S.PHYSICAL_COUNT_LABEL }}</label>
          <div class="qty-input" [class.invalid]="draftError() !== null">
            <input id="pc-qty" name="counted" type="text" inputmode="decimal" autocomplete="off" [disabled]="saving()"
              [ngModel]="countText()" (ngModelChange)="countText.set($event)"
              [attr.aria-invalid]="draftError() !== null" aria-describedby="pc-error pc-note" />
            <span class="unit">{{ S.KG_UNIT }}</span>
          </div>
          <p id="pc-note" class="tohfa-banner tohfa-banner-info note">{{ S.COUNT_NOTE }}</p>
          <label class="field-label" for="pc-notes">{{ S.NOTES_LABEL }}</label>
          <textarea id="pc-notes" name="notes" class="tohfa-input" rows="3" [maxlength]="notesMax" [placeholder]="S.NOTES_PLACEHOLDER" [disabled]="saving()"
            [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea>
          <p id="pc-error" class="tohfa-banner tohfa-banner-danger note" role="alert" *ngIf="draftError() as message">{{ message }}</p>
        </section>
      </div>

      <div class="footer-actions">
        <a class="tohfa-btn btn-plain" routerLink="/inventory/stock" [queryParams]="{ tab: 'verify' }">{{ S.CANCEL }}</a>
        <button *ngIf="canCount" type="submit" class="tohfa-btn tohfa-btn-primary" [disabled]="saving()">{{ saving() ? S.RECORDING : S.RECORD_COUNT }}</button>
      </div>
    </form>
  `,
})
export class StockPhysicalCountComponent implements OnInit {
  private readonly stock = inject(StockTabsService);
  private readonly api = inject(StockVerificationService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly keys = createAttemptKeys(() => crypto.randomUUID());
  private readonly query = this.route.snapshot.queryParamMap;

  readonly S = S;
  readonly notesMax = COUNT_NOTES_MAX;
  // UI gating only; the route guard and the API check the same code.
  readonly canCount = this.rbac.can('inventory.stock_verification.perform');

  readonly warehouseNames = signal<ReadonlyMap<string, string>>(new Map());
  /** The batch named in the URL; cleared by "Choose another batch". */
  readonly presetId = signal(this.query.get('batchId') ?? '');
  readonly batch = signal<BatchDto | null>(null);
  readonly options = signal<readonly BatchDto[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);

  readonly countText = signal('');
  readonly notes = signal('');
  readonly submitted = signal(false);
  readonly saving = signal(false);
  readonly actionError = signal<string | null>(null);

  readonly systemQty = computed(() => kgText(parseKgToGrams(this.batch()?.qtyAvailableKg)));
  private readonly draft = computed(() =>
    buildCountBody({ batchId: this.batch()?.id ?? '', countedText: this.countText(), notes: this.notes() }),
  );
  readonly draftError = computed(() => {
    const d = this.draft();
    return this.submitted() && !d.ok ? S.countError(d.error) : null;
  });

  ngOnInit(): void {
    this.stock
      .listWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((list) => this.warehouseNames.set(new Map(list.map((w) => [w.id, w.name]))));
    this.retryLoad();
  }

  retryLoad(): void {
    if (this.presetId() === '') this.loadOptions();
    else this.loadPreset(this.presetId());
  }

  private loadPreset(id: string): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.api
      .getBatch(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (batch) => {
          this.batch.set(batch);
          this.loading.set(false);
        },
        error: (err: unknown) => this.failLoad(err),
      });
  }

  /** The next page of ACTIVE batches (the first one when none is loaded). */
  loadOptions(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.loadError.set(null);
    this.stock
      .listBatches(
        {
          status: 'ACTIVE',
          warehouseId: this.query.get('warehouseId') ?? undefined,
          cropId: this.query.get('cropId') ?? undefined,
          grade: this.query.get('grade') ?? undefined,
        },
        this.nextCursor() ?? undefined,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.options.update((o) => [...o, ...p.items]);
          this.nextCursor.set(p.page.hasMore ? p.page.nextCursor : null);
          this.loading.set(false);
        },
        error: (err: unknown) => this.failLoad(err),
      });
  }

  private failLoad(err: unknown): void {
    this.loadError.set(errorMessage(err));
    this.loading.set(false);
  }

  pick(id: string): void {
    this.batch.set(this.options().find((b) => b.id === id) ?? null);
  }

  changeBatch(): void {
    this.batch.set(null);
    this.presetId.set('');
    if (this.options().length === 0) this.loadOptions();
  }

  submit(): void {
    this.submitted.set(true);
    const draft = this.draft();
    if (!draft.ok || this.saving() || !this.canCount) return;
    this.saving.set(true);
    this.actionError.set(null);
    this.api
      .record(draft.body, this.keys.keyFor(COUNT_SLOT, draft.body))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (count) => {
          this.keys.reset(COUNT_SLOT);
          void this.router.navigate(['/inventory/stock'], { queryParams: { tab: 'verify', verificationId: count.id } });
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.actionError.set(recordCountError(err).message);
        },
      });
  }
}
