/**
 * Farmers Management → Farmer Details → Soil tab (SA-M3-S03). Renders only the tab panel body;
 * the page header and tab pills belong to farmer-detail.component.ts.
 *
 * INTENTIONALLY STATIC (demo data, no API) per product request. The soil tests, health score,
 * texture and recommendations come from ./farmers.static-data.ts (staticSoilFor); the plots' soil
 * type comes from the farmer profile (FarmersService, also static). Nothing is fetched. A farmer with
 * no sample soil tests keeps the empty state (dashes, empty table, "no recommendations"). To restore
 * the real behaviour, revert this file and farmer-soil-tab.strings.ts from git.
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
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column } from '../../shared/data-table/data-table.component';
import { FARMER_SOIL_TAB_STRINGS as S } from './farmer-soil-tab.strings';
import { FarmersService, type AdminFarmerDetail } from './farmers.service';
import { SOIL_LABEL_TONE, staticSoilFor, type SoilLabel, type SoilRecommendation, type SoilTestRecord, type SoilTone } from './farmers.static-data';

/** Geometry of the score ring, in SVG user units (viewBox 0 0 100 100). */
const RING_RADIUS = 42;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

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

      /* ---------- Recommendations ---------- */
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
          <div class="stat-val" [class.muted]="!hasTests()">{{ hasTests() ? completed() : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_TESTS_COMPLETED }}</div>
        </div>
      </div>
      <div class="tohfa-card stat">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span></span>
        <div>
          <div class="stat-val" [class.muted]="!hasTests()">{{ lastDate() ?? S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_LAST_TEST }}</div>
        </div>
      </div>
      <div class="tohfa-card stat" [class.stat-ok]="healthTone() === 'ok'">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">eco</span></span>
        <div>
          <div class="stat-val" [ngClass]="healthTone() ?? 'muted'">{{ healthText() ?? S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_OVERALL_HEALTH }}</div>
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
          <div class="ring" role="img" [attr.aria-label]="score() === null ? S.SCORE_ARIA_EMPTY : S.SCORE_LABEL + ' ' + score()">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ring-track" cx="50" cy="50" [attr.r]="ringRadius" stroke-width="10" />
              <!-- Drawn only when the API reports a score; there is none to draw today. -->
              <circle
                *ngIf="score() !== null"
                class="ring-arc"
                cx="50"
                cy="50"
                [attr.r]="ringRadius"
                stroke-width="10"
                [attr.stroke-dasharray]="ringCircumference"
                [attr.stroke-dashoffset]="ringOffset()"
              />
            </svg>
            <div class="ring-center">
              <span class="ring-score" [class.muted]="score() === null">
                {{ score() ?? S.EMPTY_VALUE }} <small>{{ S.SCORE_OUT_OF }}</small>
              </span>
              <span class="ring-label" [ngClass]="healthTone() ?? ''">{{ healthText() ?? S.SCORE_LABEL }}</span>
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
              <dd [class.muted]="!soil().texture">{{ soil().texture ?? S.EMPTY_VALUE }}</dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.PH_LATEST }}</dt>
              <dd *ngIf="latest() as t; else dash">
                {{ t.ph }}<span class="kv-label" [ngClass]="tone(t.labels.ph)">{{ label(t.labels.ph) }}</span>
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.ORGANIC_CARBON }}</dt>
              <dd *ngIf="latest() as t; else dash">
                {{ t.organicCarbonPct }}{{ S.UNIT_PCT }}<span class="kv-label" [ngClass]="tone(t.labels.organicCarbon)">{{ label(t.labels.organicCarbon) }}</span>
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.EC }}</dt>
              <dd *ngIf="latest() as t; else dash">
                {{ t.ecDsPerM }} {{ S.UNIT_EC }}<span class="kv-label" [ngClass]="tone(t.labels.ec)">{{ label(t.labels.ec) }}</span>
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.LAST_TESTED_ON }}</dt>
              <dd [class.muted]="!hasTests()">{{ lastDate() ?? S.EMPTY_VALUE }}</dd>
            </div>
            <ng-template #dash><dd class="muted">{{ S.EMPTY_VALUE }}</dd></ng-template>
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
          <div class="nutrient" *ngFor="let n of nutrientTiles()" [ngClass]="n.tone ? 'tone-' + n.tone : ''">
            <span class="nutrient-symbol">{{ n.symbol }}</span>
            <span class="nutrient-name">{{ n.name }}</span>
            <span class="nutrient-val" [class.muted]="n.value === null">{{ n.value ?? S.EMPTY_VALUE }}</span>
            <span class="nutrient-label" *ngIf="n.label" [ngClass]="n.tone ?? ''">{{ n.label }}</span>
          </div>
        </div>
      </section>
    </section>

    <section class="row row-history">
      <!-- Soil Test History -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">science</span>{{ S.HISTORY_TITLE }}
          </h2>
        </div>
        <tohfa-data-table [embedded]="true" [columns]="historyColumns" [rows]="historyRows()" [emptyMessage]="S.HISTORY_EMPTY">
          <ng-template tohfaCell="health" let-row>
            <span class="nutrient-label" [ngClass]="row['tone']">{{ row['health'] }}</span>
          </ng-template>
        </tohfa-data-table>
      </section>

      <!-- Soil Recommendations -->
      <section class="tohfa-card">
        <div class="card-head">
          <h2 class="card-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">potted_plant</span>{{ S.RECOMMENDATIONS_TITLE }}
          </h2>
        </div>
        <ul class="recs" *ngIf="recommendationItems().length > 0; else noRecs">
          <li class="rec" *ngFor="let r of recommendationItems()" [ngClass]="'tone-' + r.tone">
            <span class="material-symbols-outlined icon" [ngClass]="r.tone" aria-hidden="true">{{ r.icon }}</span>
            <div>
              <div class="rec-title">{{ r.title }}</div>
              <div class="rec-body">{{ r.body }}</div>
            </div>
          </li>
        </ul>
        <ng-template #noRecs>
        <div class="empty">
          <span class="material-symbols-outlined icon" aria-hidden="true">tips_and_updates</span>
          <span class="empty-title">{{ S.RECOMMENDATIONS_EMPTY_TITLE }}</span>
          <span>{{ S.RECOMMENDATIONS_EMPTY_BODY }}</span>
        </div>
        </ng-template>
      </section>
    </section>
  `,
})
export class FarmerSoilTabComponent implements OnChanges {
  private readonly service = inject(FarmersService);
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
  /** Optional: the profile the parent already loaded, so this tab does not fetch it again. */
  @Input() farmer: AdminFarmerDetail | null = null;

  readonly S = S;
  readonly ringRadius = RING_RADIUS;
  readonly ringCircumference = RING_CIRCUMFERENCE;


  /** Mirrors the fields of docs/openapi.yaml `SoilTestRecord` the design's table shows. */
  readonly historyColumns: readonly Column[] = [
    { key: 'id', header: S.COL_TEST_ID },
    { key: 'testDate', header: S.COL_DATE },
    { key: 'ph', header: S.COL_PH },
    { key: 'ecDsPerM', header: S.COL_EC },
    { key: 'organicCarbonPct', header: S.COL_ORG_CARBON },
    { key: 'nitrogenKgPerHa', header: S.COL_N },
    { key: 'phosphorusKgPerHa', header: S.COL_P },
    { key: 'potassiumKgPerHa', header: S.COL_K },
    { key: 'health', header: S.COL_HEALTH },
  ];

  /** Sample soil profile for this farmer (static; see farmers.static-data.ts). */
  readonly soil = computed(() => staticSoilFor(this.farmerId$()));
  readonly latest = computed<SoilTestRecord | null>(() => this.soil().tests[0] ?? null);
  readonly hasTests = computed(() => this.soil().tests.length > 0);
  readonly records = computed(() => this.soil().tests.length);
  readonly completed = computed(() => this.soil().tests.filter((t) => t.labCompleted).length);
  readonly lastDate = computed(() => {
    const t = this.latest();
    return t ? formatDay(t.testDate) : null;
  });
  readonly healthText = computed(() => {
    const t = this.latest();
    return t ? S.LABELS[t.health] : null;
  });
  readonly healthTone = computed<SoilTone | null>(() => {
    const t = this.latest();
    return t ? SOIL_LABEL_TONE[t.health] : null;
  });

  readonly historyRows = computed(() =>
    this.soil().tests.map((t) => ({
      id: t.id,
      testDate: formatDay(t.testDate),
      ph: String(t.ph),
      ecDsPerM: t.ecDsPerM.toFixed(2),
      organicCarbonPct: `${t.organicCarbonPct.toFixed(2)}${S.UNIT_PCT}`,
      nitrogenKgPerHa: String(t.nitrogenKgPerHa),
      phosphorusKgPerHa: String(t.phosphorusKgPerHa),
      potassiumKgPerHa: String(t.potassiumKgPerHa),
      health: S.LABELS[t.health],
      tone: SOIL_LABEL_TONE[t.health],
    })),
  );

  readonly nutrientTiles = computed(() => {
    const t = this.latest();
    const tile = (symbol: string, name: string, value: string | null, l: SoilLabel | null) => ({
      symbol,
      name,
      value,
      label: l ? S.LABELS[l] : null,
      tone: l ? SOIL_LABEL_TONE[l] : null,
    });
    return [
      tile(S.NUTRIENT_N, S.NUTRIENT_N_NAME, t ? `${t.nitrogenKgPerHa} ${S.UNIT_KG_HA}` : null, t?.labels.n ?? null),
      tile(S.NUTRIENT_P, S.NUTRIENT_P_NAME, t ? `${t.phosphorusKgPerHa} ${S.UNIT_KG_HA}` : null, t?.labels.p ?? null),
      tile(S.NUTRIENT_K, S.NUTRIENT_K_NAME, t ? `${t.potassiumKgPerHa} ${S.UNIT_KG_HA}` : null, t?.labels.k ?? null),
      tile(S.NUTRIENT_OC, S.NUTRIENT_OC_NAME, t ? `${t.organicCarbonPct}${S.UNIT_PCT}` : null, t?.labels.organicCarbon ?? null),
    ];
  });

  readonly recommendationItems = computed(() => {
    const ph = String(this.latest()?.ph ?? '');
    return this.soil().recommendations.map((r: SoilRecommendation) => {
      const text = S.RECOMMENDATIONS[r.code];
      return {
        tone: r.tone,
        icon: r.tone === 'ok' ? 'check_circle' : 'warning',
        title: text.title,
        body: typeof text.body === 'function' ? text.body(ph) : text.body,
      };
    });
  });

  label(l: SoilLabel): string {
    return S.LABELS[l];
  }
  tone(l: SoilLabel): SoilTone {
    return SOIL_LABEL_TONE[l];
  }

  // UI courtesy only; the API re-checks `farmer.profile.view_all` and answers 404 out of scope.
  readonly canView = computed(() => this.rbac.can('farmer.profile.view_all'));

  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly profile = signal<AdminFarmerDetail | null>(null);
  private request: Subscription | null = null;

  /** Sample soil health score (out of 100) from the latest sample test; null with no tests. */
  readonly score = computed(() => this.soil().score);
  readonly ringOffset = computed(() => {
    const s = this.score();
    return s === null ? RING_CIRCUMFERENCE : RING_CIRCUMFERENCE * (1 - Math.min(Math.max(s, 0), 100) / 100);
  });

  /** Distinct, non-blank `AdminFarmerPlot.soilType` values across every land location. */
  readonly soilTypes = computed(() => {
    const seen = new Set<string>();
    for (const location of this.profile()?.landLocations ?? []) {
      for (const plot of location.plots) {
        const type = plot.soilType?.trim();
        if (type) seen.add(type);
      }
    }
    return [...seen];
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['farmer'] && this.farmer !== null) {
      this.request?.unsubscribe();
      this.profile.set(this.farmer);
      this.state.set('ready');
      return;
    }
    if (changes['farmerId'] && this.farmer === null) this.load();
  }

  load(): void {
    this.request?.unsubscribe();
    this.profile.set(null);
    if (!this.canView() || this.farmerId === '') {
      this.state.set('idle');
      return;
    }
    this.state.set('loading');
    this.request = this.service
      .get(this.farmerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (f) => {
          this.profile.set(f);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }
}
