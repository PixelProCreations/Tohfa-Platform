/** The 8 platform KPI tiles. An unknown figure is a muted dash; a tile the caller cannot open is not a link. */
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { hasKpiError, homeKpiTiles } from '../dashboard-home-links.logic';
import { dht } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';

@Component({
  selector: 'tohfa-home-kpis',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./home-widgets.css'],
  styles: [
    `
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
      }

      @media (max-width: 1100px) {
        .kpi-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .kpi {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        color: inherit;
        text-decoration: none;
      }

      a.kpi:hover {
        border-color: var(--tohfa-amber);
      }

      .kpi.disabled {
        background: var(--tohfa-disabled-bg);
        color: var(--tohfa-disabled-fg);
      }

      .kpi.disabled .hw-chip {
        background: transparent;
        color: inherit;
      }

      .kpi-text {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: 0;
      }

      .kpi-value {
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        line-height: 1;
      }

      .kpi-value.unknown {
        color: var(--tohfa-muted);
      }

      .kpi-label {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
        text-transform: uppercase;
        color: var(--tohfa-slate);
      }

      .kpi.disabled .kpi-label {
        color: inherit;
      }

      .hw-error {
        margin-top: var(--space-10);
      }
    `,
  ],
  template: `
    <section [attr.aria-label]="t('kpi.section')">
      <div class="kpi-grid">
        @for (tile of tiles(); track tile.id) {
          @if (tile.link; as link) {
            <a class="hw-card kpi" [routerLink]="link.path" [queryParams]="link.query ?? null" [attr.aria-busy]="tile.state === 'loading'" [attr.data-testid]="'dashboard.kpi.' + tile.id">
              <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: tile }" />
            </a>
          } @else {
            <div class="hw-card kpi" [class.disabled]="tile.state === 'ungated'" [attr.aria-busy]="tile.state === 'loading'" [attr.data-testid]="'dashboard.kpi.' + tile.id">
              <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: tile }" />
            </div>
          }
        }
      </div>
      @if (failed()) {
        <div class="hw-error" role="alert">
          {{ t('kpi.error') }}
          <button type="button" class="hw-btn" (click)="home.load()">{{ t('retry') }}</button>
        </div>
      }
    </section>

    <ng-template #body let-tile>
      <span class="hw-chip" [class]="'tone-' + tile.tone"><span class="material-symbols-outlined" aria-hidden="true">{{ tile.icon }}</span></span>
      <span class="kpi-text">
        <span class="kpi-value" [class.unknown]="!tile.known">{{ tile.value }}</span>
        <span class="kpi-label">{{ tile.label }}</span>
      </span>
    </ng-template>
  `,
})
export class HomeKpisComponent {
  protected readonly home = inject(DashboardHomeService);
  protected readonly t = dht;
  protected readonly tiles = computed(() => homeKpiTiles(this.home.figures(), this.home.access));
  protected readonly failed = computed(() => hasKpiError(this.home.figures()));
}
