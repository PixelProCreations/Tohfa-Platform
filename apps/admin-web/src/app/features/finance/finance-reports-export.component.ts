/** Reports & Export (mobile ReportsExportScreen): the way into the reports hub. The server keeps no export history. */
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { PERM } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';

@Component({
  selector: 'tohfa-fin-reports-export',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.reports.title')">
      <button type="button" class="btn btn-primary" data-testid="finance.reports.create" (click)="create()">{{ t('finance.web.reports.create') }}</button>
    </tohfa-fin-header>
    <tohfa-fin-search [placeholder]="t('finance.web.searchShort')" [counter]="counter" [(value)]="search"></tohfa-fin-search>
    <tohfa-pr-empty [title]="t('wiringFinance.reportsExport.emptyTitle')" [body]="t('wiringFinance.reportsExport.emptySubtitle')"></tohfa-pr-empty>
  `,
})
export class FinanceReportsExportComponent {
  private readonly nav = inject(FinanceNav);
  private readonly store = inject(FinanceStore);
  private readonly dialogs = inject(ProduceDialogs);
  readonly t = ft;
  readonly search = signal('');
  readonly counter = ft('wiringFinance.reportsExport.count', { count: NO_VALUE });

  create(): void {
    if (this.store.can(PERM.exportFile)) this.nav.reportsHub();
    else this.dialogs.notice(ft('finance.web.reports.deniedTitle'), ft('finance.web.reports.deniedBody', { code: PERM.exportFile }), 'error');
  }
}
