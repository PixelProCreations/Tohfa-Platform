/**
 * BR-327 (owner Figma designs 2026-12-17, "Send Money"): plain-Node checks of the pure Send Money
 * logic (utils/sendMoney.ts), the API client payloads, both catalogues, and source-reading wiring
 * checks of the screens (React screens cannot render in this test environment).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import {
  AVATAR_TONES,
  avatarToneFor,
  buildTransferTarget,
  canSendMoney,
  checkSendAmount,
  filterRecipients,
  formatIndianMobile,
  initialsOf,
  isValidWalletCode,
  lookupIdentifier,
  normalizeWalletCodeInput,
  recipientDetailLine,
  successMessage,
  toggleOtpVisibility,
  type TransferConfig,
} from '../utils/sendMoney';
import { buildCreateTransferBody } from '../api/transfers';
import en from '../../../i18n/customer.wallet.en.json';
import ta from '../../../i18n/customer.wallet.ta.json';

const m = (v: string) => v as Money;
const cfg: TransferConfig = { minAmount: m('10.00'), maxPerTxn: m('2000.00'), fee: m('0.00'), otpRequired: true, noteMaxLength: 100 };
const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');

describe('BR-327: recipient display', () => {
  it('BR-327: initials are the first letters of the first and last name part', () => {
    expect(initialsOf('Ramesh Kumar')).toBe('RK');
    expect(initialsOf('  ramesh   s  kumar ')).toBe('RK');
    expect(initialsOf('Asha')).toBe('A');
    expect(initialsOf('   ')).toBe('');
  });

  it('BR-327: avatar tones cycle green, orange, pink, blue, teal by position', () => {
    expect(AVATAR_TONES).toEqual(['green', 'orange', 'pink', 'blue', 'teal']);
    expect([0, 1, 2, 3, 4, 5, 6].map(avatarToneFor)).toEqual(['green', 'orange', 'pink', 'blue', 'teal', 'green', 'orange']);
  });

  it('BR-327: an E.164 Indian mobile is shown as "+91 98765 43210"', () => {
    expect(formatIndianMobile('+919876543210')).toBe('+91 98765 43210');
    expect(formatIndianMobile('+14155550100')).toBe('+14155550100');
  });

  it('BR-327: the card detail line is the mobile in mobile mode and "TOHFA Wallet • code" in wallet mode', () => {
    expect(recipientDetailLine({ mode: 'mobile', mobile: '+919876543210' })).toEqual({ text: '+91 98765 43210' });
    expect(recipientDetailLine({ mode: 'wallet', walletCode: 'TOHFA123456782' }))
      .toEqual({ key: 'customer.wallet.send.walletLine', params: { code: 'TOHFA123456782' } });
  });
});

describe('BR-327: wallet ID input', () => {
  it('BR-327: wallet ID is TOHFA + 9 digits with a Luhn check digit (same rule as the API)', () => {
    expect(isValidWalletCode('TOHFA123456782')).toBe(true);
    expect(isValidWalletCode('TOHFA123456781')).toBe(false);
    expect(isValidWalletCode('TOHFA12345678')).toBe(false);
    expect(normalizeWalletCodeInput(' tohfa 1234-5678 2 ')).toBe('TOHFA123456782');
    expect(normalizeWalletCodeInput('x'.repeat(30))).toHaveLength(14);
  });

  it('BR-327: the auto-lookup fires only for a complete, valid identifier', () => {
    expect(lookupIdentifier('mobile', '98765 4321')).toBeNull();
    expect(lookupIdentifier('mobile', '98765 43210')).toEqual({ mobile: '+919876543210' });
    expect(lookupIdentifier('wallet', 'TOHFA123456781')).toBeNull();
    expect(lookupIdentifier('wallet', 'tohfa123456782')).toEqual({ walletCode: 'TOHFA123456782' });
  });
});

describe('BR-327: amount and button rules', () => {
  it('BR-327: amount within the server limits and amount + fee not above the balance', () => {
    expect(checkSendAmount('', cfg, '1280.00')).toEqual({ ok: false, reason: 'empty' });
    expect(checkSendAmount('abc', cfg, '1280.00')).toEqual({ ok: false, reason: 'invalid' });
    expect(checkSendAmount('9.99', cfg, '1280.00')).toEqual({ ok: false, reason: 'below_min' });
    expect(checkSendAmount('2000.01', cfg, '5000.00')).toEqual({ ok: false, reason: 'above_max' });
    expect(checkSendAmount('500', cfg, '1280.00')).toEqual({ ok: true, amount: '500.00', fee: '0.00', total: '500.00' });
    expect(checkSendAmount('1280.00', { ...cfg, fee: m('0.01') }, '1280.00')).toEqual({ ok: false, reason: 'exceeds_balance' });
    expect(checkSendAmount('100.10', { ...cfg, fee: m('2.35') }, '1280.00')).toEqual({ ok: true, amount: '100.10', fee: '2.35', total: '102.45' });
    expect(checkSendAmount('500', null, '1280.00')).toEqual({ ok: false, reason: 'no_config' });
  });

  it('BR-327: Send Money is enabled only with a resolved recipient, a valid amount and nothing pending', () => {
    const okAmount = checkSendAmount('500', cfg, '1280.00');
    expect(canSendMoney({ recipientResolved: true, amount: okAmount, busy: false })).toBe(true);
    expect(canSendMoney({ recipientResolved: false, amount: okAmount, busy: false })).toBe(false);
    expect(canSendMoney({ recipientResolved: true, amount: checkSendAmount('5000', cfg, '9000.00'), busy: false })).toBe(false);
    expect(canSendMoney({ recipientResolved: true, amount: okAmount, busy: true })).toBe(false);
  });

  it('BR-327: the OTP is hidden by default and the eye toggles it', () => {
    expect(toggleOtpVisibility(true)).toBe(false);
    expect(toggleOtpVisibility(false)).toBe(true);
  });
});

describe('BR-327: payloads', () => {
  it('BR-327: the target carries exactly one identifier', () => {
    expect(buildTransferTarget({ mode: 'mobile', mobile: '+919876543210', walletCode: 'TOHFA123456782' })).toEqual({ recipientMobile: '+919876543210' });
    expect(buildTransferTarget({ mode: 'wallet', mobile: '+919876543210', walletCode: 'TOHFA123456782' })).toEqual({ recipientWalletCode: 'TOHFA123456782' });
    expect(buildTransferTarget({ mode: 'wallet' })).toBeNull();
  });

  it('BR-327: the create body has one identifier, the amount, a trimmed note when present and the OTP when given', () => {
    expect(buildCreateTransferBody({ recipientWalletCode: 'TOHFA123456782' }, '500.00' as Money, '  rent ', { challengeId: 'c1', code: '123456' }))
      .toEqual({ recipientWalletCode: 'TOHFA123456782', amount: '500.00', note: 'rent', otp: { challengeId: 'c1', code: '123456' } });
    expect(buildCreateTransferBody({ recipientMobile: '+919876543210' }, '10.00' as Money, '   ', undefined))
      .toEqual({ recipientMobile: '+919876543210', amount: '10.00' });
  });

  it('BR-327: the success message names the amount, the recipient and the number or wallet ID used', () => {
    // BR-150g: the server only ever sends the MASKED name to a customer, so that is what the card shows.
    expect(successMessage({ amount: '500.00' as Money, displayName: 'R*** K***' }, { mode: 'mobile', mobile: '+919876543210' }))
      .toEqual({ amount: '₹ 500.00', name: 'R*** K***', contact: '+91 98765 43210' });
    expect(successMessage({ amount: '500.00' as Money, displayName: 'R*** K***' }, { mode: 'wallet', walletCode: 'TOHFA123456782' }))
      .toEqual({ amount: '₹ 500.00', name: 'R*** K***', contact: 'TOHFA123456782' });
  });
});

describe('BR-327: Search person', () => {
  const people = [
    // BR-150g: recent recipients carry the masked name (e.g. 'R*** K***'), so a name search can only match its letters.
    { displayName: 'R*** K***', mobile: '+919876543210', walletCode: 'TOHFA123456782' },
    { displayName: 'P*** S***', mobile: '+919812345678', walletCode: 'TOHFA000000000' },
  ];
  it('BR-327: typing filters by the (masked) name (any case) or by digits', () => {
    expect(filterRecipients(people, '')).toEqual(people);
    expect(filterRecipients(people, 'p')).toEqual([people[1]]);
    expect(filterRecipients(people, 'R*')).toEqual([people[0]]);
    expect(filterRecipients(people, '98765').map((p) => p.displayName)).toEqual(['R*** K***']);
    expect(filterRecipients(people, '+91 98123').map((p) => p.displayName)).toEqual(['P*** S***']);
    expect(filterRecipients(people, 'nobody')).toEqual([]);
  });
});

describe('BR-327: catalogues and wiring', () => {
  const keys = [
    'customer.wallet.send.sendTo', 'customer.wallet.send.mode.mobile', 'customer.wallet.send.mode.wallet',
    'customer.wallet.send.walletIdLabel', 'customer.wallet.send.walletIdPlaceholder', 'customer.wallet.send.walletIdA11y',
    'customer.wallet.send.clearA11y', 'customer.wallet.send.contactsA11y', 'customer.wallet.send.walletLine',
    'customer.wallet.send.error.invalidWalletId', 'customer.wallet.send.error.noWallet',
    'customer.wallet.send.error.belowMin', 'customer.wallet.send.error.aboveMax',
    'customer.wallet.send.search.placeholder', 'customer.wallet.send.search.section', 'customer.wallet.send.search.empty',
    'customer.wallet.send.search.noMatch', 'customer.wallet.send.search.loadError',
    'customer.wallet.send.fee', 'customer.wallet.send.otp.title', 'customer.wallet.send.otp.helper',
    'customer.wallet.send.otp.placeholder', 'customer.wallet.send.otp.show', 'customer.wallet.send.otp.hide',
    'customer.wallet.send.otp.resend', 'customer.wallet.send.otp.resendIn', 'customer.wallet.send.otp.required',
    'customer.wallet.yourWalletId', 'customer.wallet.walletIdShareA11y', 'customer.wallet.send.checkingA11y',
  ];
  it('BR-327: English and Tamil carry every new key with the same placeholders', () => {
    const e = en as Record<string, string>;
    const tm = ta as Record<string, string>;
    for (const k of keys) {
      expect(e[k], k).toBeTypeOf('string');
      expect(tm[k], k).toBeTypeOf('string');
      expect((tm[k]!.match(/\{\{\w+\}\}/g) ?? []).sort(), k).toEqual((e[k]!.match(/\{\{\w+\}\}/g) ?? []).sort());
    }
    expect(e['customer.wallet.send.walletLine']).toContain('{{code}}');
  });

  it('BR-327: the Send Money screen is wired to the new API and the design states', () => {
    const src = read('../screens/CustomerSendMoneyScreen.tsx');
    for (const needle of ['useTransferConfig', 'useRecentRecipients', 'useRequestTransferOtp', 'useSendTransfer',
      'secureTextEntry', 'txnCode', 'balanceAfter', 'customerFonts.editorial', 'checkSendAmount', 'canSendMoney',
      'lookupIdentifier', 'filterRecipients', 'avatarToneFor', "t('customer.wallet.send.fee')", 'quote.total']) {
      expect(src, needle).toContain(needle);
    }
    // BR-324 / design: vector icons only, no pictures; no literal hex colours.
    expect(src).not.toMatch(/require\([^)]*\.(png|jpe?g|webp)/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(src).not.toContain('/500');
  });

  it('BR-327: the Wallet screen shows the own wallet ID', () => {
    const src = read('../screens/CustomerWalletScreen.tsx');
    expect(src).toContain('walletCode');
    expect(src).toContain("t('customer.wallet.yourWalletId')");
  });
});
