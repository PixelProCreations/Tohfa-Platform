/**
 * Reserve & Allocation → Adjust by Produce → Override the Split
 * (`/allocations/split/produce/:cropId/override?grade=&warehouseId=`). Super Admin only
 * (`allocation.channel_percentage.set`). Layout follows the approved "Override the Split" design.
 *
 * The warehouse select drives everything below it. For the chosen warehouse ('' = all
 * warehouses) the screen reads, from docs/openapi.yaml endpoints only:
 * - Stock: `GET /admin/batches?cropId=&grade=&status=ACTIVE[&warehouseId=]`, summed in grams.
 * - Default split: `GET /admin/allocation-config[?warehouseId=]` — the split the produce falls
 *   back to without an override.
 * - Before: `GET /admin/allocation-config?cropId=&grade=[&warehouseId=]`; shown only when it
 *   resolved at crop level (an existing override, BR-166), otherwise "—".
 * Save: one `PATCH /admin/allocation-config` with `cropId` + `grade` + that `warehouseId`, only
 * when the six percentages total exactly 100 (BR-12b) and HORECA / B2B stay 0 (BR-13a).
 *
 * SPEC GAP: `AllocationConfigUpdate` has no batch dimension, so an override applies to the produce
 * and grade, never to one batch.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, of, type Subscription } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import {
  DISPLAY_CHANNELS,
  aggregateProduce,
  buildConfigUpdate,
  emptySplit,
  previousOverride,
  splitFromConfig,
  splitSummary,
  splitTotal,
  splitsEqual,
  todayIsoIst,
  validateSplit,
  type ChannelSplit,
  type DisplayChannel,
} from './allocation-split.logic';
import { ALLOCATION_STRINGS as S } from './allocation.strings';
import { ALLOCATION_STYLES } from './allocation.styles';
import { formatKg } from './inventory-dashboard.logic';
import { AdminInventoryService, type Warehouse } from './inventory.service';

/** '' in the select = the all-warehouse override. */
const ALL = '';

