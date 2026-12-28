/** Approval Inbox preview: the 3 newest pending requests and, when it is exactly known, how many wait. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { HOME_LINKS } from '../dashboard-home-links.logic';
import { approvalsBadge, dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';
import { HomePreviewListComponent } from './home-preview-list.component';

@Component({
  selector: 'tohfa-home-approvals',
  standalone: true,
  imports: [HomePreviewListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-home-preview-list
      [heading]="t('approvals.section')"
      [state]="block().state"
      [rows]="block().value?.items ?? []"
      [target]="target"
      [emptyText]="t('approvals.empty')"
      [errorText]="t('approvals.error')"
      [count]="count()"
      [note]="block().value?.partial ? t('approvals.partial') : null"
    />
  `,
})
export class HomeApprovalsComponent {
  protected readonly t = dht;
  protected readonly target = HOME_LINKS.approvals;
  private readonly home = inject(DashboardHomeService);
  protected readonly block = computed(() => this.home.figures().approvals);
  protected readonly count = computed(() => {
    const total = approvalsBadge(this.home.figures());
    return total === null ? null : dht('approvals.pending', { count: total });
  });
}
