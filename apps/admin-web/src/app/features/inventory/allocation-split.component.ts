/**
 * Reserve & Allocation → Set Channel Split (`/allocations/split`), opened from the edit pencil on
 * the Stock Allocation tab. Super Admin only (`allocation.channel_percentage.set`, BR-12).
 *
 * Flow: pick a warehouse (or the default for all warehouses), choose the six percentages, Apply
 * stages them into the Warehouse Allocation table, Confirm & Update saves every staged split (and
 * the form's own unapplied change) with `PATCH /admin/allocation-config`, one call per warehouse,
 * each with its own Idempotency-Key. Nothing is sent unless every split sums to exactly 100
 * (BR-12b); the server refuses the same with 422 ALLOCATION_SUM_INVALID.
 *
 * Reads: `GET /admin/allocation-config` (default + `?warehouseId=`; BR-148, BR-166), warehouses
 * from `GET /warehouses`, the Total Stock banner from `GET /admin/inventory/overview`
 * (`inventory.batch.view`; "—" when unreadable).
 *
 * HORECA and B2B are displayed (the design has them) but locked at 0: `AllocationChannel` has no
 * such buckets and BR-13 defers them.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { CHANNEL_ICONS } from './allocation-dashboard.component';
import {
  DISPLAY_CHANNELS,
  buildConfigUpdate,
  emptySplit,
  percentOptions,
  splitFromConfig,
  splitSegments,
  splitTotal,
  splitsEqual,
  todayIsoIst,
  validateSplit,
  type AllocationConfigUpdateBody,
  type ChannelSplit,
  type DisplayChannel,
} from './allocation-split.logic';
import { ALLOCATION_STRINGS as S } from './allocation.strings';
import { ALLOCATION_STYLES } from './allocation.styles';
import { formatKg, sumKg } from './inventory-dashboard.logic';
import { AdminInventoryService, type Warehouse } from './inventory.service';

/** Map key for the default (all-warehouse) split. */
const DEFAULT_KEY = '';

