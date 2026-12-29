/**
 * Live data for the admin disputes flow. Thin wrappers over ./hooks.ts; every
 * decision lives in ./disputes.ts, ../screens/disputes/disputesLogic.ts or
 * ./queryKeys.ts (all tested in plain Node).
 *
 * Every hook takes `{ enabled }` so a screen can skip the fetch (or refuse the
 * write locally) when `can(...)` denies. The server still decides (root
 * CLAUDE.md 2.1); `enabled` only avoids a request that would be a 403.
 *
 * Idempotency: the mediate write keeps one Idempotency-Key per (dispute, body)
 * until `finish()`, so retrying the same press replays the same key and the
 * server moves the dispute (and any money) once (BR-331h).
 *
 * A refusal that means the dispute changed under the admin (403, 404, 409)
 * refetches the module, so the detail and every list show what is true now.
 */
import { useMemo } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addDisputeNote,
  disputeWriteFingerprint,
  getAdminDispute,
  listAdminDisputes,
  mediateDispute,
  toDisputeDetail,
  toDisputeRow,
  type DisputeDetailDto,
  type DisputeDetailView,
  type DisputeDto,
  type DisputeNoteBody,
  type DisputePage,
  type DisputeRow,
  type MediateDisputeBody,
} from './disputes';
import { useAdminQuery, useCursorList, useIdempotencyKey, type CursorList } from './hooks';
import { adminKeys, disputeKeys, DISPUTES_MODULE } from './queryKeys';
import {
  disputeErrorNeedsRefresh,
  filterQuery,
  openDisputeSummary,
  OPEN_STATUSES,
  type DisputeFilters,
  type OpenDisputeSummary,
} from '../screens/disputes/disputesLogic';

export interface DisputesHookOptions {
  /** false: nothing is fetched (or sent) and nothing is loading. Default true. */
  enabled?: boolean | undefined;
}

/** The API's page-size ceiling: Home reads at most this many per status so a count can be exact. */
const HOME_PAGE_LIMIT = 100;

function toRow(dto: DisputeDto): DisputeRow {
  return toDisputeRow(dto);
}

interface DisputeListOptions extends DisputesHookOptions {
  /** Page size; the server default (20) when unset. */
  limit?: number | undefined;
}

/** dispute.farmer.mediate: the disputes matching the filter, newest first, page by page. */
export function useDisputeList(filters: DisputeFilters, options: DisputeListOptions = {}): CursorList<DisputeRow, DisputePage> {
  const query = filterQuery(filters);
  const limit = options.limit;
  return useCursorList<DisputeDto, DisputeRow, DisputePage>(
    disputeKeys.list({ ...query, limit }),
    (cursor, signal) => listAdminDisputes({ ...query, cursor, ...(limit === undefined ? {} : { limit }) }, signal),
    toRow,
    { enabled: options.enabled ?? true },
  );
}

/**
 * Home's open-dispute figures: one read per open status (the API filters one
 * status at a time and has no total). Exact only when every list is whole.
 */
export function useOpenDisputes(options: DisputesHookOptions = {}): OpenDisputeSummary {
  const enabled = options.enabled ?? true;
  const opts = { enabled, limit: HOME_PAGE_LIMIT };
  const open = useDisputeList({ status: OPEN_STATUSES[0] ?? null, from: null, to: null }, opts);
  const mediating = useDisputeList({ status: OPEN_STATUSES[1] ?? null, from: null, to: null }, opts);
  const escalated = useDisputeList({ status: OPEN_STATUSES[2] ?? null, from: null, to: null }, opts);
  const summary = openDisputeSummary([open, mediating, escalated]);
  return enabled ? summary : { count: null, newest: undefined, state: 'empty' };
}

export interface LiveDispute {
  /** undefined before the answer, or after a failure. */
  detail: DisputeDetailView | undefined;
  isLoading: boolean;
  /** 404 when the dispute is outside the caller's zone, their own, or gone. */
  error: unknown;
  refresh: () => void;
}

/** dispute.farmer.mediate: one dispute with its notes (GET /admin/disputes/{id}). */
export function useAdminDispute(disputeId: string | undefined, options: DisputesHookOptions = {}): LiveDispute {
  const enabled = disputeId !== undefined && disputeId !== '' && (options.enabled ?? true);
  const query = useAdminQuery<DisputeDetailDto>(
    disputeKeys.detail(disputeId ?? ''),
    (signal) => getAdminDispute(disputeId ?? '', signal),
    { enabled },
  );
  const { data, isPending, error, refetch } = query;
  return useMemo(
    () => ({
      detail: data === undefined ? undefined : toDisputeDetail(data),
      isLoading: enabled && isPending,
      error,
      refresh: () => {
        void refetch();
      },
    }),
    [data, enabled, isPending, error, refetch],
  );
}

export interface DisputeWrite<B> {
  /** Sends the write; `onDone` fires after the server answered. Ignored while one is in flight. */
  run: (disputeId: string, body: B, onDone?: () => void) => void;
  isPending: boolean;
  /** The last failure (disputesLabels.disputeErrorText). */
  error: unknown;
  /** Call when the action is done or abandoned, so the next one gets a fresh key and no stale error. */
  finish: () => void;
}

interface Vars<B> {
  disputeId: string;
  body: B;
}

function notPermitted(): Promise<never> {
  return Promise.reject(new Error('Dispute write is not enabled for this caller.'));
}

function useDisputeWrite<B>(send: (disputeId: string, body: B) => Promise<unknown>, enabled: boolean, keys?: { reset: () => void }): DisputeWrite<B> {
  const queryClient = useQueryClient();
  const mutation = useMutation<unknown, unknown, Vars<B>>({
    mutationFn: ({ disputeId, body }) => (enabled ? send(disputeId, body) : notPermitted()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.module(DISPUTES_MODULE) });
    },
    onError: (err) => {
      if (disputeErrorNeedsRefresh(err)) void queryClient.invalidateQueries({ queryKey: adminKeys.module(DISPUTES_MODULE) });
    },
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (disputeId: string, body: B, onDone?: () => void) => {
        if (isPending) return;
        mutate({ disputeId, body }, onDone === undefined ? undefined : { onSuccess: () => onDone() });
      },
      isPending,
      error,
      finish: () => {
        keys?.reset();
        reset();
      },
    }),
    [mutate, isPending, error, reset, keys],
  );
}

/** dispute.farmer.mediate (+ settle where BR-331 needs it): POST /admin/disputes/{id}/mediate. */
export function useMediateDispute(options: DisputesHookOptions = {}): DisputeWrite<MediateDisputeBody> {
  const keys = useIdempotencyKey();
  const send = (disputeId: string, body: MediateDisputeBody) =>
    mediateDispute(disputeId, body, keys.keyFor(disputeWriteFingerprint(disputeId, body)));
  return useDisputeWrite<MediateDisputeBody>(send, options.enabled ?? true, keys);
}

/** dispute.farmer.mediate: POST /admin/disputes/{id}/notes. */
export function useAddDisputeNote(options: DisputesHookOptions = {}): DisputeWrite<DisputeNoteBody> {
  return useDisputeWrite<DisputeNoteBody>(addDisputeNote, options.enabled ?? true);
}
