/**
 * Reserve & Allocation → Set Channel Split → Adjust by Produce (`/allocations/split/produce`,
 * optional `?warehouseId=` carried from Set Channel Split). Super Admin only
 * (`allocation.channel_percentage.set`, the `x-permission` of the config endpoints).
 *
 * Rows: ACTIVE batches from `GET /admin/batches?status=ACTIVE[&warehouseId=]`
 * (`inventory.batch.view`), grouped by crop + grade and summed in integer grams. Each row's split
 * is `GET /admin/allocation-config?cropId=&grade=[&warehouseId=]` (BR-166): when the resolver
 * falls back past the crop level (`cropId` null) the row is on the Default Split, otherwise it has
 * an override. Override Split opens the per-produce editor.
 *
 * SPEC GAPS (shown honestly, not mocked):
 * - No endpoint removes a produce override, so "Set Default Split" is disabled with an explanation.
 * - No crop image URL exists on `Batch` or `CropMaster`; the thumbnail is a placeholder.
 * - There is no produce list endpoint; batches are read page by page up to MAX_PAGES.
 * - The design's Channel Split columns omit Online; Online is shown here because a split without
 *   it does not add up to 100.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EMPTY, forkJoin, of } from 'rxjs';
import { catchError, expand, map, reduce } from 'rxjs/operators';
import {
  DISPLAY_CHANNELS,
  aggregateProduce,
  formatTonnes,
  isDefaultSplit,
  matchesProduce,
  sortProduce,
  splitFromConfig,
  type ChannelSplit,
  type ProduceRow,
  type ProduceSort,
} from './allocation-split.logic';
import { ALLOCATION_STRINGS as S } from './allocation.strings';
import { ALLOCATION_STYLES } from './allocation.styles';
import { AdminInventoryService, type BatchSummary, type ListBatchesResponse } from './inventory.service';

/** Batch pages read (100 rows each); a cap on a list read, not a business threshold. */
const MAX_PAGES = 20;

interface ProduceView extends ProduceRow {
  split: ChannelSplit | null;
  isDefault: boolean | null;
}

