/**
 * Farmers Management → Farmer Details → Soil tab (SA-M3-S03). Renders only the tab panel body;
 * the page header and tab pills belong to farmer-detail.component.ts.
 *
 * Read from GET /v1/admin/farmers/{id}/soil-tests (see farmer-soil.service.ts), exactly as the Super
 * Admin mobile app does: every plot with its latest test (BR-248) and a signed lab-report link. The
 * classification labels are the server's (BR-40). The API has no soil-health score, texture or
 * recommendations, so those show a dash / the empty state rather than an invented value.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  computed,
  inject,
  signal,
  type OnChanges,
  type SimpleChanges,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column } from '../../shared/data-table/data-table.component';
import { FARMER_SOIL_TAB_STRINGS as S } from './farmer-soil-tab.strings';
import { SOIL_VIEW_PERMISSION, type FarmerSoilView, type SoilLabelView, type SoilTestView } from './farmer-soil.logic';
import { FarmerSoilService } from './farmer-soil.service';
import type { AdminFarmerDetail } from './farmers.service';

/** Geometry of the (empty) score ring, in SVG user units (viewBox 0 0 100 100). */
const RING_RADIUS = 42;

/** "2025-02-12" → "12 Feb 2025" (UTC, so the day never shifts with the viewer's timezone). */
function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

