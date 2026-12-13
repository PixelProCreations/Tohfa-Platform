/**
 * BR-270 — farmer Communities (a community is a container of learning groups).
 * API wrappers: exact paths/params of GET /farmers/me/learning/communities[/{id}],
 * and the group DTO → list-item mapping now carrying communityId/communityName.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('../../../shell/api/client', () => ({ api: apiMock }));

import {
  getCommunity,
  listCommunities,
  type LearningGroupDto,
} from '../api/learning';
import { mapGroup } from '../screens/learning/learningHub/useLearningHub';

const GROUP_DTO: LearningGroupDto = {
  id: 'grp-1',
  name: 'Tea Pluckers',
  description: 'Shared tips',
  category: 'general',
  memberCount: 9,
  isJoined: true,
  isArchived: false,
  communityId: 'com-1',
  communityName: 'Nilgiri Tea',
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('BR-270: farmer communities API wrappers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.get.mockResolvedValue({ items: [], total: 0, page: 1, limit: 20 });
  });

  it('BR-270: listCommunities with no params calls the bare list path', async () => {
    await listCommunities();
    expect(apiMock.get).toHaveBeenCalledWith('/farmers/me/learning/communities', undefined);
  });

  it('BR-270: listCommunities sends page and limit as query params and passes the signal', async () => {
    const controller = new AbortController();
    await listCommunities({ page: 2, limit: 100 }, controller.signal);
    expect(apiMock.get).toHaveBeenCalledWith(
      '/farmers/me/learning/communities?page=2&limit=100',
      controller.signal,
    );
  });

  it('BR-270: listCommunities returns the paginated envelope untouched', async () => {
    const envelope = {
      items: [
        { id: 'com-1', name: 'Nilgiri Tea', description: null, groupCount: 2, memberCount: 7, isMember: true },
      ],
      total: 1,
      page: 1,
      limit: 20,
    };
    apiMock.get.mockResolvedValueOnce(envelope);
    await expect(listCommunities()).resolves.toEqual(envelope);
  });

  it('BR-270: getCommunity calls the detail path with the id and passes the signal', async () => {
    const controller = new AbortController();
    apiMock.get.mockResolvedValueOnce({
      id: 'com-1',
      name: 'Nilgiri Tea',
      description: 'Tea growers',
      groupCount: 1,
      memberCount: 9,
      isMember: true,
      groups: [GROUP_DTO],
    });
    const detail = await getCommunity('com-1', controller.signal);
    expect(apiMock.get).toHaveBeenCalledWith('/farmers/me/learning/communities/com-1', controller.signal);
    expect(detail.groups).toHaveLength(1);
    expect(detail.groups[0]?.communityName).toBe('Nilgiri Tea');
  });
});

describe('BR-270: group DTO mapping carries the community link', () => {
  it('BR-270: mapGroup keeps communityId and communityName', () => {
    const item = mapGroup(GROUP_DTO);
    expect(item.communityId).toBe('com-1');
    expect(item.communityName).toBe('Nilgiri Tea');
    expect(item.membersCount).toBe(9);
    expect(item.isJoined).toBe(true);
  });

  it('BR-270: mapGroup keeps a null communityName (archived community) as null', () => {
    const item = mapGroup({ ...GROUP_DTO, communityId: 'com-archived', communityName: null });
    expect(item.communityId).toBe('com-archived');
    expect(item.communityName).toBeNull();
  });
});
