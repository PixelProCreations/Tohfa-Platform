/** Shapes of the Accounts & Finance API (docs/openapi.yaml). Money is always the wire's decimal string. */
export interface CursorPage<T> {
  items: T[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface FinanceTotal {
  count: number;
  total: string;
}

/** GET /admin/finance/reports/revenue and /expenses; only what the screens read. */
export interface FinanceReportDto {
  from: string;
  to: string;
  summary: FinanceTotal;
}

export interface RevenueItemDto {
  orderId: string;
  channel: string;
  paymentMethod: string;
  paymentStatus: string;
  status: string;
  totalAmount: string;
  gstAmount: string;
  placedAt: string;
  completedAt: string;
  warehouseId: string;
}

export interface RevenueDetailDto extends RevenueItemDto {
  invoiceNumber: string | null;
  invoiceStatus: string | null;
}

export interface RevenueListDto extends CursorPage<RevenueItemDto> {
  summary: FinanceTotal & { byChannel: readonly { channel: string; count: number; total: string }[] };
}

export interface FinanceSummaryDto {
  farmerPurchaseValue: string;
  pendingPayouts: FinanceTotal;
}

export type ExpensePaymentMethod = 'CASH' | 'UPI' | 'BANK';
export type ExpenseStatus = 'RECORDED' | 'APPROVED' | 'REJECTED';

export interface ExpenseCategoryDto {
  id: string;
  name: string;
}

export interface ExpenseDto {
  id: string;
  warehouseId: string | null;
  categoryId: string | null;
  category: string;
  amount: string;
  expenseDate: string;
  paymentMethod: ExpensePaymentMethod | null;
  vendor: string | null;
  description: string | null;
  status: ExpenseStatus;
  recordedBy: string;
  createdAt: string;
}

export interface ExpenseCreateDto {
  categoryId: string;
  expenseDate: string;
  amount: string;
  paymentMethod: ExpensePaymentMethod;
  vendor?: string;
  description?: string;
  warehouseId: string;
}

export interface VoucherWarehouseDto {
  id: string;
  code: string;
  name: string;
}

export interface ExpenseVoucherDto {
  voucherNumber: string;
  expenseId: string;
  warehouse: VoucherWarehouseDto | null;
  category: string;
  amount: string;
  expenseDate: string;
  paymentMethod: ExpensePaymentMethod | null;
  vendor: string | null;
  description: string | null;
  status: ExpenseStatus;
  recordedBy: { id: string; name: string };
}

export interface CashCloseDto {
  id: string;
  date: string;
  expectedClosing: string;
  countedCash: string;
  difference: string;
  note: string | null;
  createdAt: string;
}

export interface DailyCashDto {
  warehouseId: string;
  date: string;
  system: {
    openingCash: string;
    openingFrom: string | null;
    cashSales: string;
    cashTopUps: string;
    cashExpenses: string;
    expectedClosing: string;
  };
  closed: CashCloseDto | null;
}

export interface CashCloseCreateDto {
  date: string;
  warehouseId: string;
  countedCash: string;
  note?: string;
}

export interface PayoutDueDto {
  id: string;
  farmerId: string;
  tohfaFarmerId: string | null;
  farmerName: string;
  purchaseOrderId: string;
  goodsReceiptId: string | null;
  amountDue: string;
  dueSince: string;
  ageDays: number;
  ageBucket: string;
}

export interface PayoutDuesTotals {
  totals: { totalDue: string; farmerCount: number };
}
export type PayoutDuesDto = CursorPage<PayoutDueDto> & PayoutDuesTotals;

export interface PayoutListItemDto {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string;
  amount: string;
  status: string;
  requestedAt: string;
  requestedBy: string;
}

export interface PayoutListSummary {
  total: number;
  requested: number;
  pendingApproval: number;
  approved: number;
  processing: number;
  paid: number;
  failed: number;
  reversed: number;
  rejected?: number;
}

export interface PayoutListDto extends CursorPage<PayoutListItemDto> {
  summary: PayoutListSummary;
}

/** The contact and the account arrive masked and are shown as they arrive. */
export interface PayoutDetailDto extends PayoutListItemDto {
  farmerContact: string | null;
  farmerCode: string | null;
  verifiedPayoutAccount: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  goodsReceiptId: string | null;
  goodsReceiptNumber: string | null;
  produce: string | null;
  acceptedQuantity: string | null;
  acceptedGrade: string | null;
  unitPrice: string | null;
  purchaseValue: string | null;
  netPayableAmount: string;
  approvedAdjustments: string;
  calculationReference: string;
  approvalStatus: string;
  approver: string | null;
  rejectionReason: string | null;
  auditTrail: readonly { id: string; actionCode: string; actorName: string | null; outcome: string; createdAt: string }[];
}

/** What approve and reject answer: the stored payout. */
export interface PayoutDto {
  id: string;
  payoutNumber: string;
  amount: string;
  status: string;
}

export interface PayoutIntimateDto {
  payoutId: string;
  payoutNumber: string;
}

export interface PayoutBatchDto {
  id: string;
  batchNumber: string;
  date: string;
  farmerCount: number;
  totalAmount: string;
  status: string;
  createdBy: string;
  createdAt: string;
}

export interface PayoutBatchMemberDto {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string | null;
  amount: string;
  mode: string;
  status: string;
  createdAt: string;
}

export interface PayoutBatchDetailDto extends PayoutBatchDto {
  payouts: readonly PayoutBatchMemberDto[];
}

export interface InvoiceListItemDto {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  issueDate: string;
  totalAmount: string;
  status: string;
  buyerName?: string | null;
  orderNumber?: string | null;
}

export interface InvoiceLineDto {
  description: string;
  hsnCode: string | null;
  unit?: string | null;
  qty: string;
  unitPrice: string;
  total: string;
}

export interface InvoiceTaxes {
  cgst?: string;
  sgst?: string;
  igst?: string;
}

export interface InvoiceDetailDto extends InvoiceListItemDto, InvoiceTaxes {
  buyerGstin?: string | null;
  placeOfSupply?: string | null;
  taxableAmount?: string;
  lines: readonly InvoiceLineDto[];
  adminContext?: {
    createdAt: string;
    generatedBy: { source: 'SYSTEM' | 'STAFF'; staffName: string | null } | null;
    customerCode: string | null;
    order: {
      orderNumber: string;
      channel: string;
      warehouseName: string;
      paymentStatus: string;
      paymentMethod: string;
      discount: string;
      placedAt: string;
    } | null;
  } | null;
}

export interface ReturnSummaryDto {
  id: string;
  orderId: string;
  customerId: string;
  warehouseId: string;
  status: string;
  reason: string;
  note?: string | null;
  photos?: readonly string[];
  createdAt: string;
}

export interface ReturnDetailDto extends ReturnSummaryDto {
  items: readonly { id: string; requestedQty: string }[];
}

export interface ReturnHistoryDto {
  items: readonly { id: string; toStatus: string; note?: string | null; createdAt: string }[];
}

/** GET /admin/orders/{id}: the fields the return detail shows. */
export interface ReturnOrderDto {
  orderNumber: string;
  channel: string;
  placedAt: string;
  paymentStatus: string;
  warehouse: { name: string } | null;
  buyer: { name: string | null; customerCode: string | null; mobileMasked: string | null };
}

export interface LookupCustomerDto {
  customerId: string;
  customerCode: string;
  name: string;
  mobileMasked: string;
  walletBalance: string;
}

export interface WalletTxnDto {
  id: string;
  walletId: string;
  customerId: string | null;
  customerName: string | null;
  txnType: string;
  txnCode: string;
  amount: string;
  balanceAfter: string;
  fiscalCashTag: string | null;
  warehouseId: string | null;
  performedAt: string;
  status: string;
}

export interface FlaggedWalletDto {
  walletId: string;
  ownerType: string;
  customerId: string | null;
  farmerId: string | null;
  ownerName: string | null;
  balance: string;
  status: string;
  flags: readonly string[];
  recentTxnCount: number;
}

/** GET /warehouses: the fields a picker needs. */
export interface WarehouseRef {
  id: string;
  name: string;
}
