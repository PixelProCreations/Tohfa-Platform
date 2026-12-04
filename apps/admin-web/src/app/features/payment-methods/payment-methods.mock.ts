/**
 * MOCK DATA for the Payment Methods screen — the only file that holds it. 62.png exactly: UPI, card
 * and net banking active, cash disabled, the "Cash" pill selected.
 *
 * Reconnecting to the API replaces payment-methods.service.ts's use of this file.
 */
import type { PaymentSettings } from './payment-methods.logic';

export const MOCK_PAYMENT_SETTINGS: PaymentSettings = {
  defaultTab: 'CASH',
  active: { UPI: true, CARD: true, NET_BANKING: true, CASH: false },
};
