/**
 * Wallet-to-wallet transfers (BR-150, BR-327).
 *
 * The recipient is named by exactly ONE of mobile (E.164) or public wallet ID (`TOHFA` + 9
 * digits). Lookup, the create response and the recent list carry the recipient's MASKED name and a
 * masked mobile (BR-150g: a customer never sees another customer's full name). The limits, the fee and whether an OTP is needed come from
 * `GET /wallets/me/transfers/config` (system_config), never from app constants.
 *
 * Flow: lookup -> `POST /transfers/otp` (server quote amount / fee / total, and an OTP to the
 * caller's own mobile, bound to this recipient and amount) -> `POST /transfers` with the OTP.
 *
 * Idempotency: one key per `(recipient, amount, note)` fingerprint, reused on a retry of the same
 * send (the OTP is deliberately not part of it: the server replays a completed send without
 * checking an OTP) and reset after success or when the user edits any field.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Money } from '@tohfa/shared-types';
import { api } from '../../../shell/api/client';
import { createIdempotencyKeyCache } from '../../../shell/api/idempotency';
import type { RecentRecipient, TransferConfig, TransferTarget } from '../utils/sendMoney';
import type { PageMeta } from './wallet';
import { walletQueryKeys } from './wallet';

export interface TransferRecipient {
  /** Full trimmed name on lookup / create (BR-327); masked (`B*** K***`) in the history list. */
  displayName: string;
  /** Masked, e.g. `******3210`. */
  mobileMasked: string;
}

export interface WalletTransfer {
  id: string;
  direction: 'SENT' | 'RECEIVED';
  amount: Money;
  counterparty: TransferRecipient;
  note: string | null;
  status: 'COMPLETED';
  createdAt: string;
}

export interface CreatedTransfer extends WalletTransfer {
  balanceAfter: Money;
  /** BR-197 code of the sender's debit ledger row. */
  txnCode: string;
  fee: Money;
  /** amount + fee: exactly what left the wallet. */
  total: Money;
}

/** `POST /wallets/me/transfers/otp` 202. */
export interface TransferOtpQuote {
  otpRequired: boolean;
  challengeId: string | null;
  expiresAt: string | null;
  resendAvailableAt: string | null;
  attemptsRemaining: number | null;
  amount: Money;
  fee: Money;
  total: Money;
  /** Dev mock SMS transport only. */
  _mockCode?: string;
}

export type LookupBody = { mobile: string } | { walletCode: string };

export const transferQueryKeys = {
  config: [...walletQueryKeys.wallet, 'transfers', 'config'] as const,
  recipients: [...walletQueryKeys.wallet, 'transfers', 'recipients'] as const,
};

export function lookupRecipient(body: LookupBody): Promise<TransferRecipient> {
  return api.post<TransferRecipient>('/wallets/me/transfers/lookup', body);
}

export function fetchTransferConfig(signal?: AbortSignal): Promise<TransferConfig> {
  return signal === undefined
    ? api.get<TransferConfig>('/wallets/me/transfers/config')
    : api.get<TransferConfig>('/wallets/me/transfers/config', signal);
}

export function fetchRecentRecipients(signal?: AbortSignal): Promise<{ items: RecentRecipient[] }> {
  const path = '/wallets/me/transfers/recipients?limit=50';
  return signal === undefined
    ? api.get<{ items: RecentRecipient[] }>(path)
    : api.get<{ items: RecentRecipient[] }>(path, signal);
}

export function requestTransferOtp(target: TransferTarget, amount: Money): Promise<TransferOtpQuote> {
  return api.post<TransferOtpQuote>('/wallets/me/transfers/otp', { ...target, amount });
}

/** One identifier, the amount, the trimmed note when not blank, the OTP when given. */
export function buildCreateTransferBody(
  target: TransferTarget,
  amount: Money,
  note: string | undefined,
  otp: { challengeId: string; code: string } | undefined,
): Record<string, unknown> {
  const body: Record<string, unknown> = { ...target, amount };
  const trimmed = note?.trim() ?? '';
  if (trimmed !== '') body['note'] = trimmed;
  if (otp !== undefined) body['otp'] = otp;
  return body;
}

export interface SendTransferInput {
  target: TransferTarget;
  amount: Money;
  note?: string | undefined;
  otp?: { challengeId: string; code: string } | undefined;
}

export function createTransfer(input: SendTransferInput, idempotencyKey: string): Promise<CreatedTransfer> {
  return api.post<CreatedTransfer>(
    '/wallets/me/transfers',
    buildCreateTransferBody(input.target, input.amount, input.note, input.otp),
    idempotencyKey,
    { timeoutMs: 15000 },
  );
}

export const transferIdempotencyKeys = createIdempotencyKeyCache();

export const transferFingerprint = (target: TransferTarget, amount: string, note: string): string =>
  `${'recipientMobile' in target ? `M:${target.recipientMobile}` : `W:${target.recipientWalletCode}`}|${amount}|${note.trim()}`;

export const useLookupRecipient = () => useMutation({ mutationFn: (body: LookupBody) => lookupRecipient(body), retry: 0 });

export const useTransferConfig = () =>
  useQuery({ queryKey: transferQueryKeys.config, queryFn: ({ signal }) => fetchTransferConfig(signal), retry: 1 });

export const useRecentRecipients = (enabled = true) =>
  useQuery({ queryKey: transferQueryKeys.recipients, queryFn: ({ signal }) => fetchRecentRecipients(signal), enabled });

export const useRequestTransferOtp = () =>
  useMutation({
    mutationFn: (input: { target: TransferTarget; amount: Money }) => requestTransferOtp(input.target, input.amount),
    retry: 0,
  });

export const useSendTransfer = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SendTransferInput) =>
      createTransfer(input, transferIdempotencyKeys.keyFor(transferFingerprint(input.target, input.amount, input.note ?? ''))),
    retry: 0,
    onSuccess: () => transferIdempotencyKeys.reset(),
    // Whatever the outcome the balance may have changed (or be stale on a 402); this prefix also
    // covers the ledger, the transfer history and the recent-recipients list.
    onSettled: () => queryClient.invalidateQueries({ queryKey: walletQueryKeys.wallet }),
  });
};

interface TransfersPage {
  items: WalletTransfer[];
  page: PageMeta;
}

/** Transfer history (sent + received), keyset-paged. */
export const useTransfers = () =>
  useInfiniteQuery({
    queryKey: [...walletQueryKeys.wallet, 'transfers'] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => {
      const path = `/wallets/me/transfers?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`;
      return api.get<TransfersPage>(path, signal);
    },
    getNextPageParam: (last) => (last.page.hasMore && last.page.nextCursor ? last.page.nextCursor : undefined),
  });
