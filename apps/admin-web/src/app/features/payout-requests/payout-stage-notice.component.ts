/**
 * Shown when the payout's status no longer matches the screen (e.g. opening the review screen of a
 * payout already approved): explains it and links to the screen the payout now belongs on.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { homeStage, stageAllows, stagePath, type PayoutRequestStatus, type PayoutStage } from './payout-requests.logic';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';

@Component({
  selector: 'tohfa-payout-stage-notice',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: contents; }
      .tohfa-banner { justify-content: space-between; flex-wrap: wrap; }
      a { color: var(--tohfa-brown); font-weight: var(--fw-bold); }
    `,
  ],
  template: `
    <div class="tohfa-banner tohfa-banner-info" role="status" *ngIf="!stageAllows(stage, status) && homeStage(status) !== stage">
      <span>{{ S.stageNotice(S.STATUS[status]) }}</span>
      <a [routerLink]="stagePath(id, homeStage(status))">{{ S.GO_TO_CURRENT }} · {{ S.STAGE[homeStage(status)] }}</a>
    </div>
  `,
})
export class PayoutStageNoticeComponent {
  protected readonly S = S;
  protected readonly stageAllows = stageAllows;
  protected readonly stagePath = stagePath;
  protected readonly homeStage = homeStage;
  @Input({ required: true }) id = '';
  @Input({ required: true }) stage: PayoutStage = 'details';
  @Input({ required: true }) status: PayoutRequestStatus = 'APPROVED';
}
