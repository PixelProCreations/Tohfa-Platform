/**
 * Farmer market status (docs/openapi.yaml `GET /farmers/me/market-status`, BR-252 as amended
 * 2026-12-08).
 *
 * The Super Admin opens/closes the market (now or on a schedule); while it is closed the server
 * refuses customer cart additions and checkout. The farmer dashboard only reads the state so the
 * farmer knows. The server resolves the farmer's zone warehouse (else all warehouses), so no
 * `warehouseId` is sent. The response is deliberately minimal: no reason text, no warehouse id.
 */
import { api } from '../../../shell/api/client';

export type MarketChangeAction = 'OPEN' | 'CLOSE';
export type MarketMessageKey =
  | 'MARKET_OPEN'
  | 'MARKET_CLOSED'
  | 'MARKET_CLOSING_SCHEDULED'
  | 'MARKET_REOPENING_SCHEDULED';

/** docs/openapi.yaml `CustomerMarketStatus` (the shared allow-listed market view). */
export interface MarketStatus {
  isOpen: boolean;
  /** UTC ISO instant of the next scheduled open/close, or null. */
  nextChangeAt: string | null;
  nextChangeAction: MarketChangeAction | null;
  messageKey: MarketMessageKey;
}

export function getMyMarketStatus(signal?: AbortSignal): Promise<MarketStatus> {
  return api.get<MarketStatus>('/farmers/me/market-status', signal);
}
