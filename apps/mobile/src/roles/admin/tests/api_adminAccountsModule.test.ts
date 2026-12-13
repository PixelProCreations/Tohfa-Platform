/**
 * Staff & Admin Accounts module, API clients (docs/openapi.yaml):
 *   GET  /admin/accounts/{id}            admin.staff.list_view | role.definition.view
 *   PUT  /admin/accounts/{id}/zones      admin.farmer_admin.assign_zones (BR-113)
 *   POST /admin/promotions/{id}/approve  admin.promotion.approve (BR-114)
 *   POST /admin/promotions/{id}/reject   admin.promotion.reject (BR-117)
 * Shell client is mocked (same pattern as api_rolesAccounts.test.ts).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return { ...actual, request: vi.fn() };
});

import { request } from '../../../shell/api/client';
import { getAdminAccount, setFarmerAdminZones } from '../api/adminAccounts';
import { approvePromotionRequest, rejectPromotionRequest } from '../api/promotions';

const requestMock = vi.mocked(request);
const ID = '11111111-1111-4111-8111-111111111111';

describe('api/adminAccounts.ts detail and zones', () => {
  beforeEach(() => requestMock.mockReset());

  it('GET /admin/accounts/{id} encodes the id', async () => {
    requestMock.mockResolvedValue({});
    await getAdminAccount('a b');
    const [p, init] = requestMock.mock.calls[0]!;
    expect(p).toBe('/admin/accounts/a%20b');
    expect(init?.method).toBe('GET');
  });

  it('BR-113: PUT /admin/accounts/{id}/zones sends exactly the zoneIds list', async () => {
    requestMock.mockResolvedValue({ userId: ID, zoneIds: ['z1'] });
    await setFarmerAdminZones(ID, ['z1', 'z2']);
    const [p, init] = requestMock.mock.calls[0]!;
    expect(p).toBe(`/admin/accounts/${ID}/zones`);
    expect(init?.method).toBe('PUT');
    expect(init?.body).toEqual({ zoneIds: ['z1', 'z2'] });
  });

  it('BR-113: refuses an empty or duplicate zone list without calling the server', async () => {
    await expect(setFarmerAdminZones(ID, [])).rejects.toThrow();
    await expect(setFarmerAdminZones(ID, ['z1', 'z1'])).rejects.toThrow();
    expect(requestMock).not.toHaveBeenCalled();
  });
});

describe('api/promotions.ts decisions', () => {
  beforeEach(() => requestMock.mockReset());

  it('BR-114: approve POSTs to /admin/promotions/{id}/approve with no note by default', async () => {
    requestMock.mockResolvedValue({});
    await approvePromotionRequest(ID);
    const [p, init] = requestMock.mock.calls[0]!;
    expect(p).toBe(`/admin/promotions/${ID}/approve`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toEqual({});
  });

  it('BR-117: reject POSTs the trimmed note only when one is given', async () => {
    requestMock.mockResolvedValue({});
    await rejectPromotionRequest(ID, { note: '  not needed  ' });
    const [p, init] = requestMock.mock.calls[0]!;
    expect(p).toBe(`/admin/promotions/${ID}/reject`);
    expect(init?.body).toEqual({ note: 'not needed' });
    requestMock.mockClear();
    await rejectPromotionRequest(ID, { note: '   ' });
    expect(requestMock.mock.calls[0]![1]?.body).toEqual({});
  });
});
