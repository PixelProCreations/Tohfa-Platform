/** Summary (mobile SummaryView): the totals of the reports the caller may read. One failure is shown, never a partial summary. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { summarySections } from './reports-data.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { SUMMARY_PARTS } from './reports-views.logic';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-summary',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.card.summary.title')" [subtitle]="store.rangeSubtitle()"></tohfa-rp-header>
    @if (ready()) {
      <div class="rp-breakdowns">
        @for (section of sections(); track section.id) {
          <section class="card">
            <h2 class="section-title">{{ section.title }}</h2>
            <div class="rp-pair">
              @for (item of section.items; track item.id) {
                <div class="rp-kpi">
                  <span class="caption">{{ item.label }}</span>
                  <span class="fin-hero" [attr.data-testid]="'reports.summary.' + item.id">{{ item.value }}</span>
                  @if (item.meta) {
                    <span class="caption">{{ item.meta }}</span>
                  }
                </div>
              }
            </div>
          </section>
        }
      </div>
    } @else {
      <tohfa-pr-gate [ready]="false" [error]="error()" (retry)="load()"></tohfa-pr-gate>
    }
  `,
})
export class ReportsSummaryComponent {
  readonly store = inject(ReportsStore);
  readonly t = rt;
  private readonly parts = SUMMARY_PARTS.filter(this.store.canRead);
  readonly error = computed(() => this.parts.map((part) => this.store.reports[part].error()).find((err) => err !== null) ?? null);
  readonly ready = computed(() => this.error() === null && !this.store.waiting(this.parts));
  readonly sections = computed(() => summarySections(this.store.loaded()));

  constructor() {
    this.store.loadWarehouses();
    this.load();
  }

  load(): void {
    this.store.loadAll(this.parts);
  }
}
