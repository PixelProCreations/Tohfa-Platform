import { useCallback, useEffect, useState } from 'react';
import { listAllFairPriceCeilings, type FairPriceCeiling } from '../../api/listings';

export type FairPricesLoadState = 'loading' | 'ready' | 'error';

export interface TohfaCalendarFairPrices {
  state: FairPricesLoadState;
  ceilings: FairPriceCeiling[];
  retry: () => void;
  /** Pull-to-refresh: keeps the rows on screen while it reloads. */
  refresh: () => void;
}

/**
 * BR-07: today's fair-price ceilings for every crop (GET /fair-prices, all
 * pages). Same abortable useEffect + reload-key shape as the calendar's other
 * loads; `enabled: false` loads nothing.
 */
export function useTohfaCalendarFairPrices(enabled: boolean): TohfaCalendarFairPrices {
  const [state, setState] = useState<FairPricesLoadState>('loading');
  const [ceilings, setCeilings] = useState<FairPriceCeiling[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    // A refresh of rows already shown keeps them; a first load or a retry shows "loading".
    setState((cur) => (cur === 'ready' ? cur : 'loading'));
    listAllFairPriceCeilings(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setCeilings(items);
        setState('ready');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCeilings([]);
        setState('error');
      });
    return () => controller.abort();
  }, [enabled, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  return { state, ceilings, retry: reload, refresh: reload };
}
