/**
 * Small pieces the content screens share: the dotted metadata card (mobile MetaCard), the
 * approve / reject prompt (useReviewActions' Alert with three buttons) and the success notice
 * (mobile's success Alert, shown only after the write settled).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import type { MetaRow } from './community.logic';
import { COMMUNITY_STRINGS } from './community.strings';

@Component({
  selector: 'tohfa-ck-meta-card',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <section class="ck-panel">
      <div *ngIf="title" class="ck-panel-head">
        <h2><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ title }}</h2>
      </div>
      <div class="ck-panel-body">
        <div *ngFor="let row of rows; trackBy: trackRow" class="kv">
          <span class="kv-label">{{ s[row.labelKey] }}</span>
          <span class="kv-value">{{ row.value }}</span>
        </div>
      </div>
    </section>
  `,
})
export class ContentMetaCardComponent {
  @Input({ required: true }) rows: readonly MetaRow[] = [];
  @Input() title = '';
  readonly s = COMMUNITY_STRINGS;
  trackRow(_: number, row: MetaRow): string {
    return row.labelKey;
  }
}

/** The review decision prompt: Approve / Reject / Cancel. It never touches isPublished. */
@Component({
  selector: 'tohfa-ck-review-prompt',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <div *ngIf="open" class="ck-overlay" (click)="cancel.emit()">
      <div class="ck-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="ck-dialog-head">
          <h2>{{ s['community.review.prompt.title'] }}</h2>
          <button type="button" class="ck-dialog-close" [attr.aria-label]="s['community.action.cancel']" (click)="cancel.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <p>{{ s['community.review.prompt.message'] }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="cancel.emit()">{{ s['community.action.cancel'] }}</button>
          <button type="button" class="btn btn-danger" (click)="decide.emit('REJECTED')">{{ s['community.review.reject'] }}</button>
          <button type="button" class="btn btn-primary" (click)="decide.emit('APPROVED')">{{ s['community.review.approve'] }}</button>
        </div>
      </div>
    </div>
  `,
})
export class ReviewPromptComponent {
  @Input() open = false;
  @Output() readonly decide = new EventEmitter<'APPROVED' | 'REJECTED'>();
  @Output() readonly cancel = new EventEmitter<void>();
  readonly s = COMMUNITY_STRINGS;
}

/** A settled write's confirmation (mobile Alert.alert(title, message) with OK). */
@Component({
  selector: 'tohfa-ck-notice',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  template: `
    <div *ngIf="message !== null" class="ck-overlay">
      <div class="ck-dialog" role="alertdialog" aria-modal="true">
        <div class="ck-dialog-head">
          <h2>{{ title }}</h2>
        </div>
        <p>{{ message }}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="closed.emit()">{{ s['community.action.ok'] }}</button>
        </div>
      </div>
    </div>
  `,
})
export class ContentNoticeComponent {
  @Input() title = '';
  /** null hides the notice. */
  @Input() message: string | null = null;
  @Output() readonly closed = new EventEmitter<void>();
  readonly s = COMMUNITY_STRINGS;
}
