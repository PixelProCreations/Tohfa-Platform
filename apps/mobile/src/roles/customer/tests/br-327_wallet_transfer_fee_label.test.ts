/**
 * BR-327: the sender-only TRANSFER_FEE ledger row has its own history title (not the
 * "Wallet Transaction" fallback), in the view model and in both catalogues.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { presentTransaction } from '../api/walletMoney';
import en from '../../../i18n/customer.wallet.en.json';
import ta from '../../../i18n/customer.wallet.ta.json';

describe('BR-327: TRANSFER_FEE wallet history label', () => {
  it('BR-327: a transfer fee debit row has the "Transfer fee" title, is a debit and has no counterparty line', () => {
    const p = presentTransaction({ txnType: 'TRANSFER_FEE', amount: '-5.00' as Money });
    expect(p.title).toBe('Transfer fee');
    expect(p.credit).toBe(false);
    expect(p.counterpartyLine).toBeNull();
  });

  it('BR-327: English and Tamil catalogues carry the transferFee title key, and the screen maps TRANSFER_FEE to it', () => {
    const key = 'customer.wallet.tx.title.transferFee';
    expect((en as Record<string, string>)[key]).toBe('Transfer fee');
    expect((ta as Record<string, string>)[key]).toBeTypeOf('string');
    expect((ta as Record<string, string>)[key]).not.toBe((en as Record<string, string>)[key]);
    const src = readFileSync(join(__dirname, '..', 'screens', 'CustomerWalletScreen.tsx'), 'utf8');
    expect(src).toMatch(/TRANSFER_FEE:\s*'customer\.wallet\.tx\.title\.transferFee'/);
  });
});
