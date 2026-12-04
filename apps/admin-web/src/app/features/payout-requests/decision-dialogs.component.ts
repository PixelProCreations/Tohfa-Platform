/**
 * The two decision popups of design 56:
 * - SA-M11-S10a "Decision Submitted Successfully!" (OK, View Request Details)
 * - SA-M11-S10b "Payout Rejected" (Back to Approvals Inbox)
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';

export type DecisionSummary = {
  requestId: string;
  farmer: string;
  amount: string;
  decisionDate: string;
  decidedBy: string;
};

export const DIALOG_STYLES = `
  .tohfa-dialog-scrim { background: color-mix(in srgb, var(--tohfa-ink) 45%, transparent); padding: var(--space-16); }
  .tohfa-dialog {
    position: relative;
    max-height: calc(100vh - var(--space-32));
    overflow: auto;
    font-family: var(--font);
    color: var(--tohfa-ink);
    text-align: center;
  }
  .close {
    position: absolute;
    top: var(--space-14);
    right: var(--space-14);
    display: inline-flex;
    background: none;
    border: none;
    color: var(--tohfa-slate);
    cursor: pointer;
  }
  .close .material-symbols-outlined { font-size: var(--icon-dialog-close); }
  .hero {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: calc(var(--space-28) * 2);
    height: calc(var(--space-28) * 2);
    border-radius: var(--r-circle);
  }
  .hero .material-symbols-outlined { font-size: var(--icon-dialog-hero); }
  .hero.ok { background: var(--ok-bg); color: var(--ok); }
  .hero.err { background: var(--err-bg); color: var(--err); }
  h2 { margin: var(--space-12) 0 var(--space-6); font-size: var(--fs-page); font-weight: var(--fw-xbold); }
  .sub { margin: 0 0 var(--space-16); font-size: var(--fs-dense); color: var(--tohfa-slate); }
  .summary {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-14);
    padding: var(--space-16);
    border-radius: var(--r-md);
    text-align: left;
  }
  .summary.ok { background: var(--ok-bg); border: 1px solid var(--ok-bd); }
  .item { display: flex; gap: var(--space-8); align-items: flex-start; }
  .item > .material-symbols-outlined { font-size: var(--icon-btn); color: var(--tohfa-slate); }
  .item .k { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
  .item .v { display: block; font-size: var(--fs-cell); font-weight: var(--fw-xbold); }
  .v.ok { color: var(--ok); }
  .rows {
    margin: 0;
    padding: var(--space-8) var(--space-14);
    border: 1px solid var(--tohfa-border);
    border-radius: var(--r-md);
    background: var(--tohfa-page);
    text-align: left;
  }
  .rows div { display: flex; justify-content: space-between; padding: var(--space-6) 0; font-size: var(--fs-badge); }
  .rows dt { color: var(--tohfa-slate); }
  .rows dd { margin: 0; font-weight: var(--fw-xbold); }
  .rows dd.amber { color: var(--tohfa-amber); }
  .rows dd.err { color: var(--err); }
  .info {
    display: flex;
    gap: var(--space-8);
    margin-top: var(--space-14);
    padding: var(--space-10) var(--space-12);
    border-radius: var(--r-sm);
    background: var(--info-bg);
    color: var(--info);
    font-size: var(--fs-badge);
    text-align: left;
  }
  .info .material-symbols-outlined { font-size: var(--icon-btn); }
  .info span:last-child { color: var(--tohfa-ink); }
  .t-ok { color: var(--ok) !important; }
  .buttons { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-12); margin-top: var(--space-18); }
  .buttons.one { grid-template-columns: 1fr; }
  .buttons .material-symbols-outlined { font-size: var(--icon-row-action); }
`;

@Component({
  selector: 'tohfa-decision-submitted-dialog',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [DIALOG_STYLES],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <section class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-ok-title" (click)="$event.stopPropagation()">
        <button type="button" class="close" (click)="closed.emit()" [attr.aria-label]="S.CLOSE">
          <span class="material-symbols-outlined">close</span>
        </button>
        <span class="hero ok" aria-hidden="true"><span class="material-symbols-outlined">check_circle</span></span>
        <h2 id="dlg-ok-title">{{ S.DECISION_SUBMITTED_TITLE }}</h2>
        <p class="sub">{{ S.DECISION_SUBMITTED_SUB }}</p>
        <div class="summary ok">
          <div class="item">
            <span class="material-symbols-outlined" aria-hidden="true">description</span>
            <span><span class="k">{{ S.REQUEST_ID }}</span><span class="v">{{ summary.requestId }}</span></span>
          </div>
          <div class="item">
            <span class="material-symbols-outlined t-ok" aria-hidden="true">check_circle</span>
            <span><span class="k">{{ S.DECISION }}</span><span class="v ok">{{ S.STATUS.APPROVED }}</span></span>
          </div>
          <div class="item">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
            <span><span class="k">{{ S.FARMER }}</span><span class="v">{{ summary.farmer }}</span></span>
          </div>
          <div class="item">
            <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <span><span class="k">{{ S.DECISION_DATE }}</span><span class="v">{{ summary.decisionDate }}</span></span>
          </div>
          <div class="item">
            <span class="material-symbols-outlined" aria-hidden="true">payments</span>
            <span><span class="k">{{ S.REQUESTED_AMOUNT }}</span><span class="v">{{ summary.amount }}</span></span>
          </div>
          <div class="item">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
            <span><span class="k">{{ S.DECIDED_BY }}</span><span class="v">{{ summary.decidedBy }}</span></span>
          </div>
        </div>
        <p class="info">
          <span class="material-symbols-outlined" aria-hidden="true">info</span>
          <span>{{ S.DECISION_NEXT_STEP }}</span>
        </p>
        <div class="buttons">
          <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="ok.emit()">{{ S.OK }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="viewDetails.emit()">
            {{ S.VIEW_REQUEST_DETAILS }}<span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>
          </button>
        </div>
      </section>
    </div>
  `,
})
export class DecisionSubmittedDialogComponent {
  protected readonly S = S;
  @Input({ required: true }) summary!: DecisionSummary;
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly ok = new EventEmitter<void>();
  @Output() readonly viewDetails = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}

@Component({
  selector: 'tohfa-payout-rejected-dialog',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [DIALOG_STYLES],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <section class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-rej-title" (click)="$event.stopPropagation()">
        <button type="button" class="close" (click)="closed.emit()" [attr.aria-label]="S.CLOSE">
          <span class="material-symbols-outlined">close</span>
        </button>
        <span class="hero err" aria-hidden="true"><span class="material-symbols-outlined">cancel</span></span>
        <h2 id="dlg-rej-title">{{ S.REJECTED_TITLE }}</h2>
        <p class="sub">{{ S.REJECTED_SUB }}</p>
        <dl class="rows">
          <div><dt>{{ S.REQUEST_ID }}</dt><dd>{{ summary.requestId }}</dd></div>
          <div><dt>{{ S.FARMER }}</dt><dd>{{ summary.farmer }}</dd></div>
          <div><dt>{{ S.REQUESTED_AMOUNT }}</dt><dd class="amber">{{ summary.amount }}</dd></div>
          <div><dt>{{ S.STATUS_LABEL }}</dt><dd class="err">• {{ S.STATUS.REJECTED }}</dd></div>
        </dl>
        <div class="buttons one">
          <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="back.emit()">{{ S.BACK_TO_APPROVALS }}</button>
        </div>
      </section>
    </div>
  `,
})
export class PayoutRejectedDialogComponent {
  protected readonly S = S;
  @Input({ required: true }) summary!: DecisionSummary;
  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly back = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
