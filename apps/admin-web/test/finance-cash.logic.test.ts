/** Daily cash close (BR-74), the customer lookup, top-up history and flagged wallets; the top-up body the Customers flow sends. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { attentionCards, attentionCounts, cashCloseBody, cashDifference, lookupQuery, topUpRow } from '../src/app/features/finance/finance-cash.logic';
import { buildCashTopupBody, parseTopUpAmount, validateFiscalTag } from '../src/app/features/customers/customers.logic';
import type { FlaggedWalletDto } from '../src/app/features/finance/finance.types';

const W = '3f2c1a9e-0000-4000-8000-000000000002';

describe('BR-74: daily cash close', () => {
  it('BR-74: sends the counted cash as an exact decimal string and the note only when typed', () => {
    assert.deepEqual(cashCloseBody({ date: '2026-12-28', counted: '1,250.5', note: ' short ', warehouseId: W }), { date: '2026-12-28', warehouseId: W, countedCash: '1250.50', note: 'short' });
    assert.deepEqual(cashCloseBody({ date: '2026-12-28', counted: '0', note: ' ', warehouseId: W }), { date: '2026-12-28', warehouseId: W, countedCash: '0.00' });
  });

  it('BR-74: refuses an unreadable count or no warehouse', () => {
    for (const counted of ['', 'abc', '-1', '1.234']) assert.equal(cashCloseBody({ date: '2026-12-28', counted, note: '', warehouseId: W }), null, counted);
    assert.equal(cashCloseBody({ date: '2026-12-28', counted: '1', note: '', warehouseId: '' }), null);
  });

  it('BR-74: previews counted minus expected in paise, signed', () => {
    assert.equal(cashDifference('100.10', '100.30'), -20);
    assert.equal(cashDifference('100.30', '100.10'), 20);
    assert.equal(cashDifference('', '100.10'), null);
  });
});

describe('customer lookup', () => {
  it('asks only for a full mobile number or a code', () => {
    assert.deepEqual(lookupQuery('98765 43210'), { mobile: '9876543210' });
    assert.deepEqual(lookupQuery('+91-9876543210'), { mobile: '+919876543210' });
    assert.equal(lookupQuery('98765'), null);
    assert.equal(lookupQuery('T'), null);
    assert.deepEqual(lookupQuery(' TOHFA-C-1 '), { code: 'TOHFA-C-1' });
    assert.equal(lookupQuery('x'.repeat(41)), null);
  });
});

describe('BR-18 / BR-19: the cash top-up payload', () => {
  it('BR-19: is an exact decimal string within the cap, with the trimmed fiscal tag (BR-18)', () => {
    const amount = parseTopUpAmount('500.5');
    const tag = validateFiscalTag('  FCT-1 ');
    assert.ok(amount.ok && tag.ok);
    assert.deepEqual(buildCashTopupBody({ amountPaise: amount.paise, warehouseId: W, fiscalCashTag: tag.tag }), { amount: '500.50', warehouseId: W, fiscalCashTag: 'FCT-1' });
    assert.equal(parseTopUpAmount('0').ok, false);
    assert.equal(validateFiscalTag('ab').ok, false);
  });
});

describe('wallet history and attention', () => {
  it('shows a top-up as the ledger has it', () => {
    const row = topUpRow({ id: 't', walletId: 'w', customerId: 'c', customerName: null, txnType: 'TOPUP_CASH', txnCode: 'TXN-1', amount: '500.00', balanceAfter: '900.00', fiscalCashTag: null, warehouseId: null, performedAt: '2026-12-28T05:00:00Z', status: 'COMPLETED' });
    assert.deepEqual([row.code, row.customer, row.tag, row.amount], ['TXN-1', '—', '—', '₹500']);
  });

  it('turns each server flag into a card, an unknown one included', () => {
    const wallet: FlaggedWalletDto = { walletId: 'w1', ownerType: 'CUSTOMER', customerId: 'c1', farmerId: null, ownerName: 'Asha', balance: '-20.00', status: 'FROZEN', flags: ['NEGATIVE_BALANCE', 'FROZEN', 'PENDING_RECONCILIATION', 'NEW_FLAG'], recentTxnCount: 4 };
    const cards = attentionCards([wallet]);
    assert.deepEqual(cards.map((c) => c.category), ['failed', 'pending', 'reconciliation', 'reconciliation']);
    assert.equal(cards[0]?.amount, '-₹20');
    assert.deepEqual(attentionCounts(cards), { all: 4, pending: 1, failed: 1, fiscal: 0, reconciliation: 2 });
  });
});