@Component({
  selector: 'tohfa-allocation-split',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ALLOCATION_STYLES,
    `
      .total-stock { font-size: var(--fs-card); font-weight: var(--fw-xbold); color: var(--tohfa-brown); }
      .grid { display: grid; grid-template-columns: 1.15fr 1fr; gap: var(--space-14); align-items: start; }
      .side { display: flex; flex-direction: column; gap: var(--space-14); }
      .total-row { display: flex; justify-content: space-between; align-items: center; }
      .total-row .label { font-size: var(--fs-card); font-weight: var(--fw-bold); }
      .apply { margin-top: var(--space-12); }
      .pending { margin-left: var(--space-6); }
      th.wh-total { white-space: normal; }
      @media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
    `,
  ],
  template: `
    <div class="page">
      <header class="page-head">
        <a
          class="back-tile"
          [routerLink]="fromDashboard() ? '/dashboard' : '/inventory/stock'"
          [queryParams]="fromDashboard() ? null : { tab: 'allocation' }"
          [attr.aria-label]="fromDashboard() ? 'Back to Dashboard' : S.BACK_TO_ALLOCATION"
          [attr.title]="fromDashboard() ? 'Back to Dashboard' : S.BACK_TO_ALLOCATION"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip"><span class="material-symbols-outlined" aria-hidden="true">layers</span></span>
        <div class="page-head-text">
          <h1 class="title">{{ S.SPLIT_TITLE }}</h1>
        </div>
      </header>

      <section class="card" aria-labelledby="total-stock">
        <div class="bar-head">
          <span class="total-stock" id="total-stock">{{ totalStockText() }}</span>
          <span class="meta meta-hint">
            {{ S.CHANNEL_WISE }}
            <span class="material-symbols-outlined icon" aria-hidden="true" [attr.title]="S.CHANNEL_WISE_HINT">info</span>
          </span>
        </div>
        <div class="split-bar" role="img" [attr.aria-label]="S.CHANNEL_WISE">
          <span *ngFor="let seg of segments()" class="seg" [ngClass]="'ch-' + seg.key" [style.width.%]="seg.percent"></span>
        </div>
      </section>

      <div class="grid">
        <form class="card" (ngSubmit)="apply()">
          <div class="form-row">
            <label class="form-label" for="split-warehouse">
              <span class="material-symbols-outlined" aria-hidden="true">home</span>
              {{ S.WAREHOUSE }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span>
            </label>
            <select id="split-warehouse" name="warehouse" [ngModel]="selectedId()" (ngModelChange)="selectWarehouse($event)">
              <option [ngValue]="defaultKey">{{ S.DEFAULT_WAREHOUSE }}</option>
              <option *ngFor="let w of warehouses()" [ngValue]="w.id">{{ w.name }}</option>
            </select>
          </div>

          <div *ngFor="let c of channels" class="form-row" [ngClass]="'ch-' + c.key">
            <label class="form-label" [attr.for]="'split-' + c.key">
              <span class="material-symbols-outlined" aria-hidden="true">{{ icons[c.key] }}</span>
              {{ S.PERCENT_LABEL(c.key) }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span>
            </label>
            <div>
              <select
                [id]="'split-' + c.key"
                [name]="c.key"
                [disabled]="c.apiChannel === null"
                [attr.title]="c.apiChannel === null ? S.DEFERRED_HINT : null"
                [ngModel]="draft()[c.key]"
                (ngModelChange)="setPercent(c.key, $event)"
              >
                <option *ngFor="let p of options(c.key)" [ngValue]="p">{{ p }}</option>
              </select>
            </div>
          </div>
          <p class="hint">{{ S.DEFERRED_HINT }}</p>

          <button type="submit" class="btn btn-primary btn-block apply" [disabled]="!draftValidation().valid">
            {{ S.APPLY }}
          </button>
          <p *ngIf="draftValidation().reason as r" class="error-text" role="alert">{{ S.invalid(r) }}</p>
        </form>

        <div class="side">
          <section class="card total-row" aria-live="polite">
            <span class="label">{{ S.TOTAL }}</span>
            <span class="pct" [class.bad]="!draftValidation().valid">{{ S.percent(draftTotal()) }}</span>
          </section>
          <section class="card">
            <h2 class="card-title">{{ S.ADJUST_BY_PRODUCE_OPTIONAL }}</h2>
            <a
              class="btn btn-outline btn-block"
              routerLink="/allocations/split/produce"
              [queryParams]="selectedId() ? { warehouseId: selectedId() } : {}"
            >
              {{ S.ADJUST_BY_PRODUCE }}
            </a>
          </section>
        </div>
      </div>

      <h2 class="section-title" id="wh-alloc">{{ S.WAREHOUSE_ALLOCATION }}</h2>
      <div class="table-card" role="region" aria-labelledby="wh-alloc">
        <table>
          <thead>
            <tr>
              <th scope="col" class="wh-total">{{ S.COL_WAREHOUSE_TOTAL }}</th>
              <th scope="col" *ngFor="let c of channels">{{ S.channel(c.key) }}</th>
              <th scope="col">{{ S.TOTAL }}</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of tableRows()">
              <td>
                <span class="wh-cell">
                  <span class="material-symbols-outlined" aria-hidden="true">home</span>{{ row.name }}
                </span>
                <span *ngIf="row.pending" class="pct warn pending">{{ S.PENDING }}</span>
              </td>
              <td *ngFor="let c of channels" class="strong">
                <span *ngIf="row.split; else dash" [class.muted]="c.apiChannel === null">{{ S.percent(row.split[c.key]) }}</span>
                <ng-template #dash><span class="muted">{{ S.NO_SPLIT }}</span></ng-template>
              </td>
              <td>
                <span *ngIf="row.split; else dash2" class="pct" [class.bad]="!row.valid">{{ S.percent(row.total) }}</span>
                <ng-template #dash2><span class="muted">{{ S.NO_SPLIT }}</span></ng-template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p *ngIf="loadFailed()" class="error-text" role="alert">{{ S.LOAD_CONFIG_FAILED }}</p>
      <p *ngIf="saveError()" class="error-text" role="alert">{{ S.SAVE_FAILED }}</p>
      <p *ngIf="saved()" class="ok-text" role="status">{{ S.SAVED }}</p>

      <div class="footer">
        <button type="button" class="btn btn-cancel" (click)="reset()" [disabled]="saving()">{{ S.RESET }}</button>
        <button type="button" class="btn btn-primary" (click)="confirm()" [disabled]="!canConfirm()">
          {{ saving() ? S.SAVING : S.CONFIRM_UPDATE }}
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
        </button>
      </div>
    </div>
  `,
})
export class AllocationSplitComponent implements OnInit {
  private readonly inventory = inject(AdminInventoryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);

  readonly fromDashboard = signal(false);

  readonly S = S;
  readonly channels = DISPLAY_CHANNELS;
  readonly icons = CHANNEL_ICONS;
  readonly defaultKey = DEFAULT_KEY;

  readonly warehouses = signal<Warehouse[]>([]);
  private readonly totalStockGrams = signal<number | null>(null);
  /** Splits as last read from (or saved to) the server, keyed by warehouse id ('' = default). */
  private readonly loadedSplits = signal<ReadonlyMap<string, ChannelSplit>>(new Map());
  /** Applied but not yet confirmed. */
  private readonly staged = signal<ReadonlyMap<string, ChannelSplit>>(new Map());

  readonly selectedId = signal<string>(DEFAULT_KEY);
  readonly draft = signal<ChannelSplit>(emptySplit());
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly saveError = signal(false);
  readonly loadFailed = signal(false);

