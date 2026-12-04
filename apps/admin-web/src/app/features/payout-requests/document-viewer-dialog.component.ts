/**
 * SA-M11-S14a Bank Transfer Confirmation viewer popup (designs 54 bottom, 55), reused for every
 * payout document. Zoom, page arrows, full width, print and download all work on the mock page.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output, computed, signal } from '@angular/core';
import { documentRows, downloadDocument } from './payout-document-content';
import { formatRupees } from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import type { PayoutRequestView } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { DIALOG_STYLES } from './decision-dialogs.component';

const ZOOM_STEPS = [50, 75, 100, 125, 150] as const;

@Component({
  selector: 'tohfa-document-viewer-dialog',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    DIALOG_STYLES,
    `
      .tohfa-dialog { max-width: calc(var(--space-32) * 22); padding: 0; text-align: left; overflow: hidden; display: flex; flex-direction: column; }
      .tohfa-dialog.wide { max-width: calc(100vw - var(--space-32)); }
      .head { display: flex; gap: var(--space-12); align-items: center; padding: var(--space-16) var(--space-20) var(--space-8); }
      .pdf {
        display: inline-flex; align-items: center; justify-content: center;
        width: var(--space-32); height: var(--space-32);
        border-radius: var(--r-sm); background: var(--err-bg); color: var(--err);
      }
      .head h2 { margin: 0; font-size: var(--fs-card); }
      .head p { margin: var(--space-4) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .meta { display: flex; flex-wrap: wrap; gap: var(--space-16); padding: 0 var(--space-20) var(--space-12); font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .meta span { display: inline-flex; align-items: center; gap: var(--space-4); }
      .meta .material-symbols-outlined { font-size: var(--icon-row-action); }
      .bar {
        display: flex; align-items: center; justify-content: space-between; gap: var(--space-12);
        padding: var(--space-6) var(--space-14);
        background: var(--tohfa-ink); color: var(--tohfa-surface);
        font-size: var(--fs-badge); font-weight: var(--fw-semi);
      }
      .tools { display: flex; align-items: center; gap: var(--space-6); }
      .tools button {
        display: inline-flex; background: none; border: none; color: inherit; cursor: pointer; padding: var(--space-4);
      }
      .tools button:disabled { opacity: 0.4; cursor: default; }
      .tools .material-symbols-outlined { font-size: var(--icon-btn); }
      .stage { flex: 1; overflow: auto; background: var(--tohfa-canvas); padding: var(--space-20); }
      .page {
        background: var(--tohfa-surface);
        border-radius: var(--r-sm);
        padding: var(--space-24) var(--space-28);
        transform-origin: top center;
        margin: 0 auto;
        max-width: calc(var(--space-32) * 17);
      }
      .logo { display: flex; align-items: center; gap: var(--space-8); }
      .logo strong { font-size: var(--fs-page); font-weight: var(--fw-xbold); }
      .logo .material-symbols-outlined { color: var(--ok); }
      .logo small { font-size: var(--fs-badge-s); color: var(--tohfa-slate); max-width: calc(var(--space-32) * 4); }
      h3 {
        margin: var(--space-16) 0 var(--space-14);
        padding-bottom: var(--space-8);
        border-bottom: 1px solid var(--ok);
        color: var(--ok); font-size: var(--fs-card); font-weight: var(--fw-xbold);
      }
      .doc-rows div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); padding: var(--space-8) var(--space-8); font-size: var(--fs-badge); }
      .doc-rows dt { color: var(--tohfa-slate); }
      .doc-rows dd { margin: 0; font-weight: var(--fw-xbold); }
      .doc-rows dd::before { content: ': '; color: var(--tohfa-slate); }
      .doc-rows .hl { background: var(--ok-bg); border-radius: var(--r-xs); }
      .doc-rows .hl dd { font-size: var(--fs-cell); }
      .confirm { display: flex; justify-content: space-between; align-items: center; gap: var(--space-16); margin-top: var(--space-18); }
      .confirm-text { display: flex; gap: var(--space-8); font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .confirm-text strong { display: block; color: var(--tohfa-ink); font-size: var(--fs-badge); }
      .confirm-text > .material-symbols-outlined { color: var(--tohfa-brown); }
      .stamp {
        flex: none;
        display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
        width: calc(var(--space-32) * 2.5); height: calc(var(--space-32) * 2.5);
        border: 1px solid var(--ok); border-radius: var(--r-circle);
        color: var(--ok); font-size: var(--fs-badge-s); font-weight: var(--fw-xbold); text-align: center;
        transform: rotate(-12deg);
        padding: var(--space-8);
      }
      .foot { display: flex; justify-content: flex-end; gap: var(--space-10); padding: var(--space-12) var(--space-20); border-top: var(--border-divider); }
      .foot .material-symbols-outlined { font-size: var(--icon-row-action); }
      @media print {
        .head, .meta, .bar, .foot, .close { display: none; }
        .tohfa-dialog-scrim { position: static; background: none; }
        .stage { background: none; }
      }
    `,
  ],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <section class="tohfa-dialog" [class.wide]="wide()" role="dialog" aria-modal="true" aria-labelledby="doc-title" (click)="$event.stopPropagation()">
        <button type="button" class="close" (click)="closed.emit()" [attr.aria-label]="S.CLOSE">
          <span class="material-symbols-outlined">close</span>
        </button>
        <div class="head">
          <span class="pdf" aria-hidden="true"><span class="material-symbols-outlined">picture_as_pdf</span></span>
          <div>
            <h2 id="doc-title">{{ S.DOC_TITLE[document.kind] }}</h2>
            <p>{{ document.fileName }}</p>
          </div>
        </div>
        <div class="meta">
          <span><span class="material-symbols-outlined" aria-hidden="true">description</span>{{ document.sizeLabel }}</span>
          <span><span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>{{ S.uploadedOn(document.uploadedAt) }}</span>
          <span><span class="material-symbols-outlined" aria-hidden="true">person</span>{{ S.uploadedBy(document.uploadedBy) }}</span>
        </div>
        <div class="bar">
          <span>{{ document.fileName }}</span>
          <div class="tools">
            <button type="button" disabled [attr.aria-label]="S.PREV_PAGE"><span class="material-symbols-outlined">chevron_left</span></button>
            <span>{{ S.pageOf(1, 1) }}</span>
            <button type="button" disabled [attr.aria-label]="S.NEXT_PAGE"><span class="material-symbols-outlined">chevron_right</span></button>
            <button type="button" (click)="zoom(-1)" [disabled]="zoomIndex() === 0" [attr.aria-label]="S.ZOOM_OUT"><span class="material-symbols-outlined">remove</span></button>
            <span>{{ S.zoomPercent(zoomPct()) }}</span>
            <button type="button" (click)="zoom(1)" [disabled]="zoomIndex() === zoomMax" [attr.aria-label]="S.ZOOM_IN"><span class="material-symbols-outlined">add</span></button>
            <button type="button" (click)="wide.set(!wide())" [attr.aria-label]="S.FULLSCREEN"><span class="material-symbols-outlined">fullscreen</span></button>
            <button type="button" (click)="download()" [attr.aria-label]="S.DOWNLOAD"><span class="material-symbols-outlined">download</span></button>
            <button type="button" (click)="print()" [attr.aria-label]="S.PRINT"><span class="material-symbols-outlined">print</span></button>
          </div>
        </div>
        <div class="stage">
          <article class="page" [style.transform]="'scale(' + zoomPct() / 100 + ')'">
            <div class="logo">
              <span class="material-symbols-outlined" aria-hidden="true">eco</span>
              <strong>{{ S.BRAND }}</strong>
              <small>{{ S.ASSOCIATION }}</small>
            </div>
            <h3>{{ S.DOC_HEADING[document.kind] }}</h3>
            <dl class="doc-rows">
              <div *ngFor="let r of rows()" [class.hl]="r.highlight">
                <dt>{{ r.label }}</dt>
                <dd>
                  <span *ngIf="r.badge; else plain" class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ r.value }}</span>
                  <ng-template #plain>{{ r.value }}</ng-template>
                </dd>
              </div>
            </dl>
            <div class="confirm" *ngIf="document.kind === 'bank-transfer'">
              <div class="confirm-text">
                <span class="material-symbols-outlined" aria-hidden="true">account_balance</span>
                <span><strong>{{ S.BANK_CONFIRMATION }}</strong>{{ S.amountTransferredNote(amount()) }}</span>
              </div>
              <span class="stamp" aria-hidden="true">
                <span class="material-symbols-outlined">check_circle</span>{{ S.STAMP }}
              </span>
            </div>
          </article>
        </div>
        <div class="foot">
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="closed.emit()">{{ S.CLOSE }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download()">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ S.DOWNLOAD_PDF }}
          </button>
        </div>
      </section>
    </div>
  `,
})
export class DocumentViewerDialogComponent {
  protected readonly S = S;
  private readonly docSig = signal<MockDocument | null>(null);
  private readonly viewSig = signal<PayoutRequestView | null>(null);
  protected readonly zoomIndex = signal(2);
  protected readonly zoomMax = ZOOM_STEPS.length - 1;
  protected readonly zoomPct = computed(() => ZOOM_STEPS[this.zoomIndex()] ?? 100);
  protected readonly wide = signal(false);

  @Input({ required: true })
  set document(d: MockDocument) {
    this.docSig.set(d);
  }
  get document(): MockDocument {
    const d = this.docSig();
    if (!d) throw new Error('document not set');
    return d;
  }
  @Input({ required: true })
  set view(v: PayoutRequestView) {
    this.viewSig.set(v);
  }
  @Output() readonly closed = new EventEmitter<void>();

  protected readonly rows = computed(() => {
    const d = this.docSig();
    const v = this.viewSig();
    return d && v ? documentRows(d, v) : [];
  });

  protected readonly amount = computed(() => {
    const v = this.viewSig();
    return v ? formatRupees(v.payout.produceAmountPaise, true) : '';
  });

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  protected zoom(step: number): void {
    this.zoomIndex.set(Math.min(this.zoomMax, Math.max(0, this.zoomIndex() + step)));
  }

  protected download(): void {
    const d = this.docSig();
    const v = this.viewSig();
    if (d && v) downloadDocument(d, v);
  }

  protected print(): void {
    window.print();
  }
}
