/**
 * A list of attached documents with View / Download (designs 47, 49, 51, 54). View is emitted so the
 * page opens its viewer popup; Download saves the mock rendering.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import type { MockDocument } from './payout-requests.mock';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';

@Component({
  selector: 'tohfa-payout-documents',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: flex; flex-direction: column; gap: var(--space-10); }
      .doc {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-10) var(--space-12);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
      }
      .pdf {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-28);
        height: var(--space-28);
        border-radius: var(--r-sm);
        background: var(--err-bg);
        color: var(--err);
      }
      .pdf .material-symbols-outlined { font-size: var(--icon-btn); }
      .name {
        margin: 0;
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-decoration: underline;
        overflow-wrap: anywhere;
      }
      .meta { margin: var(--space-4) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-muted); }
      .btns { display: flex; gap: var(--space-8); }
      .link {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        background: none;
        border: none;
        padding: var(--space-4);
        font-family: var(--font);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .link.dl { color: var(--tohfa-brown); }
      .outlined .link {
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        padding: var(--space-4) var(--space-10);
      }
      .link .material-symbols-outlined { font-size: var(--icon-row-action); }
    `,
  ],
  template: `
    <div class="doc" *ngFor="let d of documents">
      <span class="pdf" aria-hidden="true"><span class="material-symbols-outlined">picture_as_pdf</span></span>
      <div>
        <p class="name">{{ d.fileName }}</p>
        <p class="meta">{{ d.sizeLabel }} | {{ S.uploadedOn(d.uploadedAt) }}</p>
      </div>
      <div class="btns" [class.outlined]="outlined">
        <button type="button" class="link" (click)="view.emit(d)" [attr.aria-label]="S.VIEW + ' ' + d.fileName">
          <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ S.VIEW }}
        </button>
        <button type="button" class="link dl" (click)="download.emit(d)" [attr.aria-label]="S.DOWNLOAD + ' ' + d.fileName">
          <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ S.DOWNLOAD }}
        </button>
      </div>
    </div>
  `,
})
export class PayoutDocumentsComponent {
  protected readonly S = S;
  @Input({ required: true }) documents: readonly MockDocument[] = [];
  /** Design 54 draws the buttons boxed. */
  @Input() outlined = false;
  @Output() readonly view = new EventEmitter<MockDocument>();
  @Output() readonly download = new EventEmitter<MockDocument>();
}
