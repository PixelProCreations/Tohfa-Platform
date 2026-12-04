/**
 * SA-M11-S20 Payment Receipt modal (design 38, RCPT-PY-0002). Opened by "Download Settlement
 * Receipt" on the settled screens; Print uses the browser, Download saves a text rendering (mock).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output, computed, signal } from '@angular/core';
import { downloadTextFile } from './payout-document-content';
import { formatRupees } from './payout-requests.logic';
import type { PayoutRequestView } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { DIALOG_STYLES } from './decision-dialogs.component';

type Row = { label: string; value: string };

@Component({
  selector: 'tohfa-payment-receipt-dialog',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    DIALOG_STYLES,
    `
      .tohfa-dialog { max-width: calc(var(--space-32) * 18); text-align: left; padding: var(--space-24) var(--space-28); }
      .brand { text-align: center; }
      .logo { display: inline-flex; align-items: center; gap: var(--space-6); font-size: var(--fs-page); font-weight: var(--fw-xbold); }
      .logo .material-symbols-outlined { color: var(--ok); }
      .assoc { margin: var(--space-4) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-brown); }
      h2 { text-align: center; }
      .meta { display: flex; justify-content: space-between; font-size: var(--fs-badge); color: var(--tohfa-slate); margin-bottom: var(--space-14); }
      .meta strong { color: var(--tohfa-ink); }
      .parties {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-12);
        padding: var(--space-14) var(--space-16);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
        border: 1px solid var(--tohfa-border);
      }
      .party { display: flex; gap: var(--space-8); align-items: flex-start; }
      .party .material-symbols-outlined { color: var(--tohfa-brown); font-size: var(--icon-btn); }
      .party .k { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .party .v { display: block; font-size: var(--fs-cell); font-weight: var(--fw-xbold); }
      h3 { margin: var(--space-18) 0 var(--space-8); font-size: var(--fs-cell); font-weight: var(--fw-xbold); color: var(--tohfa-brown); }
      .rows { background: var(--tohfa-surface); }
      .rows div { border-bottom: var(--border-divider); padding: var(--space-8) 0; }
      .rows div:last-child { border-bottom: none; }
      .rows dt { color: var(--tohfa-brown); }
      .foot { margin: var(--space-16) 0 0; font-size: var(--fs-badge-s); color: var(--tohfa-muted); text-align: center; }
      .buttons { display: flex; justify-content: flex-end; }
      .flash { margin: var(--space-8) 0 0; font-size: var(--fs-cap); color: var(--ok); text-align: right; }
      @media print {
        .close, .buttons, .flash { display: none; }
        .tohfa-dialog-scrim { position: static; background: none; }
        .tohfa-dialog { box-shadow: none; max-height: none; }
      }
    `,
  ],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <section class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="rcpt-title" (click)="$event.stopPropagation()">
        <button type="button" class="close" (click)="closed.emit()" [attr.aria-label]="S.CLOSE">
          <span class="material-symbols-outlined">close</span>
        </button>
        <div class="brand">
          <span class="logo"><span class="material-symbols-outlined" aria-hidden="true">eco</span>{{ S.BRAND }}</span>
          <p class="assoc">{{ S.ASSOCIATION }}</p>
        </div>
        <h2 id="rcpt-title">{{ S.PAYMENT_RECEIPT }}</h2>
        <div class="meta">
          <span>{{ S.RECEIPT_NO }} <strong>{{ view.request.receipt.number }}</strong></span>
          <span>{{ S.ISSUE_DATE }} <strong>{{ view.request.receipt.issueDate }}</strong></span>
        </div>
        <div class="parties">
          <div class="party">
            <span class="material-symbols-outlined" aria-hidden="true">account_balance</span>
            <span><span class="k">{{ S.PAYER }}</span><span class="v">{{ view.request.receipt.payer }}</span></span>
          </div>
          <div class="party">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
            <span><span class="k">{{ S.PAYEE_FARM }}</span><span class="v">{{ view.request.farmer.farmName }}</span></span>
          </div>
        </div>
        <h3>{{ S.PURCHASE_PAYOUT_DETAILS }}</h3>
        <dl class="rows">
          <div *ngFor="let r of purchaseRows()"><dt>{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
        </dl>
        <h3>{{ S.PAYMENT_INFORMATION }}</h3>
        <dl class="rows">
          <div *ngFor="let r of paymentRows()"><dt>{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
        </dl>
        <p class="foot">{{ S.RECEIPT_FOOTER }}</p>
        <div class="buttons actions">
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="print()">
            <span class="material-symbols-outlined" aria-hidden="true">print</span>{{ S.PRINT }}
          </button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download()">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ S.DOWNLOAD_RECEIPT }}
          </button>
        </div>
        <p class="flash" role="status" *ngIf="downloaded()">{{ S.DOWNLOAD_STARTED }}</p>
      </section>
    </div>
  `,
})
export class PaymentReceiptDialogComponent {
  protected readonly S = S;
  private readonly viewSig = signal<PayoutRequestView | null>(null);
  protected readonly downloaded = signal(false);

  @Input({ required: true })
  set view(v: PayoutRequestView) {
    this.viewSig.set(v);
  }
  get view(): PayoutRequestView {
    const v = this.viewSig();
    if (!v) throw new Error('view not set');
    return v;
  }
  @Output() readonly closed = new EventEmitter<void>();

  protected readonly purchaseRows = computed<Row[]>(() => {
    const v = this.viewSig();
    if (!v) return [];
    const p = v.request.purchase;
    const c = v.request.calculation;
    return [
      { label: S.PURCHASE_ORDER, value: p.order },
      { label: S.PRODUCE, value: p.produce },
      { label: S.ACCEPTED_QUANTITY, value: S.kg(p.acceptedQtyKg) },
      { label: S.UNIT_PRICE, value: S.perKg(formatRupees(p.unitPricePaise, true)) },
      { label: S.GROSS_PURCHASE_VALUE, value: formatRupees(c.acceptedValuePaise, true) },
      { label: S.APPROVED_ADJUSTMENTS_TITLE, value: formatRupees(c.adjustmentsPaise, true) },
      { label: S.NET_AMOUNT_PAID, value: formatRupees(c.netPayablePaise, true) },
    ];
  });

  protected readonly paymentRows = computed<Row[]>(() => {
    const v = this.viewSig();
    if (!v) return [];
    return [
      { label: S.PAYMENT_METHOD_LOWER, value: S.BANK_TRANSFER },
      { label: S.PROVIDER_REFERENCE, value: v.request.receipt.providerReference },
      { label: S.PAYMENT_DATE_LOWER, value: v.request.receipt.paymentDate },
      { label: S.PAYMENT_STATUS_LOWER, value: S.PAID },
    ];
  });

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }

  protected print(): void {
    window.print();
  }

  protected download(): void {
    const v = this.view;
    downloadTextFile(`${v.request.receipt.number}.txt`, [
      S.BRAND,
      S.ASSOCIATION,
      S.PAYMENT_RECEIPT,
      `${S.RECEIPT_NO} ${v.request.receipt.number}`,
      `${S.ISSUE_DATE} ${v.request.receipt.issueDate}`,
      `${S.PAYER}: ${v.request.receipt.payer}`,
      `${S.PAYEE_FARM}: ${v.request.farmer.farmName}`,
      '',
      ...this.purchaseRows().map((r) => `${r.label}: ${r.value}`),
      '',
      ...this.paymentRows().map((r) => `${r.label}: ${r.value}`),
    ]);
    this.downloaded.set(true);
  }
}
