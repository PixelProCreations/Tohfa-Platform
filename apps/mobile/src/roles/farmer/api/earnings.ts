import { useEffect, useState } from 'react';
import { api } from '../../../shell/api/client';

/**
 * BR-331: GET /farmers/me/earnings -- `FarmerEarningsSummary` in docs/openapi.yaml.
 * Own data only: the request carries no farmer id (BR-36); the server reads it from the token.
 * `thisMonth` / `lastMonth` are Money decimal strings (never floats); `percentChange` is null
 * when last month had no paid payouts, and the dashboard then shows no change chip at all.
 */
export interface FarmerEarningsSummary {
  /** Asia/Kolkata calendar month, `YYYY-MM`. */
  month: string;
  thisMonth: string;
  lastMonth: string;
  percentChange: number | null;
  currency: 'INR';
}

export function getMyEarnings(signal?: AbortSignal): Promise<FarmerEarningsSummary> {
  return api.get<FarmerEarningsSummary>('/farmers/me/earnings', signal);
}

export type EarningsState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: FarmerEarningsSummary }
  | { kind: 'error'; error: unknown };

/**
 * The dashboard's "Earned This Month" load. Its own fetch, like the wallet card: a failing or slow
 * call degrades only this card (to the dash), never the dashboard. `reloadKey` re-runs it on
 * pull-to-refresh; the AbortController drops a superseded or unmounted load.
 */
export function useMyEarnings(reloadKey: number): EarningsState {
  const [state, setState] = useState<EarningsState>({ kind: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    getMyEarnings(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ kind: 'ready', data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ kind: 'error', error });
      });
    return () => controller.abort();
  }, [reloadKey]);
  return state;
}
