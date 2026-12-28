/** Recent Activity preview: the 3 newest audit log entries. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { HOME_LINKS } from '../dashboard-home-links.logic';
import { dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';
import { HomePreviewListComponent } from './home-preview-list.component';

@Component({
  selector: 'tohfa-home-activity',
  standalone: true,
  imports: [HomePreviewListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-home-preview-list
      [heading]="t('activity.section')"
      [state]="block().state"
      [rows]="block().value ?? []"
      [target]="target"
      [emptyText]="t('activity.empty')"
      [errorText]="t('activity.error')"
    />
  `,
})
export class HomeActivityComponent {
  protected readonly t = dht;
  protected readonly target = HOME_LINKS.activity;
  private readonly home = inject(DashboardHomeService);
  protected readonly block = computed(() => this.home.figures().recentActivity);
}
