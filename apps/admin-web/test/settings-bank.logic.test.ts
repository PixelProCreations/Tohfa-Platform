/**
 * Settings > TOHFA Bank Account Management logic (BR-331). Run with `npm run test:unit`.
 *
 * Pins the web port to the Super Admin mobile screen (origin/Dev: apps/mobile/src/roles/admin/
 * screens/warehouse/profile-settings/TohfaBankAccountManagementScreen.tsx): which rows are shown,
 * the counts, masking, the form checks, the POST/PATCH bodies and the primary safeguard.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAKE_PRIMARY_BODY,
  REMOVE_BODY,
  bankCounts,
  bankErrorMessage,
  bankFormError,
  buildCreateBody,
  canMakePrimary,
  checkIfsc,
  emptyBankForm,
  mapPlatformAccount,
  maskAccount,
  primaryAccountOf,
  removeBlocked,
  shortMaskAccount,
  visibleAccounts,
  type BankForm,
  type PlatformBankAccountDto,
} from '../src/app/features/settings/bank/bank-accounts.logic';

function dto(id: string, overrides: Partial<PlatformBankAccountDto> = {}): PlatformBankAccountDto {
  return {
    id,
    accountName: 'TOHFA Farming Pvt Ltd',
    bankName: 'HDFC Bank',
    accountNumberMasked: '****5678',
    ifscCode: 'HDFC0001234',
    branch: null,
    accountType: 'CURRENT',
    purpose: 'GENERAL',
    isPrimary: false,
    isActive: true,
    createdBy: 'u1',
    createdAt: '2026-12-01T04:30:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

const goodForm = (): BankForm => ({
  ...emptyBankForm(),
  bankName: 'HDFC Bank',
  accountHolder: 'TOHFA Farming Pvt Ltd',
  accountNumber: '50100012345678',
  confirmAccountNumber: '50100012345678',
  ifscCode: ' hdfc0001234 ',
});

describe('BR-331: bank account list (M16-S10)', () => {
  it('BR-331: removed (inactive) accounts are hidden, as mobile; counts are over the shown rows', () => {
    const shown = visibleAccounts({ items: [dto('a', { isPrimary: true }), dto('b', { isActive: false }), dto('c')] });
    assert.deepEqual(shown.map((a) => a.id), ['a', 'c']);
    assert.deepEqual(bankCounts(shown), { total: 2, verified: 2, pending: 0 });
    assert.deepEqual(visibleAccounts(null), []);
  });

  it('BR-331: the mapper is an allow-list; the number stays the server mask; branch null is blank', () => {
    const view = mapPlatformAccount(dto('a', { branch: null }));
    assert.deepEqual(Object.keys(view).sort(), [
      'accountHolderName', 'accountNumber', 'accountType', 'addedOn', 'bankName', 'branch', 'id', 'ifscCode', 'isPrimary', 'status',
    ]);
    assert.equal(view.accountNumber, '****5678');
    assert.equal(view.branch, '');
    assert.equal(view.status, 'verified');
    assert.equal(view.addedOn, '1 Dec 2026, 10:00 AM');
  });

  it('BR-331: the primary card shows the primary account, else the first', () => {
    const rows = visibleAccounts({ items: [dto('a'), dto('b', { isPrimary: true })] });
    assert.equal(primaryAccountOf(rows)?.id, 'b');
    assert.equal(primaryAccountOf(visibleAccounts({ items: [dto('a')] }))?.id, 'a');
    assert.equal(primaryAccountOf([]), null);
  });

  it('BR-331: masks show only the last 4 digits (mobile maskAccount / shortMaskAccount)', () => {
    assert.equal(maskAccount('****5678'), '*********5678');
    assert.equal(shortMaskAccount('****5678'), '******5678');
    assert.equal(maskAccount(''), '****');
  });
});

describe('BR-331: Add Bank Account form (M16-S11)', () => {
  it('BR-331: the checks run in mobile order and match the server patterns', () => {
    assert.equal(bankFormError(goodForm()), null);
    assert.equal(bankFormError({ ...goodForm(), bankName: '' }), 'bank.validation.bankName');
    assert.equal(bankFormError({ ...goodForm(), accountHolder: ' ' }), 'bank.validation.holder');
    assert.equal(bankFormError({ ...goodForm(), accountNumber: '1234567', confirmAccountNumber: '1234567' }), 'bank.validation.number');
    assert.equal(bankFormError({ ...goodForm(), accountNumber: '12345678a', confirmAccountNumber: '12345678a' }), 'bank.validation.number');
    assert.equal(bankFormError({ ...goodForm(), accountNumber: '1'.repeat(23), confirmAccountNumber: '1'.repeat(23) }), 'bank.validation.number');
    assert.equal(bankFormError({ ...goodForm(), confirmAccountNumber: '50100012345679' }), 'bank.validation.mismatch');
    assert.equal(bankFormError({ ...goodForm(), ifscCode: 'HDFC1001234' }), 'bank.validation.ifsc');
  });

  it('BR-331: the POST body: trimmed, IFSC upper-cased, first account primary, blank branch omitted, no purpose', () => {
    assert.deepEqual(buildCreateBody(goodForm(), 0), {
      accountName: 'TOHFA Farming Pvt Ltd',
      bankName: 'HDFC Bank',
      accountNumber: '50100012345678',
      ifscCode: 'HDFC0001234',
      accountType: 'CURRENT',
      isPrimary: true,
    });
    const second = buildCreateBody({ ...goodForm(), branch: ' Ooty ', accountType: 'SAVINGS' }, 2);
    assert.equal(second.isPrimary, false);
    assert.equal(second.branch, 'Ooty');
    assert.equal(second.accountType, 'SAVINGS');
  });

  it('BR-331: Find IFSC only normalises and format-checks (no invented bank or branch)', () => {
    assert.deepEqual(checkIfsc('  '), { ifsc: '', result: 'empty' });
    assert.deepEqual(checkIfsc('sbin0000123'), { ifsc: 'SBIN0000123', result: 'valid' });
    assert.deepEqual(checkIfsc('SBIN123'), { ifsc: 'SBIN123', result: 'invalid' });
  });
});

describe('BR-331: Make Primary and Remove (M16-S14, M16-S15)', () => {
  it('BR-331: the PATCH bodies are exactly { isPrimary: true } and { isActive: false }', () => {
    assert.deepEqual(MAKE_PRIMARY_BODY, { isPrimary: true });
    assert.deepEqual(REMOVE_BODY, { isActive: false });
  });

  it('BR-331: the primary cannot be removed while another active account exists; the last one can', () => {
    const [primary, other] = visibleAccounts({ items: [dto('a', { isPrimary: true }), dto('b')] });
    assert.equal(removeBlocked(primary, 2), true);
    assert.equal(removeBlocked(other, 2), false);
    assert.equal(removeBlocked(primary, 1), false);
    assert.equal(canMakePrimary(primary), false);
    assert.equal(canMakePrimary(other), true);
  });

  it('BR-331: a 422 shows the server field message; other failures the shared wording', () => {
    const v = { problem: { code: 'VALIDATION_FAILED', errors: { 'body.ifscCode': ['Invalid IFSC code'] } } };
    assert.equal(bankErrorMessage(v), 'Invalid IFSC code');
    assert.notEqual(bankErrorMessage({ problem: { code: 'FORBIDDEN' } }), '');
  });
});
