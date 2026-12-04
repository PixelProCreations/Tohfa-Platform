/**
 * Pure logic behind the Payment Methods screen and its Save Changes modal (designs 61, 62).
 * Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CHANNEL_ORDER,
  METHOD_ORDER,
  TAB_ORDER,
  changedMethods,
  channelSummary,
  countMethods,
  isDirty,
  selectTab,
  toggleMethod,
  type PaymentSettings,
} from '../src/app/features/payment-methods/payment-methods.logic';
import { MOCK_PAYMENT_SETTINGS } from '../src/app/features/payment-methods/payment-methods.mock';

const ALL_ON: PaymentSettings = { defaultTab: 'WALLET', active: { UPI: true, CARD: true, NET_BANKING: true, CASH: true } };

describe('method counters (62.png stat tiles)', () => {
  it('counts the drawn state as 3 active and 1 disabled', () => {
    assert.deepEqual(countMethods(MOCK_PAYMENT_SETTINGS.active), { active: 3, disabled: 1 });
  });

  it('updates live as methods are toggled', () => {
    const off = toggleMethod(MOCK_PAYMENT_SETTINGS, 'UPI');
    assert.deepEqual(countMethods(off.active), { active: 2, disabled: 2 });
    const on = toggleMethod(MOCK_PAYMENT_SETTINGS, 'CASH');
    assert.deepEqual(countMethods(on.active), { active: 4, disabled: 0 });
  });

  it('toggling never mutates the saved settings', () => {
    toggleMethod(MOCK_PAYMENT_SETTINGS, 'UPI');
    assert.equal(MOCK_PAYMENT_SETTINGS.active.UPI, true);
  });
});

describe('dirty tracking (Cancel reverts, Save persists)', () => {
  it('is clean until something changes, and clean again when toggled back', () => {
    assert.equal(isDirty(MOCK_PAYMENT_SETTINGS, MOCK_PAYMENT_SETTINGS), false);
    const changed = toggleMethod(MOCK_PAYMENT_SETTINGS, 'CARD');
    assert.equal(isDirty(MOCK_PAYMENT_SETTINGS, changed), true);
    assert.equal(isDirty(MOCK_PAYMENT_SETTINGS, toggleMethod(changed, 'CARD')), false);
  });

  it('the default tab counts as a change', () => {
    assert.equal(isDirty(MOCK_PAYMENT_SETTINGS, selectTab(MOCK_PAYMENT_SETTINGS, 'UPI')), true);
  });

  it('lists the methods whose switch changed, in screen order', () => {
    const changed = toggleMethod(toggleMethod(MOCK_PAYMENT_SETTINGS, 'CASH'), 'UPI');
    assert.deepEqual(changedMethods(MOCK_PAYMENT_SETTINGS, changed), ['UPI', 'CASH']);
  });
});

describe('changes summary (61.png)', () => {
  it('BR-17: the drawn state reads Customer Payments and Wallet Top-ups enabled, Warehouse Counter Payments disabled', () => {
    assert.deepEqual(channelSummary(MOCK_PAYMENT_SETTINGS.active), [
      { channel: 'CUSTOMER_PAYMENTS', enabled: true },
      { channel: 'WALLET_TOPUPS', enabled: true },
      { channel: 'WAREHOUSE_COUNTER', enabled: false },
    ]);
  });

  it('BR-18: counter payments follow the Cash method (cash is collected at the warehouse)', () => {
    const summary = channelSummary(ALL_ON.active);
    assert.equal(summary.find((c) => c.channel === 'WAREHOUSE_COUNTER')?.enabled, true);
  });

  it('BR-17: wallet top-ups need at least one digital method (UPI, card or net banking)', () => {
    const cashOnly = { UPI: false, CARD: false, NET_BANKING: false, CASH: true };
    const summary = channelSummary(cashOnly);
    assert.equal(summary.find((c) => c.channel === 'WALLET_TOPUPS')?.enabled, false);
    assert.equal(summary.find((c) => c.channel === 'CUSTOMER_PAYMENTS')?.enabled, true);
  });

  it('every method off disables every channel', () => {
    const none = { UPI: false, CARD: false, NET_BANKING: false, CASH: false };
    assert.ok(channelSummary(none).every((c) => !c.enabled));
  });
});

describe('screen order', () => {
  it('matches the design: rows UPI, card, net banking, cash; tabs Cash, UPI, Card, Wallet', () => {
    assert.deepEqual(METHOD_ORDER, ['UPI', 'CARD', 'NET_BANKING', 'CASH']);
    assert.deepEqual(TAB_ORDER, ['CASH', 'UPI', 'CARD', 'WALLET']);
    assert.deepEqual(CHANNEL_ORDER, ['CUSTOMER_PAYMENTS', 'WALLET_TOPUPS', 'WAREHOUSE_COUNTER']);
    assert.equal(MOCK_PAYMENT_SETTINGS.defaultTab, 'CASH');
  });
});
