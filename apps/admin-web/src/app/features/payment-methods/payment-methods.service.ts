/**
 * Payment methods — currently served from MOCK DATA (payment-methods.mock.ts). No HttpClient.
 *
 * Reconnecting is a change to this one file:
 * - `settings` → `GET   /admin/payment-methods?status=all` (listPaymentMethods, `payment.method.configure`)
 * - `save`     → one `PATCH /admin/payment-methods/{id}` (updatePaymentMethodPatch) per changed row with
 *                `{ isActive }`, and `{ isDefault: true }` on the method the selected pill names.
 *
 * SPEC GAPS between the designs (61, 62) and the API — the mock fills them, the API cannot yet:
 * 1. `ConfiguredPaymentMethod.type` is CASH / UPI / BANK_TRANSFER / CARD: there is no NET_BANKING
 *    (mapped to BANK_TRANSFER) and no WALLET, although the design offers a "Wallet" pill (BR-17 makes
 *    the wallet the primary checkout method).
 * 2. The modal's channel switches (Customer Payments, Wallet Top-ups, Warehouse Counter Payments) have
 *    no API field; they are derived from the method switches (payment-methods.logic.ts).
 * 3. Saving several rows is several PATCH calls with no batch/atomic endpoint and no audit contract.
 * 4. 62.png selects the "Cash" pill while Cash is disabled; nothing in the spec says whether the
 *    default method must be active, so the screen does not enforce it.
 */
import { Injectable } from '@angular/core';
import { of, type Observable } from 'rxjs';
import type { PaymentSettings } from './payment-methods.logic';
import { MOCK_PAYMENT_SETTINGS } from './payment-methods.mock';

@Injectable({ providedIn: 'root' })
export class PaymentMethodsService {
  /** The in-memory store, so saved settings survive navigation in this session. */
  private saved: PaymentSettings = { ...MOCK_PAYMENT_SETTINGS, active: { ...MOCK_PAYMENT_SETTINGS.active } };

  settings(): Observable<PaymentSettings> {
    return of(this.saved);
  }

  save(next: PaymentSettings): Observable<PaymentSettings> {
    this.saved = { ...next, active: { ...next.active } };
    return of(this.saved);
  }
}
