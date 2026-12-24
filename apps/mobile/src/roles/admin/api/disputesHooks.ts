/**
 * Live data for the admin Disputes module. Thin wrappers over ./hooks.ts;
 * every decision lives in ./disputes.ts or screens/disputes/disputesLogic.ts
 * (tested), since hooks cannot be rendered on their own in this app's
 * plain-Node vitest.
 *
 * Every hook takes `{ enabled }` so the screen fetches (and sends) nothing
 * when `can('dispute.farmer.mediate')` denies. The server still decides (root
 * CLAUDE.md 2.1).
 *
 * Idempotency: the mediate write keeps one Idempotency-Key per (dispute, body)
 * until `finish()`, so a retry of the same press replays the same key and the
 * server moves money once (root CLAUDE.md 2.4).
 */
import { useMemo } from 'react';
import {
  addDisputeNote,
  disputeKeys,
  disputeWriteFingerprint,
  getAdminDispute,
  listAdminDisputes,
  mediateDispute,
  type AddDisputeNoteBody,
  type DisputeDetailDto,
  type DisputeDto,
  type DisputeListPage,
  type DisputeStatus,
  type MediateDisputeBody,
} from './disputes';
import { useAdminMutation, useAdminQuery, useCursorList, useIdempotencyKey, type CursorList } from './hooks';

export interface DisputesHookOptions {
  /** false: nothing is fetched (or sent). Default true. */
  enabled?: boolean | undefined;
}

function identity(dto: DisputeDto): DisputeDto {
  return dto;
}

/** GET /admin/disputes, cursor paged, filtered by `status` (undefined = all). */
export function useDisputeList(
  status: DisputeStatus | undefined,
  options: DisputesHookOptions = {},
): CursorList<DisputeDto, DisputeListPage> {
  return useCursorList<DisputeDto, DisputeDto, DisputeListPage>(
    disputeKeys.list(status),
    (cursor, signal) => listAdminDisputes({ status, cursor }, signal),
    identity,
    { enabled: options.enabled ?? true },
  );
}

/** GET /admin/disputes/{id}. */
export function useDisputeDetail(id: string | undefined, options: DisputesHookOptions = {}) {
  const enabled = (options.enabled ?? true) && id !== undefined;
  const query = useAdminQuery<DisputeDetailDto>(disputeKeys.detail(id ?? ''), (signal) => getAdminDispute(id ?? '', signal), {
    enabled,
  });
  return {
    dto: query.data,
    isLoading: enabled && query.isPending,
    isRefreshing: enabled && query.isRefetching,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

export interface DisputeWrite<B> {
  /** Sends the write; `onDone` fires after the server answered 2xx. Ignored while one is in flight. */
  run: (disputeId: string, body: B, onDone?: () => void) => void;
  isPending: boolean;
  /** The last failure, for adminErrorKey. */
  error: unknown;
  /** Call when the action is done or abandoned, so the next one gets a fresh Idempotency-Key. */
  finish: () => void;
}

interface Vars<B> {
  disputeId: string;
  body: B;
}

function notPermitted(): Promise<never> {
  return Promise.reject(new Error('Dispute write is not enabled for this caller.'));
}

/** POST /admin/disputes/{id}/mediate with a stable Idempotency-Key per (dispute, body). */
export function useMediateDispute(options: DisputesHookOptions = {}): DisputeWrite<MediateDisputeBody> {
  const enabled = options.enabled ?? true;
  const keys = useIdempotencyKey();
  const mutation = useAdminMutation<Vars<MediateDisputeBody>, unknown>({
    mutationFn: ({ disputeId, body }) =>
      enabled ? mediateDispute(disputeId, body, keys.keyFor(disputeWriteFingerprint(disputeId, body))) : notPermitted(),
    invalidates: [disputeKeys.module],
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (disputeId: string, body: MediateDisputeBody, onDone?: () => void) => {
        if (isPending) return;
        mutate({ disputeId, body }, { onSuccess: () => onDone?.() });
      },
      isPending,
      error,
      finish: () => {
        keys.reset();
        reset();
      },
    }),
    [mutate, isPending, error, reset, keys],
  );
}

/** POST /admin/disputes/{id}/notes (no Idempotency-Key in the spec). */
export function useAddDisputeNote(options: DisputesHookOptions = {}): DisputeWrite<AddDisputeNoteBody> {
  const enabled = options.enabled ?? true;
  const mutation = useAdminMutation<Vars<AddDisputeNoteBody>, unknown>({
    mutationFn: ({ disputeId, body }) => (enabled ? addDisputeNote(disputeId, body) : notPermitted()),
    invalidates: [disputeKeys.module],
  });
  const { mutate, isPending, error, reset } = mutation;
  return useMemo(
    () => ({
      run: (disputeId: string, body: AddDisputeNoteBody, onDone?: () => void) => {
        if (isPending) return;
        mutate({ disputeId, body }, { onSuccess: () => onDone?.() });
      },
      isPending,
      error,
      finish: () => reset(),
    }),
    [mutate, isPending, error, reset],
  );
}
