/** Accounts & Finance money and dates: decimal strings through integer paise, IST report ranges (mobile finance-expenses/mappers). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastDays, profitLossRange } from '../src/app/features/finance/finance-dates.logic';
import { moneyText, paiseOf, paiseText, signedPaiseText, sumMoney } from '../src/app/features/finance/finance-money.logic';

describe('finance money', () => {
  it('reads the API decimal string into exact integer paise, signed ones included', () => {
    assert.equal(paiseOf('19.99'), 1999);
    assert.equal(paiseOf('35000.00'), 3_500_000);
    assert.equal(paiseOf('-12.5'), -1250);
    assert.equal(paiseOf('1.005'), null);
    assert.equal(paiseOf(''), null);
    assert.equal(paiseOf(null), null);
    assert.equal(paiseOf(undefined), null);
  });

  it('formats with Indian grouping, drops .00 and dashes what the API did not send', () => {
    assert.equal(moneyText('1234567.00'), '₹12,34,567');
    assert.equal(moneyText('21980.50'), '₹21,980.50');
    assert.equal(moneyText('0.00'), '₹0');
    assert.equal(moneyText(undefined), '—');
    assert.equal(moneyText('abc'), '—');
    assert.equal(paiseText(null), '—');
    assert.equal(signedPaiseText(-150), '-₹1.50');
    assert.equal(signedPaiseText(150), '₹1.50');
  });

  it('sums without float drift, and gives no total when one amount is malformed', () => {
    assert.equal(sumMoney(['0.10', '0.20']), 30);
    assert.equal(sumMoney(Array.from({ length: 100 }, () => '1.01')), 10_100);
    assert.equal(sumMoney([]), 0);
    assert.equal(sumMoney(['1.00', 'x']), null);
  });
});

describe('finance report ranges', () => {
  it('counts today in the last 7 and 30 days', () => {
    assert.deepEqual(lastDays('2026-12-28', 7), { from: '2026-12-22', to: '2026-12-28' });
    assert.deepEqual(lastDays('2026-12-28', 30), { from: '2026-11-29', to: '2026-12-28' });
  });

  it('gives the four Profit & Loss periods', () => {
    assert.deepEqual(profitLossRange('thisMonth', '2026-12-28'), { from: '2026-12-01', to: '2026-12-28' });
    assert.deepEqual(profitLossRange('lastMonth', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
    assert.deepEqual(profitLossRange('lastMonth', '2028-03-31'), { from: '2028-02-01', to: '2028-02-29' });
    assert.deepEqual(profitLossRange('thisQuarter', '2026-12-28'), { from: '2026-10-01', to: '2026-12-28' });
    assert.deepEqual(profitLossRange('thisQuarter', '2026-05-02'), { from: '2026-04-01', to: '2026-05-02' });
    assert.deepEqual(profitLossRange('thisYear', '2026-12-28'), { from: '2026-01-01', to: '2026-12-28' });
  });
});
