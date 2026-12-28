/**
 * The dashboard Home, composed as the Super Admin mobile Home (origin/Dev:
 * apps/mobile/src/roles/admin/screens/dashboard/SuperAdminDashboardScreen.tsx). Every figure comes
 * from DashboardHomeService; the preview cards the caller may not read are left out.
 */
import { ChangeDetectionStrategy, Component, type OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { skip } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { dht } from './dashboard-home.logic';
import { DashboardHomeService } from './dashboard-home.service';
import { MarketControlCardComponent, type MarketCardRequest } from './market-control/market-control-card.component';
import { HomeActivityComponent } from './widgets/home-activity.component';
import { HomeApprovalsComponent } from './widgets/home-approvals.component';
import { HomeHeroComponent } from './widgets/home-hero.component';
import { HomeKpisComponent } from './widgets/home-kpis.component';
import { HomeQuickActionsComponent } from './widgets/home-quick-actions.component';
import { HomeWorkQueueComponent } from './widgets/home-work-queue.component';

const MARKET_REQUESTS: readonly MarketCardRequest[] = ['market-schedule', 'market-schedule-open', 'market-schedule-close', 'market-close'];

@Component({
  selector: 'tohfa-dashboard',
  standalone: true,
  imports: [
    HomeActivityComponent,
    HomeApprovalsComponent,
    HomeHeroComponent,
    HomeKpisComponent,
    HomeQuickActionsComponent,
    HomeWorkQueueComponent,
    MarketControlCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }

      .page-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-12);
      }

      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }

      .page-date {
        margin: 0;
        font-size: var(--fs-body);
        color: var(--tohfa-slate);
      }

      .cards {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: var(--space-14);
      }
    `,
  ],
  template: `
    <header class="page-header">
      <h1 class="page-title">{{ t('title') }}</h1>
      <p class="page-date">{{ home.today() }}</p>
    </header>

    <tohfa-home-hero />
    <tohfa-home-kpis />

    <div class="cards">
      <tohfa-market-control-card [request]="marketRequest()" />
      <tohfa-home-quick-actions />
    </div>

    <div class="cards">
      @if (shows().workQueue) {
        <tohfa-home-work-queue />
      }
      @if (shows().approvals) {
        <tohfa-home-approvals />
      }
      @if (shows().activity) {
        <tohfa-home-activity />
      }
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly home = inject(DashboardHomeService);
  protected readonly t = dht;

  /** A `?modal=market-...` link, answered by the card. Null until the params are read. */
  readonly marketRequest = signal<MarketCardRequest | null>(null);

  protected readonly shows = computed(() => {
    const { workQueue, approvals, recentActivity } = this.home.figures();
    return {
      workQueue: workQueue.state !== 'ungated',
      approvals: approvals.state !== 'ungated',
      activity: recentActivity.state !== 'ungated',
    };
  });

  constructor() {
    // The shell's role switch keeps this page open, and its figures belong to the previous role.
    toObservable(inject(RbacService).activeRoles)
      .pipe(skip(1), takeUntilDestroyed())
      .subscribe(() => this.home.load());
  }

  ngOnInit(): void {
    this.home.load();

    this.route.queryParams.subscribe((params) => {
      if (params['modal'] === 'work-queue') {
        // The modal is retired; replaceUrl so browser Back does not bounce through the old link.
        void this.router.navigate(['/notifications/tasks'], { replaceUrl: true });
      } else if (params['modal'] === 'alert-thresholds') {
        void this.router.navigate(['/reports'], { queryParams: { view: 'alert-thresholds' }, replaceUrl: true });
      } else if (MARKET_REQUESTS.some((r) => r === params['modal'])) {
        this.marketRequest.set(params['modal'] as MarketCardRequest);
      }
    });
  }
}
