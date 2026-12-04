/**
 * Pure logic behind the Payment Methods screen (62.png) and its Save Changes modal (61.png).
 * No Angular imports, so it is unit-tested directly (apps/admin-web/test/payment-methods.logic.test.ts).
 *
 * The screen has two controls:
 * - one switch per payment method row (UPI, Credit / Debit card, Net Banking, Cash);
 * - the Cash / UPI / Card / Wallet pills. In 62.png the "Cash" pill is selected while all four rows
 *   are listed (Cash itself disabled), so the pills do NOT filter the rows. They are read as the
 *   checkout's default method (`ConfiguredPaymentMethod.isDefault` in docs/openapi.yaml); Wallet is a
 *   pill because the wallet is the primary method (BR-17) even though it is not a configurable row.
 *
 * The modal's "Changes summary" is derived from the method switches, which reproduces 61.png exactly
 * from 62.png's state (see `channelSummary`).
 */

export type MethodId = 'UPI' | 'CARD' | 'NET_BANKING' | 'CASH';
export type MethodTab = 'CASH' | 'UPI' | 'CARD' | 'WALLET';
export type Channel = 'CUSTOMER_PAYMENTS' | 'WALLET_TOPUPS' | 'WAREHOUSE_COUNTER';

/** Row order of 62.png. */
export const METHOD_ORDER: readonly MethodId[] = ['UPI', 'CARD', 'NET_BANKING', 'CASH'];
/** Pill order of 62.png. */
export const TAB_ORDER: readonly MethodTab[] = ['CASH', 'UPI', 'CARD', 'WALLET'];
/** Summary order of 61.png. */
export const CHANNEL_ORDER: readonly Channel[] = ['CUSTOMER_PAYMENTS', 'WALLET_TOPUPS', 'WAREHOUSE_COUNTER'];

/** Methods a customer can use to put money into the wallet online (BR-17 top-up for a shortfall). */
const DIGITAL_METHODS: readonly MethodId[] = ['UPI', 'CARD', 'NET_BANKING'];

export type MethodSwitches = Readonly<Record<MethodId, boolean>>;
export type PaymentSettings = { defaultTab: MethodTab; active: MethodSwitches };

export const METHOD_ICON: Readonly<Record<MethodId, string>> = {
  UPI: 'qr_code_2',
  CARD: 'credit_card',
  NET_BANKING: 'account_balance',
  CASH: 'payments',
};
export const TAB_ICON: Readonly<Record<MethodTab, string>> = {
  CASH: 'payments',
  UPI: 'qr_code_2',
  CARD: 'credit_card',
  WALLET: 'account_balance_wallet',
};

/** The two stat tiles. */
export function countMethods(active: MethodSwitches): { active: number; disabled: number } {
  const on = METHOD_ORDER.filter((id) => active[id]).length;
  return { active: on, disabled: METHOD_ORDER.length - on };
}

export function toggleMethod(settings: PaymentSettings, id: MethodId): PaymentSettings {
  return { ...settings, active: { ...settings.active, [id]: !settings.active[id] } };
}

export function selectTab(settings: PaymentSettings, tab: MethodTab): PaymentSettings {
  return { ...settings, defaultTab: tab };
}

export function changedMethods(saved: PaymentSettings, draft: PaymentSettings): MethodId[] {
  return METHOD_ORDER.filter((id) => saved.active[id] !== draft.active[id]);
}

export function isDirty(saved: PaymentSettings, draft: PaymentSettings): boolean {
  return saved.defaultTab !== draft.defaultTab || changedMethods(saved, draft).length > 0;
}

/**
 * What the switches mean for each payment channel (61.png):
 * - Customer Payments: the customer can pay by at least one method;
 * - Wallet Top-ups: at least one digital method is on (BR-17: a shortfall is topped up online);
 * - Warehouse Counter Payments: Cash is on (BR-18: cash is handed over at the warehouse counter).
 */
export function channelSummary(active: MethodSwitches): { channel: Channel; enabled: boolean }[] {
  const enabled: Readonly<Record<Channel, boolean>> = {
    CUSTOMER_PAYMENTS: METHOD_ORDER.some((id) => active[id]),
    WALLET_TOPUPS: DIGITAL_METHODS.some((id) => active[id]),
    WAREHOUSE_COUNTER: active.CASH,
  };
  return CHANNEL_ORDER.map((channel) => ({ channel, enabled: enabled[channel] }));
}
