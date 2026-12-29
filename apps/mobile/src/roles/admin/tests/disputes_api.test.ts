/**
 * roles/admin/api/disputes.ts against docs/openapi.yaml (listAdminDisputes,
 * getAdminDispute, mediateDispute, addDisputeNote). The shell client is
 * mocked, so these pin exactly what goes on the wire, and the mappers pin
 * that nothing invented reaches a screen (a missing field is null, the dash).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return { ...actual, request: vi.fn(async () => ({ items: [], page: { nextCursor: null, hasMore: false } })) };
});

import { request } from '../../../shell/api/client';
import { ADMIN_REQUEST_TIMEOUT_MS } from '../api/http';
import {
  addDisputeNote,
  disputeWriteFingerprint,
  getAdminDispute,
  listAdminDisputes,
  mediateDispute,
  toDisputeDetail,
  toDisputeRow,
  type DisputeDetailDto,
} from '../api/disputes';
import { disputeKeys, DISPUTES_MODULE } from '../api/queryKeys';

const requestMock = vi.mocked(request);
const ID = '11111111-1111-4111-8111-111111111111';
const KEY = '33333333-3333-4333-8333-333333333333';

beforeEach(() => requestMock.mockClear());

describe('the wire', () => {
  it('GET /admin/disputes sends only the filters the API takes', async () => {
    await listAdminDisputes({ status: 'OPEN', from: '2026-12-01', to: '2026-12-31', cursor: 'c', limit: 100 });
    const path = String(requestMock.mock.calls[0]?.[0]);
    const [base, qs] = path.split('?');
    expect(base).toBe('/admin/disputes');
    expect(Object.fromEntries(new URLSearchParams(qs))).toEqual({ status: 'OPEN', from: '2026-12-01', to: '2026-12-31', cursor: 'c', limit: '100' });
  });

  it('GET /admin/disputes without filters sends no empty params', async () => {
    await listAdminDisputes({});
    expect(requestMock.mock.calls[0]?.[0]).toBe('/admin/disputes');
  });

  it('GET /admin/disputes/{id}', async () => {
    await getAdminDispute(ID);
    expect(requestMock.mock.calls[0]?.[0]).toBe(`/admin/disputes/${ID}`);
  });

  it('BR-331h: POST /admin/disputes/{id}/mediate always carries the Idempotency-Key', async () => {
    await mediateDispute(ID, { action: 'resolve', resolutionSummary: 'Agreed', resolutionAmount: '100.00' as Money }, KEY);
    expect(requestMock).toHaveBeenCalledWith(`/admin/disputes/${ID}/mediate`, {
      method: 'POST',
      body: { action: 'resolve', resolutionSummary: 'Agreed', resolutionAmount: '100.00' },
      idempotencyKey: KEY,
      timeoutMs: ADMIN_REQUEST_TIMEOUT_MS,
    });
  });

  it('POST /admin/disputes/{id}/notes sends the note and its visibility (the spec declares no key there)', async () => {
    await addDisputeNote(ID, { note: 'Called', isInternal: true });
    expect(requestMock).toHaveBeenCalledWith(`/admin/disputes/${ID}/notes`, {
      method: 'POST',
      body: { note: 'Called', isInternal: true },
      timeoutMs: ADMIN_REQUEST_TIMEOUT_MS,
    });
  });

  it('one key stands for the dispute AND the body', () => {
    const body = { action: 'dismiss' as const, resolutionSummary: 'No case' };
    expect(disputeWriteFingerprint('a', body)).toBe(disputeWriteFingerprint('a', { ...body }));
    expect(disputeWriteFingerprint('a', body)).not.toBe(disputeWriteFingerprint('b', body));
    expect(disputeWriteFingerprint('a', body)).not.toBe(disputeWriteFingerprint('a', { ...body, resolutionSummary: 'Other' }));
  });

  it('query keys live in one module, so a write refetches lists and details', () => {
    expect(disputeKeys.list({ status: 'OPEN' }).slice(0, 2)).toEqual(['admin', DISPUTES_MODULE]);
    expect(disputeKeys.detail(ID).slice(0, 2)).toEqual(['admin', DISPUTES_MODULE]);
    expect(disputeKeys.list({ status: 'OPEN' })).not.toEqual(disputeKeys.list({ status: 'ESCALATED' }));
  });
});

describe('mapping: real fields only, missing is null', () => {
  const dto: DisputeDetailDto = {
    id: ID,
    disputeNumber: 'DSP-2026-0001',
    farmerId: 'f1',
    farmerName: ' Meena ',
    purchaseOrderId: 'po1',
    orderId: null,
    subject: 'Short payment',
    description: 'Paid less',
    status: 'RESOLVED',
    claimAmount: '500.00',
    resolutionAmount: '250.50',
    resolutionSummary: 'Half paid',
    payoutAdjustmentTxnId: 'tx1',
    evidenceUrls: ['https://files/x/photo-1.jpg', ''],
    mediatedBy: 'u9',
    mediatedAt: '2026-12-21T09:00:00.000Z',
    createdAt: '2026-12-20T04:00:00.000Z',
    updatedAt: '2026-12-21T09:00:00.000Z',
    notes: [{ id: 'n1', disputeId: ID, authorId: 'u9', authorName: null, authorRole: 'TOHFA_ADMIN', isInternal: true, note: 'Ok', createdAt: '2026-12-21T05:00:00.000Z' }],
  };

  it('keeps Money as Money strings and trims names', () => {
    const row = toDisputeRow(dto);
    expect(row).toMatchObject({ number: 'DSP-2026-0001', farmerName: 'Meena', claim: '500.00', settled: '250.50', paid: true, status: 'RESOLVED' });
    expect(row.evidence).toEqual(['photo-1.jpg']);
  });

  it('malformed money and blank text become null (the dash), never a guess', () => {
    const row = toDisputeRow({ ...dto, claimAmount: 'abc', resolutionAmount: null, farmerName: '  ', payoutAdjustmentTxnId: null });
    expect(row.claim).toBeNull();
    expect(row.settled).toBeNull();
    expect(row.farmerName).toBeNull();
    expect(row.paid).toBe(false);
  });

  it('the detail carries its notes', () => {
    expect(toDisputeDetail(dto).notes).toEqual([
      { id: 'n1', note: 'Ok', authorName: null, authorRole: 'TOHFA_ADMIN', internal: true, createdAt: '2026-12-21T05:00:00.000Z' },
    ]);
  });
});
