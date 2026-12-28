/**
 * Payout Processing (mobile PayoutProcessingScreen, BR-31). Mobile opens it from the quick action without a payout, so
 * there is never anything to approve here and both buttons stay disabled; a payout is approved on Finance & Business.
 */
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { ft } from './finance.strings';

@Component({
  selector: 'tohfa-fin-payout-processing',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.processing.title')" [subtitle]="t('finance.web.processing.subtitle')"></tohfa-fin-header>
    <section class="card">
      <div class="row-between">
        <p class="fin-hero">{{ dash }}</p>
        <tohfa-fin-badge [label]="t('finance.web.processing.badge')" tone="warn"></tohfa-fin-badge>
      </div>
      <p class="caption">{{ dash }}</p>
      <ol class="fin-steps">
        <li><span class="name">{{ t('wiringPayouts.payoutProcessing.initiatedBy', { who: dash }) }}</span><span class="pc-line">{{ dash }}</span></li>
        <li><span class="name">{{ t('finance.web.processing.awaiting') }}</span><span class="pc-line">{{ t('finance.web.processing.notSelf') }}</span></li>
      </ol>
    </section>
    <p class="ck-note ck-note-info">{{ t('finance.web.processing.note') }}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" disabled data-testid="finance.processing.approve">{{ t('finance.web.processing.approve') }}</button>
      <button type="button" class="btn" disabled data-testid="finance.processing.return">{{ t('finance.web.processing.return') }}</button>
    </div>
    <p class="caption" data-testid="finance.processing.noPayout">{{ t('payoutProcessing.noPayout') }}</p>
  `,
})
export class FinancePayoutProcessingComponent {
  readonly t = ft;
  readonly dash = NO_VALUE;
}
