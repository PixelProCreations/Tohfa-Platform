/**
 * BR-315: a wallet transfer's history row names the other party ("From <name>" / "To <name>"),
 * by display name only. Plain Node: the row view model, the catalogues, and a source-reading check
 * that the wallet screen renders the line.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { presentTransaction } from '../api/walletMoney';
import type { WalletTransaction } from '../api/wallet';
import en from '../../../i18n/customer.wallet.en.json';
import ta from '../../../i18n/customer.wallet.ta.json';

type Tx = Pick<WalletTransaction, 'txnType' | 'amount' | 'counterparty'>;

describe('BR-315: wallet transfer row names the other party', () => {
  it('BR-315: a received transfer gets a "from" line with the sender name', () => {
    const tx: Tx = { txnType: 'TRANSFER_IN', amount: '200.00' as Money, counterparty: { displayName: 'Ganesh' } };
    expect(presentTransaction(tx).counterpartyLine).toEqual({ key: 'customer.wallet.tx.from', params: { name: 'Ganesh' } });
  });

  it('BR-315: a sent transfer gets a "to" line with the recipient name', () => {
    const tx: Tx = { txnType: 'TRANSFER_OUT', amount: '-200.00' as Money, counterparty: { displayName: 'Kumar' } };
    expect(presentTransaction(tx).counterpartyLine).toEqual({ key: 'customer.wallet.tx.to', params: { name: 'Kumar' } });
  });

  it('BR-315: null or absent counterparty gives no second line', () => {
    expect(presentTransaction({ txnType: 'TRANSFER_IN', amount: '200.00' as Money, counterparty: null }).counterpartyLine).toBeNull();
    expect(presentTransaction({ txnType: 'TOPUP_DIGITAL', amount: '200.00' as Money }).counterpartyLine).toBeNull();
    expect(presentTransaction({ txnType: 'TRANSFER_OUT', amount: '-5.00' as Money, counterparty: { displayName: '   ' } }).counterpartyLine).toBeNull();
  });

  it('BR-315: English and Tamil catalogues carry both keys with only the {{name}} placeholder', () => {
    for (const cat of [en, ta] as Array<Record<string, string>>) {
      for (const key of ['customer.wallet.tx.from', 'customer.wallet.tx.to']) {
        const v = cat[key];
        expect(v, key).toBeTypeOf('string');
        expect(v).toContain('{{name}}');
        expect(v!.match(/\{\{\w+\}\}/g)).toEqual(['{{name}}']);
      }
    }
    expect(ta['customer.wallet.tx.from']).not.toBe(en['customer.wallet.tx.from']);
    expect(ta['customer.wallet.tx.to']).not.toBe(en['customer.wallet.tx.to']);
  });

  it('BR-315: the wallet screen renders the counterparty line in the transaction row (source check)', () => {
    const src = readFileSync(join(__dirname, '..', 'screens', 'CustomerWalletScreen.tsx'), 'utf8');
    const row = src.slice(src.indexOf('function TransactionRow'), src.indexOf('export const CustomerWalletScreen'));
    expect(row).toMatch(/p\.counterpartyLine/);
    expect(row).toMatch(/t\(p\.counterpartyLine\.key,\s*p\.counterpartyLine\.params\)/);
    expect(row).not.toMatch(/mobile/i);
  });

  it('BR-315: the client type carries counterparty as name only', () => {
    const src = readFileSync(join(__dirname, '..', 'api', 'wallet.ts'), 'utf8');
    expect(src).toMatch(/counterparty\?:\s*\{\s*displayName:\s*string\s*\}\s*\|\s*null/);
  });
});
