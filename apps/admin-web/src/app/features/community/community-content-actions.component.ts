/**
 * The docked footer of the two content screens (mobile ContentItemDetailScreen /
 * ContentPendingReviewScreen footers, with useReviewActions):
 *   variant 'reviewer'  review button + Publish / Unpublish + Cancel (mobile Super Admin footer,
 *                       and the whole ContentPendingReviewScreen footer)
 *   variant 'standard'  View chat + the review button only when it has something to send + Cancel
 * Publish is PATCH isPublished on the item's own resource (learning.admin.manage, BR-59d / BR-59l);
 * the review button is POST submit-review (learning.admin.manage) or, for a reviewer, the
 * approve / reject prompt then POST review (learning.content.review), BR-59t. The two axes never
 * touch each other. Success notices appear only after the write settled; failures render inline.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { errorMessage } from '../customers/customers.logic';
import { ContentNoticeComponent, ReviewPromptComponent } from './community-content-parts.component';
import type { ContentItemState } from './community-content.data';
import { publishSuccessKey, reviewPressOutcome } from './community-content.logic';
import { COMMUNITY_CONTENT_STRINGS } from './community-content.strings';
import { publishAction, reviewAction, reviewSuccessKey, type Can } from './community.logic';
import { COMMUNITY_STRINGS, ct, type CommunityStringKey } from './community.strings';

@Component({
  selector: 'tohfa-ck-content-actions',
  standalone: true,
  imports: [CommonModule, ReviewPromptComponent, ContentNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [
    `
      .ck-form-footer {
        flex-direction: column;
        align-items: stretch;
      }
    `,
  ],
  template: `
    <footer class="ck-form-footer">
      <p *ngIf="variant === 'reviewer' && publish().noteKey !== null" class="ck-note ck-note-unavailable">
        {{ s[publish().noteKey!] }}
      </p>
      <p *ngIf="failed(state.reviewError())" class="ck-note ck-note-error" role="alert">{{ errorText(state.reviewError()) }}</p>
      <p *ngIf="variant === 'reviewer' && failed(state.publishError())" class="ck-note ck-note-error" role="alert">
        {{ errorText(state.publishError()) }}
      </p>

      <div class="btn-row">
        <button *ngIf="variant === 'standard'" type="button" class="btn btn-primary" (click)="viewChat.emit()">{{ c.viewChat }}</button>
        <button
          *ngIf="variant === 'reviewer' || review().kind !== 'none'"
          type="button"
          class="btn"
          [class.btn-primary]="variant === 'reviewer'"
          [disabled]="reviewDisabled()"
          [attr.aria-busy]="state.reviewing()"
          (click)="onReview()"
        >
          {{ state.reviewing() ? s['community.action.saving'] : ct(review().labelKey) }}
        </button>
        <button
          *ngIf="variant === 'reviewer'"
          type="button"
          class="btn"
          [disabled]="publishDisabled()"
          [attr.aria-busy]="state.publishing()"
          (click)="onPublish()"
        >
          {{ state.publishing() ? s['community.action.saving'] : ct(publish().labelKey) }}
        </button>
        <button type="button" class="btn" (click)="cancel.emit()">{{ c.cancel }}</button>
      </div>
    </footer>

    <tohfa-ck-review-prompt [open]="decideOpen()" (cancel)="decideOpen.set(false)" (decide)="onDecide($event)"></tohfa-ck-review-prompt>
    <tohfa-ck-notice [title]="s['community.publish.success.title']" [message]="notice()" (closed)="closeNotice()"></tohfa-ck-notice>
  `,
})
export class ContentActionsComponent {
  @Input({ required: true }) state!: ContentItemState;
  @Input({ required: true }) can: Can = undefined;
  /** learning.admin.manage: Publish needs it (mobile `!allowed` disables it). */
  @Input() allowed = false;
  @Input() variant: 'reviewer' | 'standard' = 'reviewer';
  @Output() readonly cancel = new EventEmitter<void>();
  @Output() readonly viewChat = new EventEmitter<void>();
  /** A publish / unpublish settled and its notice was acknowledged. */
  @Output() readonly published = new EventEmitter<void>();

  readonly s = COMMUNITY_STRINGS;
  readonly c = COMMUNITY_CONTENT_STRINGS;
  readonly ct = (key: CommunityStringKey): string => ct(key);

  readonly decideOpen = signal(false);
  readonly notice = signal<string | null>(null);
  private noticeFromPublish = false;

  readonly publish = computed(() => publishAction(this.state.content()));
  readonly review = computed(() => reviewAction(this.state.content(), this.can));
  readonly publishDisabled = computed(() => this.publish().disabled || this.state.publishing() || !this.allowed);
  readonly reviewDisabled = computed(() => this.review().disabled || this.state.reviewing());

  failed(err: unknown): boolean {
    return err !== null && err !== undefined;
  }

  errorText(err: unknown): string {
    return errorMessage(err);
  }

  onPublish(): void {
    const next = this.publish().nextIsPublished;
    if (next === null || this.publishDisabled()) return;
    this.state.publish(next, () => this.show(ct(publishSuccessKey(next)), true));
  }

  onReview(): void {
    const outcome = reviewPressOutcome(this.review(), this.state.reviewing());
    if (outcome === 'submit') this.state.review('submit', () => this.show(ct(reviewSuccessKey('submit')), false));
    else if (outcome === 'open-decide') this.decideOpen.set(true);
  }

  onDecide(status: 'APPROVED' | 'REJECTED'): void {
    this.decideOpen.set(false);
    // Re-check: the prompt only means something while the item still waits on a decision.
    if (this.review().kind !== 'decide') return;
    this.state.review(status, () => this.show(ct(reviewSuccessKey(status)), false));
  }

  closeNotice(): void {
    this.notice.set(null);
    if (this.noticeFromPublish) {
      this.noticeFromPublish = false;
      this.published.emit();
    }
  }

  private show(message: string, fromPublish: boolean): void {
    this.noticeFromPublish = fromPublish;
    this.notice.set(message);
  }
}
