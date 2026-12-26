/**
 * Payment methods API (docs/openapi.yaml `/admin/payment-methods`), every route
 * behind `payment.method.configure`:
 *   GET   /admin/payment-methods        every configured method, active or not
 *   PATCH /admin/payment-methods/{id}   change one (the server audits it)
 *
 * SPEC GAP: nothing on the server reads this list yet. Checkout and wallet
 * top-up do not consult it, so switching a method off is stored but does not
 * stop customers from paying that way. The screen says so.
 */
import { adminGet, adminPatch } from './http';
import { useAdminMutation, useAdminQuery } from './hooks';
import { adminKeys } from './queryKeys';

export type PaymentMethodType = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD';

/** docs/openapi.yaml `ConfiguredPaymentMethod` (the fields the app reads). */
export interface ConfiguredPaymentMethodDto {
  id: string;
  type: PaymentMethodType;
  label: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface PaymentMethodChange {
  id: string;
  isActive: boolean;
}

const PAYMENT_METHODS_MODULE = 'paymentMethods';

export function listPaymentMethods(signal?: AbortSignal): Promise<ConfiguredPaymentMethodDto[]> {
  return adminGet<ConfiguredPaymentMethodDto[]>('/admin/payment-methods', undefined, signal);
}

export function setPaymentMethodActive({ id, isActive }: PaymentMethodChange): Promise<ConfiguredPaymentMethodDto> {
  return adminPatch<ConfiguredPaymentMethodDto>(`/admin/payment-methods/${encodeURIComponent(id)}`, { isActive });
}

export function usePaymentMethods(options: { enabled: boolean }) {
  return useAdminQuery(adminKeys.scoped(PAYMENT_METHODS_MODULE, undefined), (signal) => listPaymentMethods(signal), options);
}

/** One write per changed method, in order; stops at the first refusal, and re-sending a done one is harmless. */
export function useSavePaymentMethods() {
  return useAdminMutation({
    mutationFn: async (changes: readonly PaymentMethodChange[]) => {
      for (const change of changes) await setPaymentMethodActive(change);
    },
    invalidates: [adminKeys.module(PAYMENT_METHODS_MODULE)],
  });
}
