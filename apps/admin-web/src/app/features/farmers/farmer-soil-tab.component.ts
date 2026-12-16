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

    <!-- Summary tiles: sample FMR- farmers display demo soil metrics; live UUID profiles show "—" until an admin soil API exists. -->
    <section class="stats">
      <div class="tohfa-card stat" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">layers</span></span>
        <div>
          <div class="stat-val" [class.muted]="!isDemoFarmer()">{{ isDemoFarmer() ? demoSoil.recordsCount : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_SOIL_RECORDS }}</div>
        </div>
      </div>
      <div class="tohfa-card stat" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">science</span></span>
        <div>
          <div class="stat-val" [class.muted]="!isDemoFarmer()">{{ isDemoFarmer() ? demoSoil.testsCompleted : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_TESTS_COMPLETED }}</div>
        </div>
      </div>
      <div class="tohfa-card stat" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span></span>
        <div>
          <div class="stat-val" [class.muted]="!isDemoFarmer()">{{ isDemoFarmer() ? demoSoil.lastTestDate : S.EMPTY_VALUE }}</div>
          <div class="stat-label">{{ S.STAT_LAST_TEST }}</div>
        </div>
      </div>
      <div class="tohfa-card stat" [class.stat-good]="isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
        <span class="stat-chip"><span class="material-symbols-outlined icon" aria-hidden="true">eco</span></span>
        <div>
          <div class="stat-val" [class.muted]="!isDemoFarmer()">{{ isDemoFarmer() ? demoSoil.overallHealth : S.EMPTY_VALUE }}</div>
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
          <div
            class="ring"
            role="img"
            [attr.aria-label]="isDemoFarmer() ? 'Soil Health Score 82 out of 100 Good' : S.SCORE_ARIA_EMPTY"
            [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API"
          >
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="ring-track" cx="50" cy="50" [attr.r]="ringRadius" stroke-width="10" />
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
              <span class="ring-label">{{ S.SCORE_LABEL }}</span>
              <span class="ring-badge" *ngIf="isDemoFarmer()">{{ demoSoil.overallHealth }}</span>
            </div>
          </div>

          <dl class="kv">
            <div class="kv-row">
              <dt>{{ S.SOIL_TYPE }}</dt>
              <dd [title]="S.SOIL_TYPE_HINT">
                <ng-container *ngIf="soilTypes().length > 0; else noSoilType">{{ soilTypes().join(', ') }}</ng-container>
                <ng-template #noSoilType>
                  <span *ngIf="isDemoFarmer(); else emptySoilType">{{ demoSoil.soilType }}</span>
                  <ng-template #emptySoilType>
                    <span class="muted">{{ state() === 'ready' ? S.SOIL_TYPE_NONE : S.EMPTY_VALUE }}</span>
                  </ng-template>
                </ng-template>
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.TEXTURE }}</dt>
              <dd [class.muted]="!isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NOT_AVAILABLE_YET">
                {{ isDemoFarmer() ? demoSoil.texture : S.EMPTY_VALUE }}
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.PH_LATEST }}</dt>
              <dd [class.muted]="!isDemoFarmer()" [class.ok-text]="isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
                {{ isDemoFarmer() ? demoSoil.phLatest : S.EMPTY_VALUE }}
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.ORGANIC_CARBON }}</dt>
              <dd [class.muted]="!isDemoFarmer()" [class.ok-text]="isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
                {{ isDemoFarmer() ? demoSoil.organicCarbon : S.EMPTY_VALUE }}
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.EC }}</dt>
              <dd [class.muted]="!isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
                {{ isDemoFarmer() ? demoSoil.ec : S.EMPTY_VALUE }}
              </dd>
            </div>
            <div class="kv-row">
              <dt>{{ S.LAST_TESTED_ON }}</dt>
              <dd [class.muted]="!isDemoFarmer()" [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API">
                {{ isDemoFarmer() ? demoSoil.lastTestDate : S.EMPTY_VALUE }}
              </dd>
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
          <div
            class="nutrient"
            *ngFor="let n of displayedNutrients()"
            [class.tone-ok]="n.tone === 'ok'"
            [class.tone-low]="n.tone === 'low'"
            [title]="isDemoFarmer() ? '' : S.NO_ADMIN_SOIL_API"
          >
            <span class="nutrient-symbol">{{ n.symbol }}</span>
            <span class="nutrient-name">{{ n.name }}</span>
            <span class="nutrient-val" [class.muted]="!n.value">{{ n.value ?? S.EMPTY_VALUE }}</span>
            <span class="nutrient-status" *ngIf="n.status">{{ n.status }}</span>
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
        <tohfa-data-table
          [embedded]="true"
          [columns]="historyColumns"
          [rows]="displayedHistoryRows()"
          [emptyMessage]="S.HISTORY_EMPTY"
        >
          <ng-template tohfaCell="id" let-row>
            <span style="font-weight: 700;">{{ row['id'] }}</span>
          </ng-template>
          <ng-template tohfaCell="health" let-row>
            <span class="health-pill" [class.good]="row['health'] === 'Good'" [class.moderate]="row['health'] === 'Moderate'">
              {{ row['health'] }}
            </span>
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
        <div class="rec-list" *ngIf="isDemoFarmer(); else emptyRecommendations">
          <div class="rec-item" *ngFor="let rec of demoRecommendations" [class.tone-warn]="rec.tone === 'warn'" [class.tone-ok]="rec.tone === 'ok'">
            <div class="rec-title">{{ rec.title }}</div>
            <div class="rec-body">{{ rec.body }}</div>
          </div>
        </div>
        <ng-template #emptyRecommendations>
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

  readonly isDemoFarmer = computed(() => {
    const f = this.profile();
    return Boolean(
      f &&
        (f.id.toUpperCase().startsWith('FMR-') || f.tohfaFarmerId.toUpperCase().startsWith('FMR-')),
    );
  });

  readonly demoSoil = {
    recordsCount: '4',
    testsCompleted: '3',
    lastTestDate: '12 Feb 2025',
    overallHealth: 'Good',
    soilType: 'Loamy',
    texture: 'Loam (Sandy-Loam)',
    phLatest: '6.8 (Optimal)',
    organicCarbon: '1.24% (Good)',
    ec: '0.42 dS/m (Normal)',
  };

  readonly demoRecommendations: ReadonlyArray<{ title: string; body: string; tone: 'warn' | 'ok' }> = [
    {
      title: 'Increase Phosphorus (P)',
      body: 'Apply farmyard manure, compost or rock phosphate.',
      tone: 'warn',
    },
    {
      title: 'Maintain Organic Matter',
      body: 'Continue adding compost and green manure.',
      tone: 'ok',
    },
    {
      title: 'pH is in Optimal Range',
      body: 'Current pH (6.8) is suitable for most crops.',
      tone: 'ok',
    },
  ];

  private readonly demoHistoryRows: Array<Record<string, unknown>> = [
    {
      id: 'ST-0004',
      testDate: '12 Feb 2025',
      ph: '6.8',
      ecDsPerM: '0.42',
      organicCarbonPct: '1.24%',
      nitrogenKgPerHa: '284',
      phosphorusKgPerHa: '36',
      potassiumKgPerHa: '312',
      health: 'Good',
    },
    {
      id: 'ST-0003',
      testDate: '18 Aug 2024',
      ph: '6.7',
      ecDsPerM: '0.44',
      organicCarbonPct: '1.18%',
      nitrogenKgPerHa: '276',
      phosphorusKgPerHa: '40',
      potassiumKgPerHa: '298',
      health: 'Good',
    },
    {
      id: 'ST-0002',
      testDate: '10 Feb 2024',
      ph: '6.6',
      ecDsPerM: '0.40',
      organicCarbonPct: '1.12%',
      nitrogenKgPerHa: '268',
      phosphorusKgPerHa: '34',
      potassiumKgPerHa: '305',
      health: 'Moderate',
    },
    {
      id: 'ST-0001',
      testDate: '15 Aug 2023',
      ph: '6.5',
      ecDsPerM: '0.46',
      organicCarbonPct: '1.08%',
      nitrogenKgPerHa: '260',
      phosphorusKgPerHa: '32',
      potassiumKgPerHa: '290',
      health: 'Moderate',
    },
  ];

  readonly displayedNutrients = computed<
    ReadonlyArray<{
      symbol: string;
      name: string;
      value?: string | undefined;
      status?: string | undefined;
      tone?: 'ok' | 'low' | undefined;
    }>
  >(() => {
    if (!this.isDemoFarmer()) {
      return this.nutrientTiles().map((n) => ({
        symbol: n.symbol,
        name: n.name,
        value: n.value ?? undefined,
        status: n.label ?? undefined,
        tone: n.tone === 'ok' ? ('ok' as const) : n.tone ? ('low' as const) : undefined,
      }));
    }
    return [
      { symbol: S.NUTRIENT_N, name: S.NUTRIENT_N_NAME, value: '284 kg/ha', status: 'Optimal', tone: 'ok' },
      { symbol: S.NUTRIENT_P, name: S.NUTRIENT_P_NAME, value: '36 kg/ha', status: 'Low', tone: 'low' },
      { symbol: S.NUTRIENT_K, name: S.NUTRIENT_K_NAME, value: '312 kg/ha', status: 'Optimal', tone: 'ok' },
      { symbol: S.NUTRIENT_OC, name: S.NUTRIENT_OC_NAME, value: '1.24%', status: 'Good', tone: 'ok' },
    ];
  });

  readonly displayedHistoryRows = computed(() => (this.isDemoFarmer() ? this.demoHistoryRows : this.historyRows()));

  /** Demo FMR- profiles render the 82/100 ring score; live UUID profiles remain null until an admin soil API exists. */
  readonly score = computed<number | null>(() => (this.isDemoFarmer() ? 82 : null));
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
