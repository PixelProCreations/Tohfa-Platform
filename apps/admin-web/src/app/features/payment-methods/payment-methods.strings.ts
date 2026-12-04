/**
 * UI string catalogue for the Payment Methods screen (62.png) and its Save Changes modal (61.png).
 * Per root CLAUDE.md §2.7 strings do not live in components.
 */
import type { Channel, MethodId, MethodTab } from './payment-methods.logic';

const METHOD: Readonly<Record<MethodId, { name: string; description: string }>> = {
  UPI: { name: 'UPI', description: 'Pay using Google Pay, PhonePe, Paytm and other UPI apps.' },
  // The design repeats the UPI description under card and net banking; kept as drawn.
  CARD: { name: 'Credit / Debit card', description: 'Pay using Google Pay, PhonePe, Paytm and other UPI apps.' },
  NET_BANKING: { name: 'Net Banking', description: 'Pay using Google Pay, PhonePe, Paytm and other UPI apps.' },
  CASH: { name: 'Cash', description: 'Cash collection at warehouse during product purchase.' },
};

const TAB: Readonly<Record<MethodTab, string>> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  WALLET: 'Wallet',
};

const CHANNEL: Readonly<Record<Channel, string>> = {
  CUSTOMER_PAYMENTS: 'Customer Payments',
  WALLET_TOPUPS: 'Wallet Top-ups',
  WAREHOUSE_COUNTER: 'Warehouse Counter Payments',
};

export const PAYMENT_METHODS_STRINGS = {
  METHOD,
  TAB,
  CHANNEL,
  TITLE: 'Payment methods',
  SUBTITLE: 'Manage and configure the payment methods available for customers.',
  STATS_REGION: 'Payment method counts',
  ACTIVE_METHODS: 'Active Methods',
  DISABLED: 'Disabled',
  AVAILABLE: 'Available Payment Methods',
  TABS_LABEL: 'Default payment method at checkout',
  tabHint: (tab: string): string => `Make ${tab} the default payment method at checkout`,
  ACTIVE: 'Active',
  ENABLED: 'Enabled',
  toggle: (name: string): string => `Enable ${name}`,
  READ_ONLY: 'You can view payment methods but not change them.',
  CANCEL: 'Cancel',
  SAVE: 'Save Changes',
  // ---------- Modal (61.png) ----------
  MODAL_TITLE: 'Save Changes?',
  MODAL_SUB: 'Do you want to save the updates to Payment method settings?',
  SUMMARY: 'Changes summary',
  CLOSE: 'Close',
  SAVED: 'Payment method settings saved.',
  REVERTED: 'Unsaved changes discarded.',
  SAVE_FAILED: 'The payment method settings could not be saved. Try again.',
  DISMISS: 'Dismiss',
};
