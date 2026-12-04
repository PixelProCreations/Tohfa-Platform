/**
 * Customer Wallet — currently served from MOCK DATA (customer-wallet.mock.ts). No HttpClient.
 *
 * The method shapes are those an HTTP client of docs/openapi.yaml would have, so reconnecting is a
 * change to this one file:
 * - `wallet`  → `GET  /admin/customers/{customerId}/wallet` (getAdminCustomerWallet, `customer.wallet.view`,
 *               BR-93 / BR-129) plus `GET /admin/customers/{customerId}/wallet/transactions` for the entries.
 * - `deduct`  → `POST /admin/wallets/{customerId}/deduct` (deductCustomerWallet, `wallet.manual_credit_debit`,
 *               `Idempotency-Key` required, body `{ amount: Money, reason }`).
 * - Cash Top-Up is the existing `/wallet/cash-topup` screen (`POST /admin/wallets/{customerId}/cash-topup`).
 *
 * SPEC GAPS between the designs (63, 65, 66) and the API — the mock fills them, the API cannot yet:
 * 1. No platform-wide wallet transaction list: the API lists one customer's ledger only, so the
 *    66.png table (`list`) and its KPI tiles (`kpis`: liability, period top-ups/debits/refunds/
 *    reversals, pending/failed, count) have no endpoint.
 * 2. Ledger rows carry `status: COMPLETED` only (BR-129); the design's Pending / Failed rows and the
 *    Top-up / Debit / Refund / Reversal badge vocabulary have no API source.
 * 3. The deduct body has only `amount` and a free-text `reason` (max 300): there is no reason
 *    category, fiscal cash tag or description field, so they are joined into `reason`.
 * 4. The deduct preset amounts are "Config-driven" but no `system_config` key exists for them.
 * 5. `deductCustomerWallet` cites `x-business-rules: [BR-17]` and its description cites BR-170,
 *    which is the pickup-points rule — no business rule in docs/rules.md governs manual deductions.
 */
import { Injectable } from '@angular/core';
import { fromPaise, toPaise, type Money, type Paise } from '@tohfa/shared-types';
import { of, throwError, type Observable } from 'rxjs';
import {
  applyDeduction,
  applyDeductionToKpis,
  filterTransactions,
  istTimestamp,
  nextWalletTxnId,
  summarizeLedger,
  type CustomerWallet,
  type ReasonCategory,
  type TxnFilter,
  type WalletEntry,
  type WalletKpis,
  type WalletTxnRow,
} from './customer-wallet.logic';
import {
  MOCK_DEDUCT_PRESETS_PAISE,
  MOCK_MASKED_MOBILE,
  MOCK_RAVI_WALLET_ID,
  MOCK_ROW_DETAILS,
  MOCK_WALLET_KPIS,
  MOCK_WALLET_TRANSACTIONS,
  mockRaviWallet,
} from './customer-wallet.mock';

export type WalletTxnPage = { items: WalletTxnRow[]; page: number; pageSize: number; total: number };

/** The deduct request as the screen builds it; `reason` is what the API would receive (gap 3). */
export type DeductRequest = {
  amount: Money;
  reasonCategory: ReasonCategory;
  fiscalTag: string;
  description: string;
  reason: string;
};

export type DeductResult = { transactionId: string; entry: WalletEntry; wallet: CustomerWallet };

@Injectable({ providedIn: 'root' })
export class CustomerWalletService {
  /** The in-memory store, newest first, so a deduction survives navigation in this session. */
  private rows: WalletTxnRow[] = [...MOCK_WALLET_TRANSACTIONS];
  private kpiState: WalletKpis = { ...MOCK_WALLET_KPIS };
  private readonly wallets = new Map<string, CustomerWallet>();
  /** Idempotency-Key → result, so a replayed deduction moves money once (CLAUDE.md §2.4). */
  private readonly replays = new Map<string, DeductResult>();

  kpis(): Observable<WalletKpis> {
    return of(this.kpiState);
  }

  list(filter: TxnFilter, page: number, pageSize: number): Observable<WalletTxnPage> {
    const matching = filterTransactions(this.rows, filter);
    const last = Math.max(1, Math.ceil(matching.length / pageSize));
    const current = Math.min(Math.max(1, page), last);
    const start = (current - 1) * pageSize;
    return of({ items: matching.slice(start, start + pageSize), page: current, pageSize, total: matching.length });
  }

  /** A known customer returns their wallet; any other id returns 65.png's Ravi Kumar. */
  wallet(customerId: string): Observable<CustomerWallet> {
    return of(this.resolve(customerId));
  }

  /** "Today" for relative dates (`YYYY-MM-DD`, IST). */
  today(): string {
    return istTimestamp(new Date()).slice(0, 10);
  }

  presets(): Observable<readonly Paise[]> {
    return of(MOCK_DEDUCT_PRESETS_PAISE);
  }

  deduct(customerId: string, body: DeductRequest, idempotencyKey: string): Observable<DeductResult> {
    const replay = this.replays.get(idempotencyKey);
    if (replay) return of(replay);
    const current = this.resolve(customerId);
    const at = istTimestamp(new Date());
    const amountPaise = toPaise(body.amount);
    // The server's checks, repeated so the mock refuses what the API would (positive, no overdraw).
    const result = applyDeduction(current, { amountPaise, reference: body.fiscalTag.trim(), details: body.description.trim(), at });
    if (!result.ok) return throwError(() => new Error(result.error));

    const transactionId = nextWalletTxnId(this.rows.map((r) => r.id));
    this.wallets.set(current.customerId, result.wallet);
    this.rows = [
      {
        id: transactionId,
        customerId: current.customerId,
        customerName: current.name,
        customerCode: current.code,
        type: 'DEBIT',
        amountPaise: -amountPaise,
        balanceAfterPaise: result.wallet.balancePaise,
        at,
        status: 'COMPLETED',
      },
      ...this.rows,
    ];
    this.kpiState = applyDeductionToKpis(this.kpiState, amountPaise);
    const done: DeductResult = { transactionId, entry: result.entry, wallet: result.wallet };
    this.replays.set(idempotencyKey, done);
    return of(done);
  }

  /** Money string for a paise amount — the API's request representation. */
  toMoney(paise: Paise): Money {
    return fromPaise(paise);
  }

  private resolve(customerId: string): CustomerWallet {
    const cached = this.wallets.get(customerId);
    if (cached) return cached;
    const own = this.rows.filter((r) => r.customerId === customerId);
    const first = own[0];
    let wallet: CustomerWallet;
    if (first === undefined) {
      wallet = this.wallets.get(MOCK_RAVI_WALLET_ID) ?? mockRaviWallet(this.today());
    } else {
      // A list customer: their wallet is built from their own ledger rows (BR-93e: balance = sum).
      const entries: WalletEntry[] = own.map((r) => ({
        id: r.id,
        kind: r.type,
        at: r.at,
        reference: r.id,
        details: MOCK_ROW_DETAILS[r.type],
        amountPaise: r.amountPaise,
        status: r.status,
      }));
      wallet = {
        customerId,
        name: first.customerName,
        code: first.customerCode,
        maskedMobile: MOCK_MASKED_MOBILE,
        ...summarizeLedger(entries),
        entries,
      };
    }
    this.wallets.set(wallet.customerId, wallet);
    return wallet;
  }
}
