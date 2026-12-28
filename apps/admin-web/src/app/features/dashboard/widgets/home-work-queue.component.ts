/** Work Queue preview: the caller's 3 newest open tasks. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { HOME_LINKS } from '../dashboard-home-links.logic';
import { dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';
import { HomePreviewListComponent } from './home-preview-list.component';

@Component({
  selector: 'tohfa-home-work-queue',
  standalone: true,
  imports: [HomePreviewListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-home-preview-list
      [heading]="t('workQueue.section')"
      [state]="block().state"
      [rows]="block().value ?? []"
      [target]="target"
      [emptyText]="t('workQueue.empty')"
      [errorText]="t('workQueue.error')"
    />
  `,
})
export class HomeWorkQueueComponent {
  protected readonly t = dht;
  protected readonly target = HOME_LINKS.workQueue;
  private readonly home = inject(DashboardHomeService);
  protected readonly block = computed(() => this.home.figures().workQueue);
}
