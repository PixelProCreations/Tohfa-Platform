/** The card the three Home previews share: loading, error with retry, empty, or up to 3 rows. */
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ApprovalTone } from '../../approvals/approvals.logic';
import { linkFor, type HomeLink } from '../dashboard-home-links.logic';
import { dht, type HomeBlock, type HomeRow } from '../dashboard-home.logic';
import { DashboardHomeService } from '../dashboard-home.service';

export interface PreviewRow extends HomeRow {
  category?: string;
  badgeLabel?: string;
  tone?: ApprovalTone;
}

@Component({
  selector: 'tohfa-home-preview-list',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./home-widgets.css'],
  styles: [
    `
      .rows {
        margin: 0;
        padding: 0;
        list-style: none;
      }

      li + li {
        border-top: 1px solid var(--tohfa-divider);
      }

      .row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: var(--space-10);
        padding: var(--space-10) 0;
        color: inherit;
        text-decoration: none;
      }

      a.row:hover .row-title {
        color: var(--tohfa-brown);
      }

      .row-text {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .row-title {
        font-size: var(--fs-body);
        font-weight: var(--fw-semi);
      }

      .row-meta {
        font-weight: var(--fw-regular);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
    `,
  ],
  template: `
    <section class="hw-card" [attr.aria-label]="heading()" [attr.aria-busy]="state() === 'loading'">
      <div class="hw-head">
        <h3 class="hw-title">{{ heading() }}</h3>
        @if (count(); as text) {
          <span class="hw-badge tone-warning">{{ text }}</span>
        }
        @if (link(); as l) {
          <a class="hw-link" [routerLink]="l.path" [queryParams]="l.query ?? null">{{ t('viewAll') }}</a>
        }
      </div>

      @switch (state()) {
        @case ('loading') {
          <p class="hw-note" role="status">{{ t('loading') }}</p>
        }
        @case ('error') {
          <div class="hw-error" role="alert">
            {{ errorText() }}
            <button type="button" class="hw-btn" (click)="home.load()">{{ t('retry') }}</button>
          </div>
        }
        @case ('ready') {
          @if (note(); as text) {
            <p class="hw-warn" role="status">{{ text }}</p>
          }
          <ul class="rows">
            @for (row of rows(); track $index) {
              <li>
                @if (link(); as l) {
                  <a class="row" [routerLink]="l.path" [queryParams]="l.query ?? null"><ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: row }" /></a>
                } @else {
                  <div class="row"><ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: row }" /></div>
                }
              </li>
            }
          </ul>
          @if (rows().length === 0) {
            <p class="hw-note">{{ emptyText() }}</p>
          }
        }
      }
    </section>

    <ng-template #body let-row>
      <span class="row-text">
        @if (row.category) {
          <span class="row-meta">{{ row.category }}</span>
        }
        <span class="row-title">{{ row.title }}</span>
        <span class="row-meta">{{ row.subtitle }} · {{ row.time }}</span>
      </span>
      @if (row.badgeLabel) {
        <span class="hw-badge" [class]="'tone-' + row.tone">{{ row.badgeLabel }}</span>
      }
    </ng-template>
  `,
})
export class HomePreviewListComponent {
  protected readonly home = inject(DashboardHomeService);
  protected readonly t = dht;

  readonly heading = input.required<string>();
  readonly state = input.required<HomeBlock<unknown>['state']>();
  readonly rows = input.required<readonly PreviewRow[]>();
  /** Where "View all" and the rows go, as on mobile; not offered when the caller cannot open it. */
  readonly target = input.required<HomeLink>();
  readonly emptyText = input.required<string>();
  readonly errorText = input.required<string>();
  readonly count = input<string | null>(null);
  readonly note = input<string | null>(null);

  protected readonly link = computed(() => linkFor(this.target(), this.home.access));
}