@Component({
  selector: 'tohfa-farmer-soil-tab',
  standalone: true,
  imports: [CommonModule, DataTableComponent, DataTableCellDirective],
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
      .muted {
        color: var(--tohfa-muted);
      }
      .error {
        margin: 0;
      }
      .ok {
        color: var(--ok);
      }
      .warn {
        color: var(--warn);
      }
      .err {
        color: var(--err);
      }
      .stat-ok .stat-chip {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .nutrient.tone-err {
        border-color: var(--err-bd);
        background: var(--err-bg);
      }
      .nutrient.tone-warn {
        border-color: var(--warn-bd);
        background: var(--warn-bg);
      }
      .nutrient-label,
      .kv-label {
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
      }
      .kv-label {
        margin-left: var(--space-6);
      }
      .recs {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .rec {
        display: flex;
        gap: var(--space-10);
        padding: var(--space-10) var(--space-12);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
      }
      .rec.tone-ok {
        border-color: var(--ok-bd);
        background: var(--ok-bg);
      }
      .rec.tone-warn {
        border-color: var(--warn-bd);
        background: var(--warn-bg);
      }
      .rec-title {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .rec-body {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Summary tiles ---------- */
      .stats {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-14);
      }
      .stat {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        padding: var(--space-16) var(--space-18);
      }
      .stat-chip {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .stat-val {
        font-size: var(--fs-title-login);
        font-weight: var(--fw-bold);
        line-height: 1.2;
      }
      .stat-label {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .stat.stat-good {
        background: var(--tohfa-ok-tint, #eef7f0);
        border-color: var(--tohfa-ok-border, #c7e3ce);
      }
      .stat.stat-good .stat-chip {
        background: #ffffff;
        color: var(--ok, #16794f);
      }
      .stat.stat-good .stat-val,
      .stat.stat-good .stat-label {
        color: var(--ok, #16794f);
      }

      /* ---------- Grid & cards ---------- */
      .row {
        display: grid;
        gap: var(--space-14);
        align-items: stretch;
      }
      .row-overview {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
      }
      .row-history {
        grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
      }
      .card-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin-bottom: var(--space-14);
      }
      .card-title {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .card-title .icon {
        font-size: var(--icon-nav);
        color: var(--tohfa-brown);
      }
      .card-sub {
        font-size: var(--fs-cap);
        font-weight: var(--fw-medium);
        color: var(--tohfa-muted);
      }

      /* ---------- Soil Health Overview ---------- */
      .overview {
        display: flex;
        align-items: center;
        gap: var(--space-24);
      }
      .ring {
        position: relative;
        flex: none;
        width: 112px;
        height: 112px;
      }
      .ring svg {
        display: block;
        width: 100%;
        height: 100%;
        transform: rotate(-90deg);
      }
      .ring-track {
        fill: none;
        stroke: var(--tohfa-divider);
      }
      .ring-arc {
        fill: none;
        stroke: var(--ok);
        stroke-linecap: round;
      }
      .ring-center {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-4);
        text-align: center;
      }
      .ring-score {
        font-size: var(--fs-title-login);
        font-weight: var(--fw-bold);
        line-height: 1;
      }
      .ring-score small {
        font-size: var(--fs-cap);
        font-weight: var(--fw-medium);
        color: var(--tohfa-muted);
      }
      .ring-label {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .ring-badge {
        display: inline-flex;
        align-items: center;
        padding: 1px 8px;
        border-radius: 999px;
        background: var(--tohfa-ok-tint, #eef7f0);
        color: var(--ok, #16794f);
        font-size: 10px;
        font-weight: var(--fw-bold);
        line-height: 1.4;
      }
      .ok-text {
        color: var(--ok, #16794f);
      }
      .kv {
        flex: 1 1 auto;
        min-width: 0;
        margin: 0;
      }
      .kv-row {
        display: flex;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-7) 0;
        font-size: var(--fs-cell);
      }
      .kv-row dt {
        color: var(--tohfa-slate);
      }
      .kv-row dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
      }

      /* ---------- Nutrient tiles ---------- */
      .nutrients {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-10);
      }
      .nutrient {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-4);
        padding: var(--space-14) var(--space-10);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
        text-align: center;
      }
      .nutrient-symbol {
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
        color: var(--tohfa-slate);
      }
      .nutrient-name {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .nutrient-val {
        margin-top: var(--space-6);
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .nutrient-status {
        margin-top: var(--space-2);
        font-size: 11px;
        font-weight: var(--fw-bold);
      }
      .nutrient.tone-ok {
        background: #edf7f1;
        border-color: #d0ebd9;
      }
      .nutrient.tone-ok .nutrient-symbol,
      .nutrient.tone-ok .nutrient-status {
        color: var(--ok, #16794f);
      }
      .nutrient.tone-low {
        background: #fdf1f1;
        border-color: #f6d3d3;
      }
      .nutrient.tone-low .nutrient-symbol,
      .nutrient.tone-low .nutrient-status {
        color: var(--danger, #c63737);
      }

      /* ---------- Recommendations ---------- */
      .rec-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }
      .rec-item {
        padding: var(--space-12) var(--space-14);
        border-radius: var(--r-md);
        border: 1px solid transparent;
      }
      .rec-item.tone-warn {
        background: #fdf4e8;
        border-color: #f4dfc0;
      }
      .rec-item.tone-warn .rec-title {
        color: #8a5112;
      }
      .rec-item.tone-ok {
        background: #edf7f1;
        border-color: #d0ebd9;
      }
      .rec-item.tone-ok .rec-title {
        color: #166534;
      }
      .rec-title {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        margin-bottom: var(--space-4);
      }
      .rec-body {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
        line-height: 1.45;
      }
      .health-pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 9px;
        border-radius: 999px;
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
      }
      .health-pill.good {
        background: #e6f4ea;
        color: #16794f;
      }
      .health-pill.moderate {
        background: #fef3e2;
        color: #b4690e;
      }
      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-6);
        padding: var(--space-24) var(--space-12);
        border: 1px dashed var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
        text-align: center;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .empty .icon {
        font-size: var(--icon-dialog-hero);
        color: var(--tohfa-muted);
      }
      .empty-title {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      @media (max-width: 1100px) {
        .stats,
        .nutrients {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .row-overview,
        .row-history {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <p class="tohfa-banner tohfa-banner-danger error" *ngIf="!canView()" role="alert">{{ S.NO_ACCESS }}</p>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="state() === 'loading'" role="status">{{ S.LOADING }}</p>
    <ng-container *ngIf="state() === 'error'">
      <p class="tohfa-banner tohfa-banner-danger error" role="alert">{{ S.LOAD_ERROR }}</p>
      <div>
        <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="load()">{{ S.RETRY }}</button>
      </div>
    </ng-container>

    <!-- Summary tiles -->
    <section class="stats">
      <div class="tohfa-card stat">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">layers</span></span>
        <div>
          <div class="stat-val" [class.muted]="!hasTests()">{{ hasTests() ? records() : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_SOIL_RECORDS }}</div>
        </div>
      </div>
      <div class="tohfa-card stat">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">science</span></span>
        <div>
          <div class="stat-val" [class.muted]="!hasTests()">{{ hasTests() ? withReports() : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_TESTS_COMPLETED }}</div>
        </div>
      </div>
      <div class="tohfa-card stat">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span></span>
        <div>
          <div class="stat-val" [class.muted]="lastDate() === null">{{ lastDate() ?? S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_LAST_TEST }}</div>
        </div>
      </div>
    </section>

    <section class="row row-overview">
      <!-- Soil Health Overview -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">landscape</span>{{ S.OVERVIEW_TITLE }}
          </h2>
        </div>
        <div class="overview">
          <div class="ring" role="img" [attr.aria-label]="S.SCORE_ARIA_EMPTY" [title]="S.NOT_AVAILABLE_YET">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ring-track" cx="50" cy="50" [attr.r]="ringRadius" stroke-width="10" />
            </svg>
            <div class="ring-center">
              <span class="ring-score muted">{{ S.EMPTY_VALUE }} <small>{{ S.SCORE_OUT_OF }}</small></span>
              <span class="ring-label">{{ S.SCORE_LABEL }}</span>
            </div>
          </div>

          <dl class="kv">
            <div class="kv-row">
              <dt>{{ S.SOIL_TYPE }}</dt>
              <dd [title]="S.SOIL_TYPE_HINT">
                <ng-container *ngIf="soilTypes().length > 0; else noSoilType">{{ soilTypes().join(', ') }}</ng-container>
                <ng-template #noSoilType>
                  <span class="muted">{{ state() === 'ready' ? S.SOIL_TYPE_NONE : S.EMPTY_VALUE }}</span>
                </ng-template>
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.TEXTURE }}</dt>
              <dd class="muted" [title]="S.NOT_AVAILABLE_YET">{{ S.EMPTY_VALUE }}</dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.PH_LATEST }}</dt>
              <dd [class.muted]="!latest()" [class.ok-text]="latest()?.labels?.ph?.tone === 'ok'">{{ phText() }}</dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.ORGANIC_CARBON }}</dt>
              <dd [class.muted]="!latest()" [class.ok-text]="latest()?.labels?.organicCarbon?.tone === 'ok'">{{ organicCarbonText() }}</dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.EC }}</dt>
              <dd [class.muted]="!latest()">{{ ecText() }}</dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.LAST_TESTED_ON }}</dt>
              <dd [class.muted]="lastDate() === null">{{ lastDate() ?? S.EMPTY_VALUE }}</dd>
            </div>
          </dl>
        </div>
      </section>

      <!-- Soil Nutrient Levels (Latest Test) -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">biotech</span>{{ S.NUTRIENTS_TITLE }}
          </h2>
          <span class="card-sub">{{ S.NUTRIENTS_SUBTITLE }}</span>
        </div>
        <div class="nutrients">
          <div
            class="nutrient"
            *ngFor="let n of nutrientTiles()"
            [class.tone-ok]="n.tone === 'ok'"
            [class.tone-low]="n.tone === 'warn' || n.tone === 'err'"
          >
            <span class="nutrient-symbol">{{ n.symbol }}</span>
            <span class="nutrient-name">{{ n.name }}</span>
            <span class="nutrient-val" [class.muted]="!n.value">{{ n.value ?? S.EMPTY_VALUE }}</span>
            <span class="nutrient-status" *ngIf="n.label">{{ n.label }}</span>
          </div>
        </div>
      </section>
    </section>

    <section class="row row-history">
      <!-- Soil Test History: the latest test of each plot (BR-248) -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">science</span>{{ S.HISTORY_TITLE }}
          </h2>
        </div>
        <tohfa-data-table [embedded]="true" [columns]="historyColumns" [rows]="historyRows()" [emptyMessage]="S.HISTORY_EMPTY">
          <ng-template tohfaCell="id" let-row>
            <span style="font-weight: 700;">{{ row['id'] }}</span>
          </ng-template>
          <ng-template tohfaCell="report" let-row>
            <a *ngIf="row['reportUrl']; else noReport" [href]="row['reportUrl']" target="_blank" rel="noopener noreferrer">{{ S.REPORT_VIEW }}</a>
            <ng-template #noReport>{{ S.EMPTY_VALUE }}</ng-template>
          </ng-template>
        </tohfa-data-table>
      </section>

      <!-- Soil Recommendations: the API has none -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">potted_plant</span>{{ S.RECOMMENDATIONS_TITLE }}
          </h2>
        </div>
        <div class="empty">
          <span class="material-symbols-outlined icon" aria-hidden="true">tips_and_updates</span>
          <span class="empty-title">{{ S.RECOMMENDATIONS_EMPTY_TITLE }}</span>
          <span>{{ S.RECOMMENDATIONS_EMPTY_BODY }}</span>
        </div>
      </section>
    </section>
  `,
})
export class FarmerSoilTabComponent implements OnChanges {
  private readonly service = inject(FarmerSoilService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  /** The farmer whose soil is shown (`AdminFarmerDetail.id`). */
  @Input({ required: true }) set farmerId(v: string) {
    this.farmerId$.set(v);
  }
  get farmerId(): string {
    return this.farmerId$();
  }
  private readonly farmerId$ = signal('');
  /** Kept for the parent's binding; the soil API returns the plots' soil types itself. */
  @Input() farmer: AdminFarmerDetail | null = null;

  readonly S = S;
  readonly ringRadius = RING_RADIUS;

  readonly historyColumns: readonly Column[] = [
    { key: 'id', header: S.COL_TEST_ID },
    { key: 'plotName', header: S.COL_PLOT },
    { key: 'testDate', header: S.COL_DATE },
    { key: 'ph', header: S.COL_PH },
    { key: 'ecDsPerM', header: S.COL_EC },
    { key: 'organicCarbonPct', header: S.COL_ORG_CARBON },
    { key: 'nitrogenKgPerHa', header: S.COL_N },
    { key: 'phosphorusKgPerHa', header: S.COL_P },
    { key: 'potassiumKgPerHa', header: S.COL_K },
    { key: 'report', header: S.COL_REPORT },
  ];

  // UI courtesy only; the API re-checks the permission and answers 404 out of scope.
  readonly canView = computed(() => this.rbac.can(SOIL_VIEW_PERMISSION));
  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly soil = signal<FarmerSoilView>({ tests: [], soilTypes: [], plotCount: 0 });

  readonly tests = computed(() => this.soil().tests);
  readonly soilTypes = computed(() => this.soil().soilTypes);
  /** Newest test across the plots. */
  readonly latest = computed<SoilTestView | null>(() => this.tests()[0] ?? null);
  readonly hasTests = computed(() => this.tests().length > 0);
  readonly records = computed(() => this.tests().length);
  /** Tests that came with an uploaded lab report. */
  readonly withReports = computed(() => this.tests().filter((t) => t.reportUrl !== null).length);
  readonly lastDate = computed(() => {
    const t = this.latest();
    return t ? formatDay(t.testDate) : null;
  });

  readonly phText = computed(() => {
    const t = this.latest();
    return t ? `${t.ph} (${t.labels.ph.text})` : S.EMPTY_VALUE;
  });
  readonly organicCarbonText = computed(() => {
    const t = this.latest();
    return t ? `${t.organicCarbonPct}${S.UNIT_PCT} (${t.labels.organicCarbon.text})` : S.EMPTY_VALUE;
  });
  readonly ecText = computed(() => {
    const t = this.latest();
    return t ? `${t.ecDsPerM} ${S.UNIT_EC} (${t.labels.ec.text})` : S.EMPTY_VALUE;
  });

  readonly nutrientTiles = computed(() => {
    const t = this.latest();
    const kg = (v: number | null): string | null => (t && v !== null ? `${v} ${S.UNIT_KG_HA}` : null);
    const tile = (symbol: string, name: string, value: string | null, l: SoilLabelView | null) => ({
      symbol,
      name,
      value,
      label: l?.text ?? null,
      tone: l?.tone ?? null,
    });
    return [
      tile(S.NUTRIENT_N, S.NUTRIENT_N_NAME, kg(t?.nitrogenKgPerHa ?? null), t?.labels.n ?? null),
      tile(S.NUTRIENT_P, S.NUTRIENT_P_NAME, kg(t?.phosphorusKgPerHa ?? null), t?.labels.p ?? null),
      tile(S.NUTRIENT_K, S.NUTRIENT_K_NAME, kg(t?.potassiumKgPerHa ?? null), t?.labels.k ?? null),
      tile(S.NUTRIENT_OC, S.NUTRIENT_OC_NAME, t ? `${t.organicCarbonPct}${S.UNIT_PCT}` : null, t?.labels.organicCarbon ?? null),
    ];
  });

  readonly historyRows = computed(() =>
    this.tests().map((t) => ({
      id: t.id,
      plotName: t.plotName,
      testDate: formatDay(t.testDate),
      ph: String(t.ph),
      ecDsPerM: t.ecDsPerM.toFixed(2),
      organicCarbonPct: `${t.organicCarbonPct.toFixed(2)}${S.UNIT_PCT}`,
      nitrogenKgPerHa: t.nitrogenKgPerHa === null ? S.EMPTY_VALUE : String(t.nitrogenKgPerHa),
      phosphorusKgPerHa: t.phosphorusKgPerHa === null ? S.EMPTY_VALUE : String(t.phosphorusKgPerHa),
      potassiumKgPerHa: t.potassiumKgPerHa === null ? S.EMPTY_VALUE : String(t.potassiumKgPerHa),
      reportUrl: t.reportUrl,
    })),
  );

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['farmerId']) this.load();
  }

  load(): void {
    if (!this.canView() || this.farmerId === '') {
      this.state.set('idle');
      return;
    }
    this.state.set('loading');
    this.service
      .get(this.farmerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (v) => {
          this.soil.set(v);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }
}
