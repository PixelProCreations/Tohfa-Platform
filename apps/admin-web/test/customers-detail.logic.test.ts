/**
 * Customer detail flow logic (phase 2). Run with `npm run test:unit`.
 *
 * Pins the web customer detail, its drill-downs, the read-only wallet and the cash top-up wizard
 * to the Super Admin mobile flow (Dev: screens/warehouse/customers/{mappers.ts,
 * CustomerDetailsScreen, CustomerOrdersScreen, PurchaseHistoryScreen, CustomerIssuesScreen,
 * CustomerIssueDetailScreen, SupportHistoryScreen, CustomerSupportDetailScreen}.tsx and
 * screens/warehouse/wallet-cashtopup/{mappers.ts, CustomerWalletScreen, TopUpDetailsScreen,
 * CashTopUpScreen, FiscalTagScreen, ConfirmCashTopUpScreen, TopUpSuccessScreen}.tsx).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CASH_TOPUP_CAP_PAISE,
  CASH_TOPUP_FISCAL_TAG_PERMISSION,
  CASH_TOPUP_PERMISSION,
  CUSTOMER_DETAIL_PERMISSION,
  CUSTOMER_ISSUES_PERMISSION,
  CUSTOMER_PURCHASES_PERMISSION,
  CUSTOMER_SUPPORT_PERMISSION,
  CUSTOMER_WALLET_PERMISSION,
  DETAIL_TABS,
  ORDER_TABS,
  TOP_UP_PRESETS_PAISE,
  activityRows,
  appendUnique,
  basicInfoRows,
  buildCashTopupBody,
  cashTopupError,
  createIdempotencyKeys,
  filterOrders,
  filterPurchases,
  filterTickets,
  formatAdminDate,
  formatPaise,
  issueDetailRows,
  moneyToPaise,
  parseDetailTab,
  parseTopUpAmount,
  rupeesText,
  supportInfoRows,
  supportResolutionRows,
  toCustomerIssueRow,
  toCustomerOrderRow,
  toCustomerProfile,
  toCustomerWallet,
  toPurchaseRow,
  toSupportTicketDetail,
  toSupportTicketRow,
  toTopUpReceiptRows,
  toWalletTxnRow,
  topUpCustomerFromProfile,
  uuidParam,
  validateFiscalTag,
  walletTxnAmountText,
  walletTxnDetailRows,
  type AdminCustomerDetailDto,
  type AdminCustomerIssueDto,
  type AdminCustomerOrderDto,
  type AdminCustomerSupportTicketDetailDto,
  type WalletTransactionDto,
} from '../src/app/features/customers/customers.logic';

const NOW = new Date('2026-12-22T06:30:00Z'); // 12:00 PM IST, 22 Dec 2026
const ID = '11111111-1111-4111-8111-111111111111';

function profileDto(overrides: Partial<AdminCustomerDetailDto> = {}): AdminCustomerDetailDto {
  return {
    id: ID,
    customerCode: 'CUS-1011',
    name: 'Lakshmi Narayan',
    mobileMasked: '******0164',
    customerType: 'RETAIL',
    businessName: null,
    status: 'ACTIVE',
    isNew: false,
    preferredWarehouseId: null,
    totalOrders: 3,
    lifetimeValue: '1250.50',
    walletBalance: '300.00',
    lastOrderAt: '2026-12-22T04:30:00Z',
    lastActivityAt: '2026-12-21T04:30:00Z',
    piiMasked: true,
    createdAt: '2026-10-13T06:00:00Z',
    ...overrides,
  };
}

function txn(overrides: Partial<WalletTransactionDto> = {}): WalletTransactionDto {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    walletId: 'w',
    txnType: 'TOPUP_CASH',
    amount: '500.00',
    balanceAfter: '800.00',
    refType: null,
    refId: null,
    fiscalCashTag: 'OOTY-0042',
    warehouseId: null,
    performedBy: null,
    performedAt: '2026-12-20T04:30:00Z',
    remarks: null,
    ...overrides,
  };
}

describe('permissions', () => {
  it('uses the rbac.json codes the mobile flow uses', () => {
    assert.equal(CUSTOMER_DETAIL_PERMISSION, 'customer.detail.view');
    assert.equal(CUSTOMER_PURCHASES_PERMISSION, 'customer.purchase_history.view');
    assert.equal(CUSTOMER_WALLET_PERMISSION, 'customer.wallet.view');
    assert.equal(CUSTOMER_ISSUES_PERMISSION, 'customer.issues.view');
    assert.equal(CUSTOMER_SUPPORT_PERMISSION, 'customer.support_history.view');
    assert.equal(CASH_TOPUP_PERMISSION, 'wallet.cash_topup.process');
    assert.equal(CASH_TOPUP_FISCAL_TAG_PERMISSION, 'wallet.cash_topup.fiscal_tag');
  });
});

describe('money and dates', () => {
  it('reads Money as integer paise and never as a float', () => {
    assert.equal(moneyToPaise('1250.50'), 125050);
    assert.equal(moneyToPaise('0.10'), 10);
    assert.equal(moneyToPaise(12.5), null);
    assert.equal(moneyToPaise('abc'), null);
  });
  it('formats paise the mobile way (whole rupees drop .00)', () => {
    assert.equal(formatPaise(125050), '₹1,250.50');
    assert.equal(formatPaise(30000), '₹300');
    assert.equal(formatPaise(-2000), '-₹20');
    assert.equal(rupeesText(50000), '500');
  });
  it('labels an instant Today / Yesterday / date, with IST time', () => {
    assert.equal(formatAdminDate('2026-12-22T04:30:00Z', NOW), 'Today · 10:00 AM');
    assert.equal(formatAdminDate('2026-12-21T13:45:00Z', NOW), 'Yesterday · 07:15 PM');
    assert.equal(formatAdminDate('2026-10-13T06:00:00Z', NOW), '13 Oct 2026 · 11:30 AM');
    assert.equal(formatAdminDate('nope', NOW), '');
  });
  it('accepts only uuids as route ids', () => {
    assert.equal(uuidParam(ID), ID);
    assert.equal(uuidParam('CUS-1011'), undefined);
    assert.equal(uuidParam(undefined), undefined);
  });
});

describe('customer profile', () => {
  it('maps the detail with the masked mobile and no e-mail when masked (BR-92)', () => {
    const p = toCustomerProfile(profileDto({ mobile: '+919876500164', email: 'a@b.in' }), NOW);
    assert.equal(p.mobileText, '******0164');
    assert.equal(p.email, null);
    assert.equal(p.initials, 'LN');
    assert.equal(p.statusLabel, 'Active');
    assert.equal(p.statusTone, 'success');
    assert.equal(p.typeLabel, 'Retail');
    assert.equal(p.lifetimeValueLabel, '₹1,250.50');
    assert.equal(p.walletBalanceLabel, '₹300');
    assert.equal(p.walletBalancePaise, 30000);
    assert.equal(p.ordersText, '3');
    assert.equal(p.registeredLabel, '13 Oct 2026');
    assert.equal(p.lastOrderLabel, 'Today · 10:00 AM');
  });
  it('shows the full mobile and e-mail only when the server sent them unmasked', () => {
    const p = toCustomerProfile(profileDto({ piiMasked: false, mobile: '+919876500164', email: 'a@b.in' }), NOW);
    assert.equal(p.mobileText, '+919876500164');
    assert.equal(p.email, 'a@b.in');
  });
  it('Inactive is danger, unknown status is Unknown; money it cannot read is the dash', () => {
    assert.equal(toCustomerProfile(profileDto({ status: 'INACTIVE' }), NOW).statusTone, 'danger');
    assert.equal(toCustomerProfile(profileDto({ status: 'X' as never }), NOW).statusLabel, 'Unknown');
    assert.equal(toCustomerProfile(profileDto({ lifetimeValue: 'x' as never }), NOW).lifetimeValueLabel, '—');
  });
  it('builds Basic Information as mobile (Email row only when unmasked, Business Name when set)', () => {
    const masked = basicInfoRows(toCustomerProfile(profileDto(), NOW)).flat().map((f) => f.label);
    assert.deepEqual(masked, ['Customer Name', 'Customer ID', 'Mobile', 'Account Status', 'Registration Date', 'Customer Type']);
    const full = basicInfoRows(
      toCustomerProfile(profileDto({ piiMasked: false, email: 'a@b.in', businessName: 'Nilgiri Foods', customerType: 'B2B' }), NOW),
    )
      .flat()
      .map((f) => f.label);
    assert.deepEqual(full, ['Customer Name', 'Customer ID', 'Mobile', 'Email', 'Account Status', 'Registration Date', 'Customer Type', 'Business Name']);
  });
  it('builds Activity Summary with dashes where the API has no figure', () => {
    const rows = activityRows(toCustomerProfile(profileDto(), NOW)).flat();
    assert.deepEqual(
      rows.map((f) => [f.label, f.value]),
      [
        ['Total Orders', '3'],
        ['Total Purchase Value', '₹1,250.50'],
        ['Last Order', 'Today · 10:00 AM'],
        ['Last Activity', 'Yesterday · 10:00 AM'],
        ['Completed', '—'],
        ['Cancelled', '—'],
        ['Open Issues', '—'],
      ],
    );
  });
  it('keeps mobile tab order and falls back to Overview', () => {
    assert.deepEqual([...DETAIL_TABS], ['Overview', 'Orders', 'Purchases', 'Wallet', 'Issues', 'Support']);
    assert.equal(parseDetailTab('support'), 'Support');
    assert.equal(parseDetailTab('nope'), 'Overview');
    assert.equal(parseDetailTab(undefined), 'Overview');
  });
});

describe('orders', () => {
  const order = (o: Partial<AdminCustomerOrderDto> = {}): AdminCustomerOrderDto => ({
    id: 'o1',
    orderNumber: 'SO-00841',
    channel: 'ONLINE',
    status: 'DELIVERED',
    paymentStatus: 'PAID',
    paymentMethod: null,
    warehouseId: 'w',
    itemCount: 2,
    totalAmount: '1160.00',
    invoiceNumber: 'INV-1',
    placedAt: '2026-12-20T04:30:00Z',
    completedAt: null,
    ...o,
  });
  it('maps an order row with mobile labels', () => {
    const r = toCustomerOrderRow(order(), NOW);
    assert.equal(r.statusLabel, 'Delivered');
    assert.equal(r.tone, 'success');
    assert.equal(r.category, 'Completed');
    assert.equal(r.channelLabel, 'Online');
    assert.equal(r.paymentStatusLabel, 'Paid');
    assert.equal(r.itemsLabel, '2 Items');
    assert.equal(r.amountLabel, '₹1,160');
    assert.equal(r.invoiceLabel, 'Invoice INV-1');
    assert.equal(toCustomerOrderRow(order({ itemCount: 1, status: 'PENDING_PAYMENT' }), NOW).itemsLabel, '1 Item');
    assert.equal(toCustomerOrderRow(order({ status: 'CANCELLED' }), NOW).category, 'Cancelled');
    assert.equal(toCustomerOrderRow(order({ status: 'PACKED' }), NOW).category, 'Active');
  });
  it('filters by tab and by order number or invoice', () => {
    const rows = [
      toCustomerOrderRow(order(), NOW),
      toCustomerOrderRow(order({ id: 'o2', orderNumber: 'SO-1', status: 'CONFIRMED', invoiceNumber: null }), NOW),
    ];
    assert.deepEqual([...ORDER_TABS], ['All', 'Active', 'Completed', 'Cancelled']);
    assert.equal(filterOrders(rows, 'Active', '').length, 1);
    assert.equal(filterOrders(rows, 'All', 'inv-1').length, 1);
    assert.equal(filterOrders(rows, 'All', '  ').length, 2);
  });
});

describe('purchases', () => {
  it('maps a purchase line (kg as text, money as paise) and searches product or order', () => {
    const r = toPurchaseRow(
      {
        orderId: 'o1',
        orderNumber: 'SO-1',
        channel: 'MARKET',
        warehouseId: 'w',
        productId: 'p',
        productName: 'Carrot',
        grade: 'GRADE_1',
        qtyKg: '12.500',
        unitPrice: '40.00',
        lineTotal: '500.00',
        purchasedAt: '2026-12-20T04:30:00Z',
      },
      NOW,
    );
    assert.equal(r.lineLabel, 'Carrot · Grade 1');
    assert.equal(r.qtyDetail, '12.5 kg × ₹40');
    assert.equal(r.amountLabel, '₹500');
    assert.equal(r.channelLabel, 'Live Market');
    assert.equal(filterPurchases([r], 'carr').length, 1);
    assert.equal(filterPurchases([r], 'so-1').length, 1);
    assert.equal(filterPurchases([r], 'beet').length, 0);
  });
});

describe('issues', () => {
  const issue = (o: Partial<AdminCustomerIssueDto> = {}): AdminCustomerIssueDto => ({
    id: 'i1',
    kind: 'RETURN',
    reference: 'RET-ab12cd34',
    orderId: null,
    orderNumber: 'SO-9',
    status: 'PENDING',
    reason: 'Bruised',
    createdAt: '2026-12-20T04:30:00Z',
    resolvedAt: null,
    ...o,
  });
  it('maps an issue (no refund figure until inspected)', () => {
    const r = toCustomerIssueRow(issue(), NOW);
    assert.equal(r.statusLabel, 'Open');
    assert.equal(r.tone, 'info');
    assert.equal(r.orderLabel, 'Order SO-9');
    assert.equal(r.refundLabel, null);
    assert.equal(toCustomerIssueRow(issue({ refundAmount: '120.00' }), NOW).refundLabel, '₹120');
  });
  it('builds the issue detail grid as mobile', () => {
    const rows = issueDetailRows(toCustomerIssueRow(issue({ refundAmount: '120.00' }), NOW), 'Lakshmi').flat();
    assert.deepEqual(
      rows.map((f) => f.label),
      ['Issue ID', 'Order', 'Customer', 'Status', 'Created', 'Resolved', 'Accepted goods value'],
    );
  });
});

describe('support tickets', () => {
  const detail = (o: Partial<AdminCustomerSupportTicketDetailDto> = {}): AdminCustomerSupportTicketDetailDto => ({
    id: 't1',
    ticketNumber: 'TCK-1',
    categoryCode: 'WRONG_ITEM',
    subject: 'Got beans',
    status: 'IN_PROGRESS',
    priority: 'HIGH',
    messageCount: 2,
    resolvedAt: null,
    createdAt: '2026-12-20T04:30:00Z',
    updatedAt: '2026-12-20T04:30:00Z',
    description: 'Ordered carrots',
    messages: [
      { id: 'm1', ticketId: 't1', senderUserId: null, senderRole: 'CUSTOMER', message: 'Hi', isInternal: false, redacted: false, attachmentUrl: null, createdAt: '2026-12-20T04:30:00Z' },
      { id: 'm2', ticketId: 't1', senderUserId: null, senderRole: 'SUPER_ADMIN', message: 'On it', isInternal: true, redacted: true, attachmentUrl: 'k/1.jpg', createdAt: '2026-12-21T04:30:00Z' },
    ],
    ...o,
  });
  it('maps the row: number, subject · category, status badge', () => {
    const r = toSupportTicketRow(detail(), NOW);
    assert.equal(r.statusLabel, 'In Progress');
    assert.equal(r.tone, 'warning');
    assert.equal(r.categoryLabel, 'Wrong Item');
    assert.equal(r.priorityLabel, 'High');
    assert.equal(r.subjectLine, 'Got beans · Wrong Item');
    assert.equal(toSupportTicketRow(detail({ status: 'CLOSED' }), NOW).statusLabel, 'Closed');
  });
  it('keeps the thread oldest first with sender labels and markers', () => {
    const d = toSupportTicketDetail(detail(), NOW);
    assert.deepEqual(
      d.messages.map((m) => [m.senderLabel, m.isInternal, m.redacted, m.hasAttachment]),
      [
        ['Customer', false, false, false],
        ['Tohfa staff', true, true, true],
      ],
    );
  });
  it('builds the info and resolution grids as mobile', () => {
    const d = toSupportTicketDetail(detail(), NOW);
    assert.deepEqual(
      supportInfoRows(d, 'Lakshmi').flat().map((f) => [f.label, f.value]),
      [
        ['Support ID', 'TCK-1'],
        ['Customer', 'Lakshmi'],
        ['Category', 'Wrong Item'],
        ['Subject', 'Got beans'],
        ['Created', '20 Dec 2026 · 10:00 AM'],
        ['Status', 'In Progress'],
        ['Priority', 'High'],
        ['Order', '—'],
        // BR-329 (added deliberately, mobile now shows it to every reader): who the ticket is assigned to.
        ['Assigned to', 'Unassigned'],
      ],
    );
    assert.deepEqual(
      supportResolutionRows(d).flat().map((f) => [f.label, f.value]),
      [
        ['Status', 'In Progress'],
        ['Resolved Date', '—'],
        ['Resolved By', '—'],
      ],
    );
  });
  it('searches ticket number or subject on what is loaded', () => {
    const rows = [toSupportTicketRow(detail(), NOW)];
    assert.equal(filterTickets(rows, 'tck').length, 1);
    assert.equal(filterTickets(rows, 'BEANS').length, 1);
    assert.equal(filterTickets(rows, 'zzz').length, 0);
  });
});

describe('wallet', () => {
  it('maps the summary; Total Credited / Used only when sent', () => {
    const w = toCustomerWallet(
      { customerId: ID, walletId: 'w', balance: '800.00', currency: 'INR', status: 'ACTIVE', transactionCount: 4, lastTransactionAt: null, totalCredited: '900.00' },
      NOW,
    );
    assert.equal(w.balanceLabel, '₹800');
    assert.equal(w.statusLabel, 'Active');
    assert.equal(w.totalCreditedLabel, '₹900');
    assert.equal(w.totalUsedLabel, '—');
    assert.equal(w.transactionCountText, '4');
    assert.equal(w.lastTransactionLabel, '—');
  });
  it('maps a ledger row: signed amount, previous balance in integer paise', () => {
    const r = toWalletTxnRow(txn(), NOW);
    assert.equal(r.typeLabel, 'Cash Top-Up');
    assert.equal(r.previousBalanceLabel, '₹300');
    assert.equal(r.balanceAfterLabel, '₹800');
    assert.equal(walletTxnAmountText(r), '+₹500');
    const debit = toWalletTxnRow(txn({ txnType: 'ORDER_DEBIT', amount: '-20.00', balanceAfter: '780.00' }), NOW);
    assert.equal(debit.debit, true);
    assert.equal(walletTxnAmountText(debit), '-₹20');
    assert.equal(debit.previousBalanceLabel, '₹800');
  });
  it('transaction detail shows present fields only, reference = tag or remarks', () => {
    const rows = walletTxnDetailRows(toWalletTxnRow(txn(), NOW)).flat();
    assert.deepEqual(
      rows.map((f) => f.label),
      ['Transaction ID', 'Type', 'Amount', 'Previous Balance', 'New Balance', 'Date/Time', 'Reference ID'],
    );
    assert.equal(rows.at(-1)?.value, 'OOTY-0042');
  });
  it('appends the next cursor page without repeating rows', () => {
    assert.deepEqual(appendUnique([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }], (r) => r.id), [{ id: 'a' }, { id: 'b' }]);
  });
});

describe('cash top-up (BR-18, BR-19)', () => {
  it('presets and cap are mobile’s', () => {
    assert.deepEqual([...TOP_UP_PRESETS_PAISE], [50_000, 100_000, 200_000, 500_000]);
    assert.equal(CASH_TOPUP_CAP_PAISE, 1_000_000);
  });
  it('BR-19: parses rupees to integer paise and rejects above the cap', () => {
    assert.deepEqual(parseTopUpAmount('500'), { ok: true, paise: 50_000 });
    assert.deepEqual(parseTopUpAmount('₹1,000.50'), { ok: true, paise: 100_050 });
    assert.deepEqual(parseTopUpAmount('10000'), { ok: true, paise: 1_000_000 });
    assert.deepEqual(parseTopUpAmount('10000.01'), { ok: false, error: 'A single cash top-up cannot exceed ₹10,000.' });
    for (const bad of ['', '0', '-5', '1.234', 'abc']) {
      assert.deepEqual(parseTopUpAmount(bad), { ok: false, error: 'Enter a cash amount greater than zero, with at most 2 decimals.' });
    }
  });
  it('BR-18: the fiscal tag is required, 3..60 characters, trimmed', () => {
    assert.deepEqual(validateFiscalTag('  OOTY-1 '), { ok: true, tag: 'OOTY-1' });
    assert.deepEqual(validateFiscalTag(' '), { ok: false, error: 'Enter the fiscal cash tag.' });
    assert.deepEqual(validateFiscalTag('ab'), { ok: false, error: 'The fiscal cash tag must be at least 3 characters.' });
    assert.deepEqual(validateFiscalTag('x'.repeat(61)), { ok: false, error: 'The fiscal cash tag can be at most 60 characters.' });
  });
  it('builds the body with the exact Money string of the paise', () => {
    assert.deepEqual(buildCashTopupBody({ amountPaise: 100_050, warehouseId: 'w', fiscalCashTag: 'T-1' }), {
      amount: '1000.50',
      warehouseId: 'w',
      fiscalCashTag: 'T-1',
    });
  });
  it('reuses one Idempotency-Key for a retry of the same top-up and a new one for a changed body', () => {
    let n = 0;
    const keys = createIdempotencyKeys(() => `k${++n}`);
    const body = buildCashTopupBody({ amountPaise: 50_000, warehouseId: 'w', fiscalCashTag: 'T-1' });
    const first = keys.keyFor(ID, body);
    assert.equal(keys.keyFor(ID, { ...body }), first);
    assert.notEqual(keys.keyFor(ID, { ...body, amount: '600.00' as never }), first);
    keys.reset();
    assert.notEqual(keys.keyFor(ID, body), first);
  });
  it('treats CONFLICT, 5xx and no answer as "may have gone through"', () => {
    assert.deepEqual(cashTopupError({ problem: { code: 'CONFLICT', status: 409 } }), {
      message: 'This top-up may have already gone through — check the wallet balance before retrying.',
      outcomeUnknown: true,
    });
    assert.equal(cashTopupError({ problem: { code: 'INTERNAL', status: 500 } }).outcomeUnknown, true);
    assert.equal(cashTopupError({ status: 0 }).outcomeUnknown, true);
    assert.deepEqual(cashTopupError({ problem: { code: 'CASH_LIMIT_EXCEEDED', status: 422 } }), {
      message: 'This amount is above the cash top-up limit.',
      outcomeUnknown: false,
    });
  });
  it('the top-up customer comes from the loaded profile (masked mobile only)', () => {
    const c = topUpCustomerFromProfile(toCustomerProfile(profileDto({ piiMasked: false, mobile: '+919876500164' }), NOW));
    assert.deepEqual(c, { customerUuid: ID, name: 'Lakshmi Narayan', code: 'CUS-1011', mobileMasked: '******0164', balancePaise: 30000 });
  });
  it('the receipt shows the server row', () => {
    const rows = toTopUpReceiptRows(toWalletTxnRow(txn(), NOW), txn(), { name: 'Lakshmi', warehouseName: 'Ooty' }).flat();
    assert.deepEqual(
      rows.map((f) => [f.label, f.value]),
      [
        ['Wallet Balance', '₹800'],
        ['Transaction ID', '22222222-2222-4222-8222-222222222222'],
        ['Customer', 'Lakshmi'],
        ['Fiscal Cash Tag', 'OOTY-0042'],
        ['Warehouse', 'Ooty'],
        ['Date & Time', '20 Dec 2026 · 10:00 AM'],
      ],
    );
  });
});
