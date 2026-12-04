/**
 * What the mock documents "contain": the rows the Bank Transfer Confirmation viewer (designs 54–55)
 * renders, and the text a Download writes. With the API this is a real PDF; until then a Download
 * saves a plain-text rendering of the same rows, so the control works and is honest about its form.
 */
import { formatDate, formatRupees, maskAccount } from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import type { PayoutRequestView } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';

/** The Purchase Details rows shared by designs 64, 44 and 37. */
export function purchaseRows(view: PayoutRequestView): { label: string; value: string }[] {
  const p = view.request.purchase;
  return [
    { label: S.PURCHASE_ORDER, value: p.order },
    { label: S.PURCHASE_DATE, value: formatDate(p.date) },
    { label: S.GOODS_RECEIPT, value: p.goodsReceipt },
    { label: S.PRODUCE, value: p.produce },
    { label: S.ACCEPTED_QUANTITY, value: S.kg(p.acceptedQtyKg) },
    { label: S.ACCEPTED_GRADE, value: p.grade },
    { label: S.UNIT_PRICE, value: S.perKg(formatRupees(p.unitPricePaise, true)) },
    { label: S.PURCHASE_VALUE, value: formatRupees(p.valuePaise, true) },
  ];
}

export type DocRow = { label: string; value: string; highlight?: boolean; badge?: boolean };

export function documentRows(doc: MockDocument, view: PayoutRequestView): DocRow[] {
  const p = view.payout;
  const r = view.request;
  const amount = formatRupees(p.produceAmountPaise, true);
  const utr = view.state.paid?.reference ?? p.bankTransaction.utr;
  const settlementRef = view.state.settlement?.utr ?? p.settlementReference;
  switch (doc.kind) {
    case 'bank-transfer':
      return [
        { label: S.TXN_REFERENCE_UTR, value: utr },
        { label: S.SETTLEMENT_REFERENCE, value: settlementRef },
        { label: S.FARMER_NAME_TITLE, value: p.farmer.name },
        { label: S.FARMER_ID, value: p.farmer.id },
        { label: S.BANK_ACCOUNT, value: S.bankAccountLine(p.bankTransaction.bankName, maskAccount(p.bankTransaction.accountLast4, 'dots')) },
        { label: S.IFSC_CODE, value: p.bankTransaction.ifsc },
        { label: S.AMOUNT_TRANSFERRED, value: amount, highlight: true },
        { label: S.TRANSACTION_DATE_TIME, value: p.bankTransaction.at },
        { label: S.TRANSACTION_STATUS, value: S.SUCCESSFUL, badge: true },
      ];
    case 'settlement':
      return [
        { label: S.SETTLEMENT_REFERENCE, value: settlementRef },
        { label: S.TXN_REFERENCE_UTR, value: utr },
        { label: S.FARMER_NAME_TITLE, value: p.farmer.name },
        { label: S.FARMER_ID, value: p.farmer.id },
        { label: S.AMOUNT_SETTLED, value: amount, highlight: true },
        { label: S.SETTLEMENT_DATE, value: p.times.settled },
        { label: S.SETTLEMENT_STATUS, value: S.STATUS.SETTLED, badge: true },
      ];
    case 'purchase-statement':
      return [
        { label: S.PURCHASE_ORDER, value: r.purchase.order },
        { label: S.GOODS_RECEIPT, value: r.purchase.goodsReceipt },
        { label: S.FARMER_NAME_TITLE, value: p.farmer.name },
        { label: S.FARMER_ID, value: p.farmer.id },
        ...p.breakdown.map((b) => ({ label: b.label, value: formatRupees(b.amountPaise, true) })),
        { label: S.TOTAL_PAYOUT_AMOUNT, value: amount, highlight: true },
      ];
    case 'quality':
      return [
        { label: S.GOODS_RECEIPT, value: r.purchase.goodsReceipt },
        { label: S.PRODUCE, value: r.purchase.produce },
        { label: S.ACCEPTED_QUANTITY, value: S.kg(r.purchase.acceptedQtyKg) },
        { label: S.GRADE, value: r.purchase.grade },
        { label: S.QUALITY_RESULT, value: S.PASSED, badge: true },
      ];
  }
}

/** Save `lines` as a text file in the browser. */
export function downloadTextFile(fileName: string, lines: readonly string[]): void {
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** A document's text rendering, saved as `<name>.txt` (the mock has no PDF bytes). */
export function downloadDocument(doc: MockDocument, view: PayoutRequestView): void {
  const rows = documentRows(doc, view);
  downloadTextFile(doc.fileName.replace(/\.pdf$/i, '.txt'), [
    S.BRAND,
    S.ASSOCIATION,
    S.DOC_HEADING[doc.kind],
    '',
    ...rows.map((row) => `${row.label}: ${row.value}`),
  ]);
}
