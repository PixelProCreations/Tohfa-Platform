/**
 * "Revenue vs Expenses Trend" (design 32): two series on ONE y-scale, drawn as inline SVG from the
 * service's monthly points. Revenue is the success green and Expenses the brand amber, as drawn;
 * both are theme variables. Lines are 2px, areas a faint wash, grid recessive; a crosshair +
 * tooltip follows the pointer (or keyboard focus) per month, and a visually hidden table carries
 * the same numbers for screen readers.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, computed, signal } from '@angular/core';
import { formatInr, trendGeometry, type ChartBox, type TrendPoint } from './finance-reports.logic';
import { FINANCE_REPORTS_STRINGS as S } from './finance-reports.strings';

/** viewBox units (the SVG scales to its card). */
const BOX: ChartBox = { width: 520, height: 190, padTop: 12, padBottom: 28, padX: 12 };

@Component({
  selector: 'tohfa-pnl-trend-chart',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: block; position: relative; }
      svg { display: block; width: 100%; height: auto; overflow: visible; }
      .grid { stroke: var(--tohfa-divider); stroke-width: 1; }
      .rev-line { fill: none; stroke: var(--ok); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
      .exp-line { fill: none; stroke: var(--tohfa-amber); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
      .rev-area { fill: var(--ok-bg); opacity: 0.8; }
      .exp-area { fill: var(--tohfa-amber-tint); opacity: 0.8; }
      .axis { fill: var(--tohfa-muted); font-family: var(--font); font-size: var(--fs-badge); }
      .cross { stroke: var(--tohfa-strong-border); stroke-width: 1; }
      .dot-rev { fill: var(--ok); stroke: var(--tohfa-surface); stroke-width: 2; }
      .dot-exp { fill: var(--tohfa-amber); stroke: var(--tohfa-surface); stroke-width: 2; }
      .hit { fill: transparent; cursor: crosshair; outline: none; }
      .tip {
        position: absolute;
        top: 0;
        transform: translateX(-50%);
        padding: var(--space-6) var(--space-10);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-sm);
        box-shadow: var(--shadow-dialog);
        font-size: var(--fs-badge);
        color: var(--tohfa-ink);
        white-space: nowrap;
        pointer-events: none;
      }
      .tip strong { display: block; margin-bottom: var(--space-4); }
      .tip-row { display: flex; align-items: center; gap: var(--space-6); }
      .sw { width: var(--space-8); height: var(--space-8); border-radius: var(--r-circle); }
      .sw-rev { background: var(--ok); }
      .sw-exp { background: var(--tohfa-amber); }
      .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    `,
  ],
  template: `
    <svg [attr.viewBox]="viewBox" role="img" [attr.aria-label]="summary()" (mouseleave)="active.set(null)">
      <line *ngFor="let y of geo().gridYs" class="grid" [attr.x1]="box.padX" [attr.x2]="box.width - box.padX" [attr.y1]="y" [attr.y2]="y" />
      <path class="rev-area" [attr.d]="geo().revenueArea" />
      <path class="exp-area" [attr.d]="geo().expenseArea" />
      <path class="rev-line" [attr.d]="geo().revenueLine" />
      <path class="exp-line" [attr.d]="geo().expenseLine" />
      <text *ngFor="let p of points; let i = index" class="axis" [attr.x]="geo().xs[i]" [attr.y]="box.height - 6" [attr.text-anchor]="anchor(i)">
        {{ p.label }}
      </text>
      <ng-container *ngIf="active() as i">
        <line class="cross" [attr.x1]="geo().xs[i - 1]" [attr.x2]="geo().xs[i - 1]" [attr.y1]="box.padTop" [attr.y2]="geo().baseline" />
        <circle class="dot-rev" r="4" [attr.cx]="geo().xs[i - 1]" [attr.cy]="geo().revenueYs[i - 1]" />
        <circle class="dot-exp" r="4" [attr.cx]="geo().xs[i - 1]" [attr.cy]="geo().expenseYs[i - 1]" />
      </ng-container>
      <rect
        *ngFor="let p of points; let i = index"
        class="hit"
        tabindex="0"
        [attr.x]="hitX(i)"
        [attr.y]="0"
        [attr.width]="hitWidth()"
        [attr.height]="box.height"
        [attr.aria-label]="tipText(i)"
        (mouseenter)="active.set(i + 1)"
        (focus)="active.set(i + 1)"
        (blur)="active.set(null)"
      />
    </svg>
    <div class="tip" *ngIf="active() as i" [style.left.%]="tipLeft(i - 1)" aria-hidden="true">
      <strong>{{ points[i - 1]?.label }}</strong>
      <span class="tip-row"><span class="sw sw-rev"></span>{{ S.TREND_REVENUE }} {{ money(points[i - 1]?.revenue) }}</span>
      <span class="tip-row"><span class="sw sw-exp"></span>{{ S.TREND_EXPENSES }} {{ money(points[i - 1]?.expenses) }}</span>
    </div>
    <table class="visually-hidden">
      <caption>{{ S.TREND_TITLE }}</caption>
      <tr><th></th><th>{{ S.TREND_REVENUE }}</th><th>{{ S.TREND_EXPENSES }}</th></tr>
      <tr *ngFor="let p of points"><th>{{ p.label }}</th><td>{{ money(p.revenue) }}</td><td>{{ money(p.expenses) }}</td></tr>
    </table>
  `,
})
export class PnlTrendChartComponent {
  readonly S = S;
  readonly box = BOX;
  readonly viewBox = `0 0 ${BOX.width} ${BOX.height}`;

  private readonly data = signal<readonly TrendPoint[]>([]);
  /** 1-based index of the hovered month (0 is falsy in templates), null when none. */
  readonly active = signal<number | null>(null);

  @Input({ required: true }) set trend(points: readonly TrendPoint[]) {
    this.data.set(points);
  }

  get points(): readonly TrendPoint[] {
    return this.data();
  }

  readonly geo = computed(() => trendGeometry(this.data(), BOX));
  readonly hitWidth = computed(() => {
    const n = this.data().length;
    return n > 1 ? (BOX.width - BOX.padX * 2) / (n - 1) : BOX.width;
  });
  readonly summary = computed(() => {
    const p = this.data();
    return S.trendSummary(p[0]?.label ?? '', p[p.length - 1]?.label ?? '');
  });

  hitX(i: number): number {
    return (this.geo().xs[i] ?? 0) - this.hitWidth() / 2;
  }

  anchor(i: number): string {
    return i === 0 ? 'start' : i === this.data().length - 1 ? 'end' : 'middle';
  }

  tipLeft(i: number): number {
    const x = this.geo().xs[i] ?? 0;
    return Math.min(85, Math.max(15, (x / BOX.width) * 100));
  }

  tipText(i: number): string {
    const p = this.data()[i];
    return p ? S.trendTip(p.label, formatInr(p.revenue), formatInr(p.expenses)) : '';
  }

  money(paise: number | undefined): string {
    return paise === undefined ? S.NOT_AVAILABLE : formatInr(paise);
  }
}
