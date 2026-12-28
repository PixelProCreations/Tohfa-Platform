/** Quick Access: the mobile shortcuts, without the ones the caller cannot open. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { quickActions } from '../dashboard-home-links.logic';
import { dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';

@Component({
  selector: 'tohfa-home-quick-actions',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./home-widgets.css'],
  styles: [
    `
      .qa-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
        gap: var(--space-10);
      }

      .qa {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-12) var(--space-8);
        border: var(--border-card);
        border-radius: var(--r-md);
        color: inherit;
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        text-align: center;
        text-decoration: none;
      }

      .qa:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
      }
    `,
  ],
  template: `
    @if (actions().length > 0) {
      <section class="hw-card">
        <div class="hw-head">
          <h3 class="hw-title">{{ t('quick.section') }}</h3>
        </div>
        <div class="qa-grid">
          @for (action of actions(); track action.id) {
            <a class="qa" [routerLink]="action.link.path" [queryParams]="action.link.query ?? null" [attr.data-testid]="'dashboard.quick.' + action.id">
              <span class="hw-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ action.icon }}</span></span>
              {{ action.label }}
            </a>
          }
        </div>
      </section>
    }
  `,
})
export class HomeQuickActionsComponent {
  protected readonly t = dht;
  private readonly home = inject(DashboardHomeService);
  protected readonly actions = computed(() => quickActions(this.home.access));
}
