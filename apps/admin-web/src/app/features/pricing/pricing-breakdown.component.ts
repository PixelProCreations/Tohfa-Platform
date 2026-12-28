/**
 * Markup & Pricing Breakdown (mobile MarkupBreakdownScreen). Only the retail price, its ceiling and the markup % have
 * a source; every other figure is the dash, as on mobile, because the markup formula is not defined yet.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { PricingEmptyComponent, PricingHeaderComponent } from './pricing-parts.component';
import { markupAccess, markupView, type MarkupScreenView } from './pricing-retail.logic';
import { PricingStore } from './pricing.store';
import { prt, type PricingStringKey } from './pricing.strings';

interface Line {
  label: PricingStringKey;
  value: string;
}

function linesOf(view: MarkupScreenView): { inputs: Line[]; flow: (Line & { op: PricingStringKey | null })[]; expenses: Line[] } {
  return {
    inputs: [
      { label: 'pricingRetail.markup.inputs.purchase', value: view.purchasePrice },
      { label: 'pricingRetail.markup.inputs.costComponents', value: view.costComponents },
      { label: 'pricingRetail.markup.inputs.markup', value: view.markup },
      { label: 'pricingRetail.markup.inputs.retail', value: view.retail },
      { label: 'pricingRetail.markup.inputs.ceiling', value: view.ceiling },
    ],
    flow: [
      { op: null, label: 'pricingRetail.markup.flow.purchase', value: view.purchasePrice },
      { op: 'pricingRetail.markup.flow.plus', label: 'pricingRetail.markup.flow.markup', value: view.markup },
      { op: 'pricingRetail.markup.flow.plus', label: 'pricingRetail.markup.flow.expenses', value: view.expenses },
      { op: 'pricingRetail.markup.flow.equals', label: 'pricingRetail.markup.flow.retail', value: view.retail },
      { op: 'pricingRetail.markup.flow.minus', label: 'pricingRetail.markup.flow.discount', value: view.customerDiscount },
      { op: 'pricingRetail.markup.flow.equals', label: 'pricingRetail.markup.flow.final', value: view.finalPrice },
    ],
    expenses: [
      { label: 'pricingRetail.markup.expenses.freight', value: view.freight },
      { label: 'pricingRetail.markup.expenses.loading', value: view.loading },
      { label: 'pricingRetail.markup.expenses.unloading', value: view.unloading },
    ],
  };
}

@Component({
  selector: 'tohfa-pr-breakdown',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingRetail.markup.title')" [subtitle]="view()?.title ?? null"></tohfa-pr-header>
    @if (view(); as v) {
      @if (lines(); as l) {
        <div class="grid-2 pr-block">
          <section class="card">
            <h2 class="name">{{ t('pricingRetail.markup.inputs.heading') }}</h2>
            @for (line of l.inputs; track line.label) {
              <div class="kv">
                <span class="kv-label">{{ t(line.label) }}</span>
                <span class="kv-value">{{ line.value }}</span>
              </div>
            }
          </section>
          <section class="card pc-flush">
            <h2 class="name">{{ t('pricingRetail.markup.calc.heading') }}</h2>
            <p class="caption">{{ t('pricingRetail.markup.calc.notice') }}</p>
            <div class="kv pr-block">
              <span class="kv-label">{{ t('pricingRetail.markup.calc.validation') }}</span>
              <span class="kv-value" [class.error-text]="v.validationAbove">{{ v.validation }}</span>
            </div>
            <h2 class="name">{{ t('pricingRetail.markup.expenses.heading') }}</h2>
            @for (line of l.expenses; track line.label) {
              <div class="kv">
                <span class="kv-label">{{ t(line.label) }}</span>
                <span class="kv-value">{{ line.value }}</span>
              </div>
            }
          </section>
        </div>
        <section class="card">
          <h2 class="name pr-block">{{ t('pricingRetail.markup.flow.heading') }}</h2>
          <div class="pr-flow">
            @for (step of l.flow; track step.label; let last = $last) {
              @if (step.op; as op) {
                <span class="pr-flow-op">{{ t(op) }}</span>
              }
              <div class="pr-flow-card" [class.final]="last">
                <p class="caption">{{ t(step.label) }}</p>
                <p class="name">{{ step.value }}</p>
              </div>
            }
          </div>
        </section>
      }
      <h2 class="section-title">{{ t('pricingRetail.markup.history.heading') }}</h2>
      <tohfa-pr-empty [title]="t('pricingRetail.markup.history.empty')"></tohfa-pr-empty>
    } @else {
      <tohfa-pr-empty [title]="t('pricingRetail.markup.noRow.title')" [body]="t('pricingRetail.markup.noRow.subtitle')"></tohfa-pr-empty>
    }
  `,
})
export class PricingBreakdownComponent {
  private readonly store = inject(PricingStore);
  readonly view = computed(() => {
    const row = this.store.breakdownRow();
    return row === null ? null : markupView(row, markupAccess(this.store.can));
  });
  readonly lines = computed(() => {
    const view = this.view();
    return view === null ? null : linesOf(view);
  });
  readonly t = prt;
}
