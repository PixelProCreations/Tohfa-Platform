/** All Recent Reports (mobile AllRecentReportsScreen). No endpoint lists generated reports, so the list is always empty, as on mobile. */
import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-recent',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.recent.title')" [subtitle]="t('reports.web.recent.subtitle')"></tohfa-rp-header>
    <tohfa-pr-search class="fin-block" [placeholder]="t('reports.web.recent.search')" [(value)]="search"></tohfa-pr-search>
    <tohfa-rp-chips name="recent" [label]="t('reports.web.recent.category')" [options]="categories" [(value)]="category"></tohfa-rp-chips>
    @if (category() === 'all' && search().trim() === '') {
      <tohfa-pr-empty [title]="t('reports.web.home.recentEmpty')" [body]="t('reports.web.recent.unavailable')"></tohfa-pr-empty>
    } @else {
      <tohfa-pr-empty [title]="t('reports.recent.empty.title')" [body]="t('reports.web.recent.unavailable')"></tohfa-pr-empty>
    }
  `,
})
export class ReportsRecentComponent {
  readonly t = rt;
  readonly search = signal('');
  readonly category = signal('all');
  readonly categories = (['all', 'financial', 'farmers', 'operations', 'audits'] as const).map((value) => ({ value, label: rt(`reports.web.recent.category.${value}`) }));
}
