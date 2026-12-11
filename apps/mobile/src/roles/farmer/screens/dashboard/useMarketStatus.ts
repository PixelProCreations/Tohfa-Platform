import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getMyMarketStatus, type MarketStatus } from '../../api/market';
import {
  MARKET_FLIP_REFETCH_BUFFER_MS,
  MARKET_STATUS_POLL_MS,
  msUntilMarketChange,
  type WidgetState,
} from './dashboardWidgets';

export interface MarketStatusWidget {
  state: WidgetState<MarketStatus>;
  /** Clock for `marketStatusCard`, bumped at `nextChangeAt` so the card flips on time. */
  nowMs: number;
}

/**
 * BR-252: the farmer dashboard's market status, refetched
 *   - on mount and whenever `reloadKey` changes (pull-to-refresh);
 *   - on app foreground (AppState 'active');
 *   - every MARKET_STATUS_POLL_MS (a technical interval, not a business rule);
 *   - once at `nextChangeAt`: `nowMs` is bumped so the card flips exactly on time, then the
 *     server is asked again shortly after (MARKET_FLIP_REFETCH_BUFFER_MS).
 * Same abortable useEffect pattern as the dashboard's other widgets; a newer fetch aborts an
 * older one so a slow response can never overwrite a fresher one. A failed refetch keeps the last
 * good answer on screen rather than blanking the card.
 */
export function useMarketStatus(reloadKey: number): MarketStatusWidget {
  const [state, setState] = useState<WidgetState<MarketStatus>>({ kind: 'loading' });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    getMyMarketStatus(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setNowMs(Date.now());
        setState({ kind: 'ready', data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((prev) => (prev.kind === 'ready' ? prev : { kind: 'error', error }));
      });
  }, []);

  // Mount + pull-to-refresh.
  useEffect(() => {
    load();
  }, [load, reloadKey]);

  // Abort whatever is in flight on unmount.
  useEffect(() => () => inFlight.current?.abort(), []);

  // App foreground + background poll.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        setNowMs(Date.now());
        load();
      }
    });
    const poll = setInterval(load, MARKET_STATUS_POLL_MS);
    return () => {
      sub.remove();
      clearInterval(poll);
    };
  }, [load]);

  // One timer at the scheduled change: flip on time, then confirm with the server.
  const data = state.kind === 'ready' ? state.data : undefined;
  useEffect(() => {
    const delay = msUntilMarketChange(data, Date.now());
    if (delay === null) return undefined;
    let refetchTimer: ReturnType<typeof setTimeout> | undefined;
    const flipTimer = setTimeout(() => {
      setNowMs(Date.now());
      refetchTimer = setTimeout(load, MARKET_FLIP_REFETCH_BUFFER_MS);
    }, delay);
    return () => {
      clearTimeout(flipTimer);
      if (refetchTimer !== undefined) clearTimeout(refetchTimer);
    };
  }, [data, load]);

  return { state, nowMs };
}
