/** The dashboard hero (mobile AdminHomeHeroCard): greeting, last successful read and Refresh. */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';

@Component({
  selector: 'tohfa-home-hero',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./home-widgets.css'],
  styles: [
    `
      .hero {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-14);
      }

      .hero-greeting {
        margin: 0 0 var(--space-4);
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    <section class="hw-card hero">
      <div>
        <h2 class="hero-greeting" data-testid="dashboard.greeting">{{ home.greeting() }}</h2>
        <p class="hw-note" role="status">{{ home.lastUpdated() }}</p>
      </div>
      <button type="button" class="hw-btn" data-testid="dashboard.refresh" [attr.aria-label]="t('refresh.label')" [disabled]="home.loading()" (click)="home.load()">
        <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
        {{ home.loading() ? t('refreshing') : t('refresh') }}
      </button>
    </section>
  `,
})
export class HomeHeroComponent {
  protected readonly home = inject(DashboardHomeService);
  protected readonly t = dht;
}
