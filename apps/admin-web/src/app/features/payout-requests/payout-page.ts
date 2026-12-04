/**
 * Shared wiring for every payout lifecycle screen: read `:id` from the route and keep the payout's
 * view (static design data + per-id status from the store) in a signal. Call from a constructor or
 * field initialiser (needs an injection context).
 */
import { DestroyRef, inject, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map, switchMap } from 'rxjs/operators';
import type { PayoutStage } from './payout-requests.logic';
import { PayoutRequestsService, type PayoutRequestView } from './payout-requests.service';

export type PayoutPage = {
  id: WritableSignal<string>;
  view: WritableSignal<PayoutRequestView | null>;
};

export function injectPayoutPage(stage: PayoutStage): PayoutPage {
  const route = inject(ActivatedRoute);
  const service = inject(PayoutRequestsService);
  const destroyRef = inject(DestroyRef);
  const id = signal('');
  const view = signal<PayoutRequestView | null>(null);
  route.paramMap
    .pipe(
      map((params) => params.get('id') ?? ''),
      switchMap((payoutId) => {
        id.set(payoutId);
        return service.get(payoutId, stage);
      }),
      takeUntilDestroyed(destroyRef),
    )
    .subscribe((v) => view.set(v));
  return { id, view };
}
