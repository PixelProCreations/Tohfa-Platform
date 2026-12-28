/** The Reports hub (mobile AdminReportsMainScreen). A card the caller may not open is not drawn. */
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { canOpen, canOpenProfitLoss, type ReportsView } from './reports-views.logic';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

interface HubCard {
  id: ReportsView | 'profit-loss';
  icon: string;
  title: string;
  subtitle: string;
  tag?: string;
}

@Component({
  selector: 'tohfa-rp-home',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.title')" [subtitle]="t('reports.web.home.subtitle')">
      <button type="button" class="btn btn-primary" data-testid="reports.create" (click)="nav.go({ view: 'builder' })">{{ t('reports.web.home.create') }}</button>
    </tohfa-rp-header>

    @if (quick.length > 0) {
      <div class="row-between rp-section">
        <h2 class="section-title">{{ t('reports.web.home.quick') }}</h2>
        <tohfa-fin-badge [label]="t('reports.web.home.live')" tone="ok"></tohfa-fin-badge>
      </div>
      <div class="pc-cards">
        @for (card of quick; track card.id) {
          <button type="button" class="pc-card-button" [attr.data-testid]="'reports.open.' + card.id" (click)="open(card.id)">
            <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ card.icon }}</span></span>
            <span class="pc-card-button-main">
              <span class="row-between">
                <span class="name">{{ card.title }}</span>
                <tohfa-fin-badge [label]="card.tag ?? ''" tone="muted"></tohfa-fin-badge>
              </span>
              <span class="pc-line">{{ card.subtitle }}</span>
            </span>
            <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
          </button>
        }
      </div>
    }

    @if (mayAnalyse) {
      <h2 class="section-title rp-section">{{ t('reports.web.home.analytics') }}</h2>
      <button type="button" class="pc-card-button" data-testid="reports.open.analytics" (click)="open('analytics')">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">bar_chart</span></span>
        <span class="pc-card-button-main">
          <span class="name">{{ t('reports.web.home.analyticsTitle') }}</span>
          <span class="pc-line">{{ t('reports.web.home.analyticsSub') }}</span>
        </span>
        <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
      </button>
    }

    <div class="row-between rp-section">
      <div>
        <h2 class="section-title">{{ t('reports.web.home.recent') }}</h2>
        <p class="caption pc-flush">{{ t('reports.web.home.recentSub') }}</p>
      </div>
      <button type="button" class="link-btn" data-testid="reports.open.recent" (click)="open('recent')">{{ t('reports.web.home.viewAll') }}</button>
    </div>
    <tohfa-pr-empty [title]="t('reports.web.home.recentEmpty')" [body]="t('reports.web.home.recentEmptySub')"></tohfa-pr-empty>

    @if (shortcuts.length > 0) {
      <div class="fin-tiles rp-section">
        @for (card of shortcuts; track card.id) {
          <button type="button" class="fin-tile" [attr.data-testid]="'reports.open.' + card.id" (click)="open(card.id)">
            <span class="material-symbols-outlined" aria-hidden="true">{{ card.icon }}</span>
            <span>{{ card.title }}</span>
          </button>
        }
      </div>
    }
  `,
})
export class ReportsHomeComponent {
  readonly nav = inject(ReportsNav);
  private readonly store = inject(ReportsStore);
  readonly t = rt;

  readonly quick = this.allowed([
    { id: 'profit-loss', icon: 'bar_chart', title: rt('reports.web.home.pl'), subtitle: rt('reports.web.home.plSub'), tag: rt('reports.web.home.plTag') },
    { id: 'farmers', icon: 'groups', title: rt('reports.web.home.farmers'), subtitle: rt('reports.web.home.farmersSub'), tag: rt('reports.web.home.farmersTag') },
    { id: 'warehouse-ops', icon: 'warehouse', title: rt('reports.web.home.warehouse'), subtitle: rt('reports.web.home.warehouseSub'), tag: rt('reports.web.home.warehouseTag') },
    { id: 'operational', icon: 'description', title: rt('reports.web.home.operational'), subtitle: rt('reports.web.home.operationalSub'), tag: rt('reports.web.home.operationalTag') },
  ]);
  readonly mayAnalyse = canOpen('analytics', this.store.can);
  readonly shortcuts = this.allowed([
    { id: 'alerts', icon: 'notifications', title: rt('reports.web.alerts.title'), subtitle: '' },
    { id: 'announcements', icon: 'chat_bubble', title: rt('reports.web.announcements.title'), subtitle: '' },
  ]);

  open(id: HubCard['id']): void {
    if (id === 'profit-loss') this.nav.profitLoss();
    else this.nav.go({ view: id });
  }

  private allowed(cards: readonly HubCard[]): HubCard[] {
    return cards.filter(({ id }) => (id === 'profit-loss' ? canOpenProfitLoss(this.store.can) : canOpen(id, this.store.can)));
  }
}
