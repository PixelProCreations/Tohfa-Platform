/**
 * Farmers Management, Farmer Details, Audit tab: the farmer's completed audits, newest first (mobile
 * FarmerAuditHistoryScreen). GET /v1/admin/audits needs audit.view; the server enforces it and the scope.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { isServerFarmerId, toHistoryRecord, trendText } from '../audits/audits-farmer.logic';
import { PERM, auditQueryParams } from '../audits/audits-views.logic';
import { AuditsService } from '../audits/audits.service';
import { at } from '../audits/audits.strings';
import type { AuditSummaryDto } from '../audits/audits.types';
import { PricingEmptyComponent, PricingGateComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';

const PAGE_LIMIT = 50;

@Component({
  selector: 'tohfa-farmer-audit-tab',
  standalone: true,
  imports: [PricingEmptyComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', '../audits/audits-shared.css'],
  template: `
    <h2 class="section-title">{{ t('admin.audits.dashSchedule.header.auditHistory') }}</h2>
    @if (!allowed) {
      <tohfa-pr-empty [title]="t('admin.audits.management.day.noAccess')"></tohfa-pr-empty>
    } @else {
      <p class="caption">{{ subtitle() }}</p>
      @if (trend(); as text) {
        <p class="ck-note ck-note-info">{{ text }}</p>
      }
      @if (asked() && (!list.loaded() || list.error())) {
        <tohfa-pr-gate class="au-block" [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
      } @else if (records().length === 0) {
        <tohfa-pr-empty [title]="t('admin.audits.management.histScreen.emptyTitle')" [body]="t('admin.audits.management.histScreen.emptyMessage')"></tohfa-pr-empty>
      }
      <div class="stack">
        @for (record of records(); track record.id) {
          <article class="card">
            <button type="button" class="au-open" (click)="open(record.id)">
              <span class="caption">{{ record.meta }}</span>
              <span class="row-between">
                <span class="name">{{ record.title }}</span>
                <span class="badge badge-muted">{{ record.type }}</span>
              </span>
              <span class="caption">{{ record.violations }}</span>
            </button>
          </article>
        }
      </div>
      @if (list.hasMore()) {
        <div class="btn-row"><button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('admin.audits.web.loadMore') }}</button></div>
      }
    }
  `,
})
export class FarmerAuditTabComponent {
  private readonly api = inject(AuditsService);
  private readonly router = inject(Router);
  readonly allowed = inject(RbacService).can(PERM.view);
  readonly t = at;

  readonly farmerId = input.required<string>();
  readonly farmerName = input.required<string>();
  readonly farmerCode = input.required<string>();

  readonly asked = computed(() => this.allowed && isServerFarmerId(this.farmerId()));
  readonly list = new PagedList<AuditSummaryDto>();
  readonly records = computed(() => this.list.items().map(toHistoryRecord));
  readonly trend = computed(() => trendText(this.list.items()));
  readonly subtitle = computed(() =>
    at('admin.audits.management.histScreen.subtitle', { farmer: this.farmerName(), farmId: this.farmerCode(), count: this.records().length }),
  );

  constructor() {
    effect(
      () => {
        const farmerId = this.farmerId();
        if (!this.asked()) return;
        untracked(() =>
          this.list.load((cursor) => this.api.list({ farmerId, status: ['COMPLETED'], sort: '-scheduledFor', limit: PAGE_LIMIT, cursor })),
        );
      },
      { allowSignalWrites: true },
    );
  }

  open(id: string): void {
    void this.router.navigate(['/audits'], { queryParams: auditQueryParams({ view: 'records', id }) });
  }
}
