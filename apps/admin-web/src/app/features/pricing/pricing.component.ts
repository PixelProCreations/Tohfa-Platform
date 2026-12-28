/**
 * Market & Pricing host (`/pricing?tab=...`): the Super Admin mobile PricingFlow (origin/Dev). It picks the view,
 * refuses one the caller holds no docs/rbac.json code for (nothing is requested then), and draws the module's dialogs.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { PricingBreakdownComponent } from './pricing-breakdown.component';
import { PricingBulkComponent } from './pricing-bulk.component';
import { PricingCeilingsComponent } from './pricing-ceilings.component';
import { PricingEditRetailComponent } from './pricing-edit-retail.component';
import { PricingHistoryComponent } from './pricing-history.component';
import { PricingHomeComponent } from './pricing-home.component';
import { PricingListingsComponent } from './pricing-listings.component';
import { PricingDeniedComponent } from './pricing-parts.component';
import { PricingRetailComponent } from './pricing-retail.component';
import { PricingSetCeilingComponent } from './pricing-set-ceiling.component';
import { canOpen, type PricingView } from './pricing-views.logic';
import { PricingNav } from './pricing.nav';
import { PricingStore } from './pricing.store';

const VIEWS: Readonly<Record<PricingView, Type<unknown>>> = {
  home: PricingHomeComponent,
  'fair-prices': PricingCeilingsComponent,
  'set-ceiling': PricingSetCeilingComponent,
  'bulk-update': PricingBulkComponent,
  'retail-prices': PricingRetailComponent,
  'edit-retail': PricingEditRetailComponent,
  breakdown: PricingBreakdownComponent,
  history: PricingHistoryComponent,
  listings: PricingListingsComponent,
};

@Component({
  selector: 'tohfa-pricing',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [PricingStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    @for (screen of screens(); track screen.key) {
      <ng-container *ngComponentOutlet="screen.component"></ng-container>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        @if (d.message) {
          <p class="ck-note" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        }
        <div class="btn-row">
          @if (d.cancelLabel) {
            <button type="button" class="btn" (click)="dialogs.dismiss()">{{ d.cancelLabel }}</button>
          }
          <button type="button" class="btn btn-primary" data-autofocus data-testid="pricing.dialog.confirm" (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class PricingComponent {
  private readonly nav = inject(PricingNav);
  private readonly store = inject(PricingStore);
  readonly dialogs = inject(ProduceDialogs);

  /** Keyed by the whole target, so a form is never reused with another crop's values. */
  readonly screens = computed(() => {
    const { view, cropId, grade } = this.nav.target();
    const component = canOpen(view, this.store.can) ? VIEWS[view] : PricingDeniedComponent;
    return [{ key: `${view}:${cropId ?? ''}:${grade ?? ''}`, component }];
  });
}