@Component({
  selector: 'tohfa-allocation-override',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ALLOCATION_STYLES,
    `
      .head-chip.solid { background: var(--tohfa-amber); color: var(--tohfa-surface); }
      .summary { display: grid; grid-template-columns: 1fr 1fr 2fr 1fr; gap: var(--space-14); padding: var(--space-12) var(--space-16); }
      .cell { display: flex; align-items: center; gap: var(--space-10); min-width: 0; }
      .cell-chip {
        width: var(--space-32); height: var(--space-32); flex-shrink: 0; border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint); color: var(--tohfa-amber);
        display: inline-flex; align-items: center; justify-content: center;
      }
      .cell-chip .material-symbols-outlined { font-size: var(--icon-btn); }
      .cell-label { font-size: var(--fs-badge); color: var(--tohfa-slate); }
      .cell-value { font-size: var(--fs-cell); font-weight: var(--fw-xbold); }
      .field-label { display: block; margin-bottom: var(--space-7); font-size: var(--fs-dense); font-weight: var(--fw-bold); }
      .warehouse { max-width: calc(50% - var(--space-12)); margin-bottom: var(--space-18); }
      .inputs {
        display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: repeat(3, auto);
        grid-auto-flow: column; gap: var(--space-16) var(--space-24);
      }
      .total {
        display: flex; justify-content: space-between; align-items: center;
        margin-top: var(--space-18); padding: var(--space-12) var(--space-14);
        border-radius: var(--r-sm); background: var(--ok-bg); color: var(--ok);
        font-size: var(--fs-cell); font-weight: var(--fw-bold);
      }
      .total-pill {
        padding: var(--space-4) var(--space-10); border-radius: var(--r-badge-sm);
        background: var(--ok); color: var(--tohfa-surface); font-size: var(--fs-badge); font-weight: var(--fw-bold);
      }
      .total.bad { background: var(--err-bg); color: var(--err); }
      .total.bad .total-pill { background: var(--err); }
      .info { display: flex; align-items: center; gap: var(--space-6); margin: var(--space-10) 0 0; font-size: var(--fs-cap); color: var(--tohfa-slate); }
      .info .material-symbols-outlined { font-size: var(--icon-row-action); }
      .actions { display: flex; justify-content: flex-end; gap: var(--space-10); margin-top: var(--space-16); }
      .actions .btn { padding: 0 var(--space-18); }
      .btn-reset { background: var(--tohfa-surface); color: var(--tohfa-ink); border: var(--border-card); }
      .btn-reset:hover:not(:disabled) { background: var(--tohfa-page); }
      @media (max-width: 1000px) {
        .summary { grid-template-columns: 1fr 1fr; }
        .warehouse { max-width: none; }
      }
    `,
  ],
  template: `
    <div class="page">
      <header class="page-head">
        <a class="back-tile" routerLink="/allocations/split/produce" aria-label="Back to Adjust by Produce" title="Back to Adjust by Produce">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip solid"><span class="material-symbols-outlined" aria-hidden="true">layers</span></span>
        <div class="page-head-text">
          <h1 class="title">{{ S.OVERRIDE_TITLE }}</h1>
        </div>
      </header>

      <section class="card summary">
        <div class="cell">
          <span class="cell-chip"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
          <div>
            <div class="cell-label">{{ S.PRODUCE }}</div>
            <div class="cell-value">{{ produceLabel() }}</div>
          </div>
        </div>
        <div class="cell">
          <span class="cell-chip"><span class="material-symbols-outlined" aria-hidden="true">inventory_2</span></span>
          <div>
            <div class="cell-label">{{ S.STOCK }}</div>
            <div class="cell-value">{{ stockText() }}</div>
          </div>
        </div>
        <div class="cell">
          <span class="cell-chip"><span class="material-symbols-outlined" aria-hidden="true">layers</span></span>
          <div>
            <div class="cell-label">{{ S.DEFAULT_SPLIT_LABEL }}</div>
            <div class="cell-value">{{ defaultText() }}</div>
          </div>
        </div>
        <div class="cell">
          <span class="cell-chip"><span class="material-symbols-outlined" aria-hidden="true">history</span></span>
          <div>
            <div class="cell-label">{{ S.BEFORE }}</div>
            <div class="cell-value">{{ beforeText() }}</div>
          </div>
        </div>
      </section>

      <form class="card" (ngSubmit)="save()">
        <div class="warehouse">
          <label class="field-label" for="ov-warehouse">
            {{ S.SELECT_WAREHOUSE }} <span class="req" [attr.aria-label]="S.REQUIRED">*</span>
          </label>
          <select id="ov-warehouse" name="warehouse" [ngModel]="warehouseId()" (ngModelChange)="selectWarehouse($event)">
            <option [ngValue]="all">{{ S.DEFAULT_WAREHOUSE }}</option>
            <option *ngFor="let w of warehouses()" [ngValue]="w.id">{{ w.name }}</option>
          </select>
        </div>

        <div class="inputs">
          <div *ngFor="let c of channels">
            <label class="field-label" [attr.for]="'ov-' + c.key">{{ S.PERCENT_LABEL(c.key) }}</label>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              [id]="'ov-' + c.key"
              [name]="c.key"
              [disabled]="c.apiChannel === null"
              [attr.title]="c.apiChannel === null ? S.DEFERRED_HINT : null"
              [ngModel]="draft()[c.key]"
              (ngModelChange)="setPercent(c.key, $event)"
            />
          </div>
        </div>

        <div class="total" [class.bad]="!validation().valid" aria-live="polite">
          <span>{{ S.TOTAL }}</span>
          <span class="total-pill">{{ S.percent(total()) }}</span>
        </div>
        <p class="info">
          <span class="material-symbols-outlined" aria-hidden="true">info</span>{{ S.MUST_TOTAL_100 }}
        </p>
        <p *ngIf="validation().reason as r" class="error-text" role="alert">{{ S.invalid(r) }}</p>
        <p *ngIf="loadFailed()" class="error-text" role="alert">{{ S.LOAD_CONFIG_FAILED }}</p>
        <p *ngIf="saveError()" class="error-text" role="alert">{{ S.SAVE_FAILED }}</p>
        <p *ngIf="saved()" class="ok-text" role="status">{{ S.OVERRIDE_SAVED }}</p>

        <div class="actions">
          <button type="button" class="btn btn-reset" (click)="reset()" [disabled]="saving()">{{ S.RESET }}</button>
          <button type="submit" class="btn btn-primary" [disabled]="!canSave()">
            {{ saving() ? S.SAVING : S.SAVE_OVERRIDE }}
          </button>
        </div>
      </form>
    </div>
  `,
})
export class AllocationOverrideComponent implements OnInit {
  private readonly inventory = inject(AdminInventoryService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly channels = DISPLAY_CHANNELS;
  readonly all = ALL;

  private cropId = '';
  private grade = '';
  private load?: Subscription;

  readonly warehouses = signal<Warehouse[]>([]);
  readonly warehouseId = signal<string>(ALL);
  private readonly cropName = signal<string | null>(null);
  private readonly stockGrams = signal<number | null>(null);
  private readonly defaultSplit = signal<ChannelSplit | null>(null);
  private readonly before = signal<ChannelSplit | null>(null);
  /** What Reset returns to: the override when one exists, else the default. */
  private readonly baseline = signal<ChannelSplit | null>(null);
  readonly draft = signal<ChannelSplit>(emptySplit());
  readonly saving = signal(false);
  readonly saved = signal(false);
  readonly saveError = signal(false);
  readonly loadFailed = signal(false);

  readonly total = computed(() => splitTotal(this.draft()));
  readonly validation = computed(() => validateSplit(this.draft()));
  readonly produceLabel = computed(() => S.PRODUCE_LABEL(this.cropName() ?? S.NO_SPLIT, this.grade));
  readonly stockText = computed(() => {
    const g = this.stockGrams();
    return g === null ? S.NO_SPLIT : S.kg(formatKg(g));
  });
  readonly defaultText = computed(() => {
    const d = this.defaultSplit();
    return d ? splitSummary(d, S.channel) : S.NO_SPLIT;
  });
  readonly beforeText = computed(() => {
    const b = this.before();
    return b ? splitSummary(b, S.channel) : S.NO_SPLIT;
  });
  readonly canSave = computed(() => {
    const b = this.before();
    return !this.saving() && this.validation().valid && (b === null || !splitsEqual(b, this.draft()));
  });

  ngOnInit(): void {
    const p = this.route.snapshot;
    this.cropId = p.paramMap.get('cropId') ?? '';
    this.grade = p.queryParamMap.get('grade') ?? '';
    this.warehouseId.set(p.queryParamMap.get('warehouseId') ?? ALL);

    this.inventory
      .listWarehouses()
      .pipe(catchError(() => of({ items: [] as Warehouse[] })), takeUntilDestroyed(this.destroyRef))
      .subscribe((r) => this.warehouses.set(r.items));

    this.loadForWarehouse();
  }

  selectWarehouse(id: string): void {
    this.warehouseId.set(id);
    this.saved.set(false);
    this.saveError.set(false);
    this.loadForWarehouse();
  }

  private loadForWarehouse(): void {
    this.load?.unsubscribe();
    const warehouseId = this.warehouseId() || null;
    this.loadFailed.set(false);
    this.load = forkJoin({
      batches: this.inventory
        .listBatches({ cropId: this.cropId, grade: this.grade, status: 'ACTIVE', warehouseId: warehouseId ?? undefined, limit: 100 })
        .pipe(
          map((r) => r.items),
          catchError(() => of(null)),
        ),
      def: this.inventory.getAllocationConfig({ warehouseId }).pipe(catchError(() => of(null))),
      produce: this.inventory
        .getAllocationConfig({ warehouseId, cropId: this.cropId, grade: this.grade })
        .pipe(catchError(() => of(null))),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ batches, def, produce }) => {
        const row = batches ? aggregateProduce(batches).find((r) => r.grade === this.grade) : undefined;
        if (row) this.cropName.set(row.cropName);
        this.stockGrams.set(batches ? (row?.stockGrams ?? 0) : null);

        const defaultSplit = def ? splitFromConfig(def) : null;
        const before = previousOverride(produce);
        this.defaultSplit.set(defaultSplit);
        this.before.set(before);
        this.baseline.set(before ?? defaultSplit);
        this.draft.set({ ...(before ?? defaultSplit ?? emptySplit()) });
        this.loadFailed.set(def === null || produce === null);
      });
  }

  setPercent(channel: DisplayChannel, value: number | string | null): void {
    const n = value === null || value === '' ? 0 : Number(value);
    this.draft.update((d) => ({ ...d, [channel]: n }));
    this.saved.set(false);
  }

  reset(): void {
    this.draft.set({ ...(this.baseline() ?? emptySplit()) });
    this.saveError.set(false);
    this.saved.set(false);
  }

  save(): void {
    if (!this.canSave()) return;
    const body = buildConfigUpdate(this.draft(), {
      effectiveFrom: todayIsoIst(new Date()),
      warehouseId: this.warehouseId() || null,
      cropId: this.cropId,
      grade: this.grade,
    });
    if (!body) return; // BR-12b / BR-13a: an invalid split is never sent.
    this.saving.set(true);
    this.saveError.set(false);
    this.inventory
      .updateAllocationConfig(body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (cfg) => {
          const split = splitFromConfig(cfg);
          this.before.set(split);
          this.baseline.set(split);
          this.draft.set({ ...split });
          this.saving.set(false);
          this.saved.set(true);
        },
        error: () => {
          this.saving.set(false);
          this.saveError.set(true);
        },
      });
  }
}