@Component({
  selector: 'tohfa-allocation-produce',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ALLOCATION_STYLES,
    `
      .search-row { display: flex; gap: var(--space-10); }
      .search { position: relative; flex: 1; }
      .search .material-symbols-outlined {
        position: absolute; left: var(--space-12); top: 50%; transform: translateY(-50%);
        color: var(--tohfa-muted); font-size: var(--icon-input);
      }
      .search input { padding-left: var(--space-32); }
      .filters { display: flex; gap: var(--space-10); max-width: 50%; }
      .list-head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-12); }
      .count { font-size: var(--fs-card); font-weight: var(--fw-bold); }
      .sort { display: flex; align-items: center; gap: var(--space-8); font-size: var(--fs-dense); font-weight: var(--fw-semi); }
      .sort select { width: auto; }
      th.group { text-align: center; }
      th.sub { font-size: var(--fs-badge-s); text-align: center; }
      td.pct-cell { text-align: center; }
      .produce { display: inline-flex; align-items: center; gap: var(--space-10); font-weight: var(--fw-bold); }
      .thumb {
        width: var(--tohfa-min-touch-target); height: var(--tohfa-min-touch-target);
        border: var(--border-card); border-radius: var(--r-sm); background: var(--tohfa-page);
        display: inline-flex; align-items: center; justify-content: center; color: var(--tohfa-muted);
      }
      .actions { display: flex; flex-direction: column; gap: var(--space-4); white-space: nowrap; }
      .actions .pct { width: 100%; }
      .actions .btn { width: 100%; }
    `,
  ],
  template: `
    <div class="page">
      <a class="back" routerLink="/allocations/split">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_SPLIT }}
      </a>

      <header class="page-head">
        <span class="head-chip"><span class="material-symbols-outlined" aria-hidden="true">tune</span></span>
        <div class="page-head-text">
          <h1 class="title">{{ S.PRODUCE_TITLE }}</h1>
          <p class="subtitle">{{ S.PRODUCE_SUBTITLE }}</p>
        </div>
      </header>

      <div class="search-row">
        <label class="search">
          <span class="visually-hidden">{{ S.SEARCH_LABEL }}</span>
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input type="search" [placeholder]="S.SEARCH_PLACEHOLDER" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        </label>
        <button
          type="button"
          class="icon-btn"
          [class.active]="showFilters()"
          [attr.aria-expanded]="showFilters()"
          [attr.aria-label]="S.FILTERS"
          [attr.title]="S.FILTERS"
          (click)="showFilters.set(!showFilters())"
        >
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        </button>
      </div>
      <div *ngIf="showFilters()" class="filters">
        <select [attr.aria-label]="S.COL_GRADE" [ngModel]="gradeFilter()" (ngModelChange)="gradeFilter.set($event)">
          <option [ngValue]="''">{{ S.ALL_GRADES }}</option>
          <option *ngFor="let g of grades()" [ngValue]="g">{{ S.grade(g) }}</option>
        </select>
      </div>

      <div class="list-head">
        <span class="count">{{ S.TYPES(visible().length) }}</span>
        <label class="sort">
          {{ S.SORT_BY }}
          <select [ngModel]="sort()" (ngModelChange)="sort.set($event)">
            <option *ngFor="let s of sorts" [ngValue]="s">{{ S.sort(s) }}</option>
          </select>
        </label>
      </div>

      <div class="table-card">
        <table>
          <thead>
            <tr>
              <th scope="col" rowspan="2">{{ S.COL_NO }}</th>
              <th scope="col" rowspan="2">{{ S.COL_PRODUCE }}</th>
              <th scope="col" rowspan="2">{{ S.COL_STOCK_MT }}</th>
              <th scope="col" rowspan="2">{{ S.COL_GRADE }}</th>
              <th scope="colgroup" class="group" [attr.colspan]="channels.length">{{ S.COL_CHANNEL_SPLIT }}</th>
              <th scope="col" rowspan="2" class="group">{{ S.COL_ACTION }}</th>
            </tr>
            <tr>
              <th scope="col" class="sub" *ngFor="let c of channels">{{ S.channel(c.key) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of visible(); let i = index">
              <td class="strong">{{ i + 1 }}</td>
              <td>
                <span class="produce">
                  <span class="thumb" aria-hidden="true"><span class="material-symbols-outlined icon">nutrition</span></span>
                  {{ S.PRODUCE_NAME(row.cropName, row.grade) }}
                </span>
              </td>
              <td class="strong">{{ tonnes(row.stockGrams) }}</td>
              <td>{{ S.grade(row.grade) }}</td>
              <td *ngFor="let c of channels" class="pct-cell strong" [class.muted]="c.apiChannel === null">
                {{ row.split ? S.percent(row.split[c.key]) : S.NO_SPLIT }}
              </td>
              <td>
                <div class="actions">
                  <span *ngIf="row.isDefault !== null" class="pct" [class.warn]="!row.isDefault">
                    {{ row.isDefault ? S.DEFAULT_SPLIT : S.OVERRIDDEN }}
                  </span>
                  <button type="button" class="btn btn-cancel" disabled [attr.title]="S.SET_DEFAULT_GAP">{{ S.SET_DEFAULT_SPLIT }}</button>
                  <a
                    class="btn btn-primary"
                    [routerLink]="['/allocations/split/produce', row.cropId, 'override']"
                    [queryParams]="overrideParams(row)"
                  >{{ S.OVERRIDE_SPLIT }}</a>
                </div>
              </td>
            </tr>
            <tr *ngIf="visible().length === 0">
              <td [attr.colspan]="channels.length + 5" class="empty">{{ loadFailed() ? S.LOAD_FAILED : S.NO_PRODUCE }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p *ngIf="partial()" class="hint">{{ S.PARTIAL_LIST }}</p>
      <p class="hint">{{ S.SET_DEFAULT_GAP }}</p>
    </div>
  `,
})
export class AllocationProduceComponent implements OnInit {
  private readonly inventory = inject(AdminInventoryService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly channels = DISPLAY_CHANNELS;
  readonly sorts: readonly ProduceSort[] = ['NAME', 'STOCK_DESC', 'GRADE'];

  readonly query = signal('');
  readonly gradeFilter = signal('');
  readonly sort = signal<ProduceSort>('NAME');
  readonly showFilters = signal(false);
  readonly loadFailed = signal(false);
  readonly partial = signal(false);

  private readonly warehouseId = signal<string | null>(null);
  private readonly rows = signal<ProduceView[]>([]);

  readonly grades = computed(() => [...new Set(this.rows().map((r) => r.grade))].sort());
  readonly visible = computed(() => {
    const q = this.query();
    const g = this.gradeFilter();
    const filtered = this.rows().filter((r) => (!g || r.grade === g) && matchesProduce(r, q, S.grade));
    return sortProduce(filtered, this.sort());
  });

  ngOnInit(): void {
    this.warehouseId.set(this.route.snapshot.queryParamMap.get('warehouseId'));
    const warehouseId = this.warehouseId() ?? undefined;
    let pages = 0;

    this.inventory
      .listBatches({ status: 'ACTIVE', warehouseId, limit: 100 })
      .pipe(
        expand((res: ListBatchesResponse) => {
          pages += 1;
          if (!res.page.hasMore || !res.page.nextCursor) return EMPTY;
          if (pages >= MAX_PAGES) {
            this.partial.set(true);
            return EMPTY;
          }
          return this.inventory.listBatches({ status: 'ACTIVE', warehouseId, limit: 100, cursor: res.page.nextCursor });
        }),
        reduce<ListBatchesResponse, BatchSummary[]>((acc, res) => acc.concat(res.items), []),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (batches) => this.loadSplits(aggregateProduce(batches)),
        error: () => this.loadFailed.set(true),
      });
  }

  private loadSplits(produce: ProduceRow[]): void {
    this.rows.set(produce.map((p) => ({ ...p, split: null, isDefault: null })));
    if (produce.length === 0) return;
    forkJoin(
      produce.map((p) =>
        this.inventory.getAllocationConfig({ warehouseId: this.warehouseId(), cropId: p.cropId, grade: p.grade }).pipe(
          map((cfg): ProduceView => ({ ...p, split: splitFromConfig(cfg), isDefault: isDefaultSplit(cfg) })),
          catchError(() => of<ProduceView>({ ...p, split: null, isDefault: null })),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.rows.set(rows));
  }

  tonnes(grams: number): string {
    return formatTonnes(grams);
  }

  overrideParams(row: ProduceRow): Record<string, string> {
    const params: Record<string, string> = { grade: row.grade };
    const w = this.warehouseId();
    if (w) params['warehouseId'] = w;
    return params;
  }
}