  readonly draftTotal = computed(() => splitTotal(this.draft()));
  readonly draftValidation = computed(() => validateSplit(this.draft()));
  readonly segments = computed(() => splitSegments(this.draft()));

  readonly totalStockText = computed(() => {
    const g = this.totalStockGrams();
    return g === null ? S.TOTAL_STOCK_UNKNOWN : S.TOTAL_STOCK(formatKg(g));
  });

  readonly tableRows = computed(() =>
    this.warehouses().map((w) => {
      const pending = this.staged().get(w.id);
      const split = pending ?? this.loadedSplits().get(w.id) ?? null;
      return {
        name: w.name,
        split,
        pending: pending !== undefined,
        total: split ? splitTotal(split) : 0,
        valid: split ? validateSplit(split).valid : false,
      };
    }),
  );

  /** Everything Confirm would save: staged splits plus the form's own unapplied change. */
  private readonly toSave = computed<ReadonlyMap<string, ChannelSplit>>(() => {
    const out = new Map(this.staged());
    const id = this.selectedId();
    const loaded = this.loadedSplits().get(id);
    if (!loaded || !splitsEqual(loaded, this.draft())) out.set(id, this.draft());
    return out;
  });

  readonly canConfirm = computed(() => {
    if (this.saving()) return false;
    const entries = [...this.toSave().values()];
    return entries.length > 0 && entries.every((s) => validateSplit(s).valid);
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.fromDashboard.set(params.get('from') === 'dashboard');
      });

    this.inventory
      .getOverview()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((o) => this.totalStockGrams.set(o ? sumKg(o.warehouses.map((w) => w.availableQtyKg)) : null));

    this.inventory
      .listWarehouses()
      .pipe(
        map((r) => r.items),
        catchError(() => of<Warehouse[]>([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((items) => {
        this.warehouses.set(items);
        this.loadSplits(items);
      });
  }

  private loadSplits(warehouses: Warehouse[], resetDraft = true): void {
    const reads = [DEFAULT_KEY, ...warehouses.map((w) => w.id)].map((id) =>
      this.inventory.getAllocationConfig(id ? { warehouseId: id } : {}).pipe(
        map((cfg) => [id, splitFromConfig(cfg)] as const),
        catchError(() => of(null)),
      ),
    );
    forkJoin(reads)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pairs) => {
        const m = new Map<string, ChannelSplit>();
        for (const p of pairs) if (p) m.set(p[0], p[1]);
        this.loadFailed.set(!m.has(DEFAULT_KEY));
        this.loadedSplits.set(m);
        if (resetDraft) this.draft.set({ ...(m.get(this.selectedId()) ?? emptySplit()) });
      });
  }

  options(channel: DisplayChannel): number[] {
    return percentOptions(this.draft()[channel]);
  }

  selectWarehouse(id: string): void {
    this.selectedId.set(id);
    this.draft.set({ ...(this.staged().get(id) ?? this.loadedSplits().get(id) ?? emptySplit()) });
    this.saved.set(false);
  }

  setPercent(channel: DisplayChannel, value: number): void {
    this.draft.update((d) => ({ ...d, [channel]: Number(value) }));
    this.saved.set(false);
  }

  apply(): void {
    if (!this.draftValidation().valid) return;
    const id = this.selectedId();
    const next = new Map(this.staged());
    next.set(id, { ...this.draft() });
    this.staged.set(next);
  }

  reset(): void {
    this.staged.set(new Map());
    this.draft.set({ ...(this.loadedSplits().get(this.selectedId()) ?? emptySplit()) });
    this.saveError.set(false);
    this.saved.set(false);
  }

  confirm(): void {
    if (!this.canConfirm()) return;
    const effectiveFrom = todayIsoIst(new Date());
    const bodies: [string, AllocationConfigUpdateBody][] = [];
    for (const [id, split] of this.toSave()) {
      const body = buildConfigUpdate(split, { effectiveFrom, warehouseId: id || null });
      if (!body) return; // canConfirm already guarantees validity; never send an invalid body.
      bodies.push([id, body]);
    }
    this.saving.set(true);
    this.saveError.set(false);
    this.saved.set(false);
    forkJoin(
      bodies.map(([id, body]) =>
        this.inventory.updateAllocationConfig(body).pipe(map((cfg) => [id, splitFromConfig(cfg)] as const)),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (pairs) => {
          const loaded = new Map(this.loadedSplits());
          for (const [id, split] of pairs) loaded.set(id, split);
          this.loadedSplits.set(loaded);
          this.staged.set(new Map());
          this.draft.set({ ...(loaded.get(this.selectedId()) ?? emptySplit()) });
          this.saving.set(false);
          this.saved.set(true);
        },
        error: () => {
          // Some calls may have succeeded; re-read so the table shows what the server holds.
          this.saving.set(false);
          this.saveError.set(true);
          this.loadSplits(this.warehouses(), false);
        },
      });
  }
}
