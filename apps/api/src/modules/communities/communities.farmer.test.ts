/**
 * BR-270 unit tests: the farmer's read-only view of communities, against a mocked repo.
 *
 * What a farmer may see (active communities, published groups, the aggregate counts) is decided
 * in SQL; that half is proved against PostgreSQL in communities.farmer.db.test.ts. This file
 * proves the service half: the envelope, the allow-listed item shape (a column added to the row
 * can never reach a farmer), the 404 contract and the farmer group DTO's community fields.
 */
import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../http/problem.js';
import { newId } from '../../test/factories.js';
import type { GroupRow, LearningHubRepo } from '../learning-hub/learning-hub.repo.js';
import { listGroupsQuery } from '../learning-hub/learning-hub.schema.js';
import { createLearningHubService, mapFarmerGroup } from '../learning-hub/learning-hub.service.js';
import type { FarmerCommunitiesRepo, FarmerCommunityRow } from './communities.repo.js';
import {
  farmerCommunitiesListResponse,
  farmerCommunityDetailResponse,
  listFarmerCommunitiesQuery,
} from './communities.schema.js';
import { FarmerCommunitiesService } from './communities.service.js';

const db = { query: vi.fn() } as unknown as PoolClient;
const FARMER = '30000000-0000-4000-8000-0000000000aa';

const COMMUNITY_KEYS = ['description', 'groupCount', 'id', 'isMember', 'memberCount', 'name'];

function communityRow(overrides: Partial<FarmerCommunityRow> = {}): FarmerCommunityRow {
  return {
    id: newId(),
    name: 'Nilgiris Organic Growers',
    description: 'Growers around Ooty.',
    group_count: 2,
    member_count: 5,
    is_member: false,
    ...overrides,
  };
}

function groupRow(overrides: Partial<GroupRow> = {}): GroupRow {
  return {
    id: newId(),
    name: 'Carrot Growers',
    description: 'Carrot practices',
    category: 'Vegetables',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    member_count: 3,
    is_joined: false,
    archived_at: null,
    community_id: null,
    community_name: null,
    ...overrides,
  };
}

function fakeRepo(overrides: Partial<FarmerCommunitiesRepo> = {}): FarmerCommunitiesRepo {
  return {
    findVisibleCommunities: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    findVisibleCommunityById: vi.fn().mockResolvedValue(null),
    findPublishedGroups: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

describe('Farmer communities service (BR-270)', () => {
  it('BR-270: the list passes page, limit and the calling farmer to the repo and returns the { items, total, page, limit } envelope', async () => {
    const row = communityRow({ is_member: true, group_count: '2', member_count: '7' });
    const repo = fakeRepo({ findVisibleCommunities: vi.fn().mockResolvedValue({ rows: [row], total: 1 }) });
    const service = new FarmerCommunitiesService({ db, repo });

    const query = listFarmerCommunitiesQuery.parse({ page: '2', limit: '5' });
    const res = await service.listCommunities(query, FARMER);

    expect(repo.findVisibleCommunities).toHaveBeenCalledWith(db, { page: 2, limit: 5, farmerId: FARMER });
    expect(res).toEqual({
      items: [{ id: row.id, name: row.name, description: row.description, groupCount: 2, memberCount: 7, isMember: true }],
      total: 1,
      page: 2,
      limit: 5,
    });
    expect(farmerCommunitiesListResponse.strict().safeParse(res).success).toBe(true);
  });

  it('BR-270: the list query mirrors the farmer group list paging (defaults 1/20, limit at most 100, unknown keys 422)', () => {
    expect(listFarmerCommunitiesQuery.parse({})).toEqual({ page: 1, limit: 20 });
    expect(listFarmerCommunitiesQuery.safeParse({ limit: '101' }).success).toBe(false);
    expect(listFarmerCommunitiesQuery.safeParse({ page: '0' }).success).toBe(false);
    expect(listFarmerCommunitiesQuery.safeParse({ includeArchived: 'true' }).success).toBe(false);
    // Same defaults and bounds as GET /farmers/me/learning/groups.
    const groups = listGroupsQuery.parse({});
    expect({ page: groups.page, limit: groups.limit }).toEqual({ page: 1, limit: 20 });
  });

  it('BR-270: isMember is false and the repo gets no farmer when the caller has no farmer profile', async () => {
    const repo = fakeRepo({ findVisibleCommunities: vi.fn().mockResolvedValue({ rows: [communityRow()], total: 1 }) });
    const service = new FarmerCommunitiesService({ db, repo });

    const res = await service.listCommunities({ page: 1, limit: 20 }, undefined);
    expect(repo.findVisibleCommunities).toHaveBeenCalledWith(db, { page: 1, limit: 20, farmerId: undefined });
    expect(res.items[0]?.isMember).toBe(false);
  });

  it('BR-270: a community item is an allow-list: columns the row happens to carry (category, rules, creator, member identities) never reach the farmer', async () => {
    const leaky = {
      ...communityRow(),
      category: 'Tea',
      rules: 'internal moderation rules',
      created_by: '00000000-0000-4000-8000-000000000001',
      is_archived: false,
      deleted_at: null,
      farmer_id: FARMER,
      phone: '+919876543210',
      village: 'Kotagiri',
      members: [{ farmerId: FARMER, farmerName: 'Ramesh' }],
    } as unknown as FarmerCommunityRow;
    const repo = fakeRepo({
      findVisibleCommunities: vi.fn().mockResolvedValue({ rows: [leaky], total: 1 }),
      findVisibleCommunityById: vi.fn().mockResolvedValue(leaky),
    });
    const service = new FarmerCommunitiesService({ db, repo });

    const list = await service.listCommunities({ page: 1, limit: 20 }, FARMER);
    expect(Object.keys(list.items[0]!).sort()).toEqual(COMMUNITY_KEYS);

    const detail = await service.getCommunity(leaky.id, FARMER);
    expect(Object.keys(detail).sort()).toEqual([...COMMUNITY_KEYS, 'groups'].sort());

    for (const body of [JSON.stringify(list), JSON.stringify(detail)]) {
      expect(body).not.toContain(FARMER);
      expect(body).not.toContain('+919876543210');
      expect(body).not.toContain('Kotagiri');
      expect(body).not.toContain('Ramesh');
      expect(body).not.toContain('internal moderation rules');
      expect(body).not.toContain('00000000-0000-4000-8000-000000000001');
    }
  });

  it('BR-270: an unknown, archived or group-less community (the repo finds no visible row) is 404 NOT_FOUND, never 403, and its groups are never read', async () => {
    const repo = fakeRepo();
    const service = new FarmerCommunitiesService({ db, repo });

    const err = await service.getCommunity(newId(), FARMER).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('NOT_FOUND');
    expect((err as AppError).status).toBe(404);
    expect(repo.findPublishedGroups).not.toHaveBeenCalled();
  });

  it('BR-270: the detail carries the community and its published groups in exactly the farmer group list item shape, each with the caller\'s isJoined', async () => {
    const community = communityRow({ is_member: true, group_count: 2, member_count: 4 });
    const joined = groupRow({ community_id: community.id, community_name: community.name, is_joined: true, member_count: '3' });
    const notJoined = groupRow({ name: 'Beans Circle', community_id: community.id, community_name: community.name });
    const repo = fakeRepo({
      findVisibleCommunityById: vi.fn().mockResolvedValue(community),
      findPublishedGroups: vi.fn().mockResolvedValue([joined, notJoined]),
    });
    const service = new FarmerCommunitiesService({ db, repo });

    const detail = await service.getCommunity(community.id, FARMER);

    expect(repo.findVisibleCommunityById).toHaveBeenCalledWith(db, community.id, FARMER);
    expect(repo.findPublishedGroups).toHaveBeenCalledWith(db, community.id, FARMER);
    expect(detail.id).toBe(community.id);
    expect(detail.groupCount).toBe(2);
    expect(detail.memberCount).toBe(4);
    expect(detail.isMember).toBe(true);
    expect(detail.groups).toEqual([mapFarmerGroup(joined), mapFarmerGroup(notJoined)]);
    expect(detail.groups[0]).toMatchObject({ isJoined: true, memberCount: 3, communityId: community.id, communityName: community.name });
    expect(detail.groups[1]).toMatchObject({ isJoined: false });
    expect(farmerCommunityDetailResponse.strict().safeParse(detail).success).toBe(true);
  });

  it('BR-270: an archived (unpublished) group handed to the service is never listed in the detail', async () => {
    // The SQL already filters on archived_at; the service refuses to pass one through anyway,
    // so a future repo change cannot put a withdrawn group in front of a farmer.
    const community = communityRow();
    const live = groupRow({ community_id: community.id, community_name: community.name });
    const archived = groupRow({ name: 'Old group', community_id: community.id, archived_at: '2026-11-01T00:00:00.000Z' });
    const repo = fakeRepo({
      findVisibleCommunityById: vi.fn().mockResolvedValue(community),
      findPublishedGroups: vi.fn().mockResolvedValue([live, archived]),
    });
    const service = new FarmerCommunitiesService({ db, repo });

    const detail = await service.getCommunity(community.id, FARMER);
    expect(detail.groups.map((g) => g.id)).toEqual([live.id]);
  });
});

describe('Farmer group DTO community fields (BR-270)', () => {
  function serviceWith(rows: GroupRow[]) {
    const repo = {
      findGroups: vi.fn().mockResolvedValue({ rows, total: rows.length }),
      findGroupById: vi.fn().mockImplementation(async (_db: unknown, id: string) => rows.find((r) => r.id === id) ?? null),
    } as unknown as LearningHubRepo;
    return createLearningHubService({ repo, db, runTx: async (fn) => fn(db) });
  }

  const communityId = newId();
  const inActive = groupRow({ community_id: communityId, community_name: 'Nilgiris Organic Growers' });
  const inArchived = groupRow({ name: 'Leek Circle', community_id: newId(), community_name: null });
  const standalone = groupRow({ name: 'Standalone', community_id: null, community_name: null });

  it('BR-270: every farmer group list item carries communityId and communityName (null for a standalone group and for a community that is not active)', async () => {
    const res = await serviceWith([inActive, inArchived, standalone]).listGroups({ page: 1, limit: 20 }, FARMER);

    expect(res.items[0]).toMatchObject({ communityId, communityName: 'Nilgiris Organic Growers' });
    expect(res.items[1]).toMatchObject({ communityId: inArchived.community_id, communityName: null });
    expect(res.items[2]).toMatchObject({ communityId: null, communityName: null });
    for (const item of res.items) {
      expect(item).toHaveProperty('communityId');
      expect(item).toHaveProperty('communityName');
    }
  });

  it('BR-270: the farmer group detail carries the same communityId and communityName', async () => {
    const service = serviceWith([inActive, standalone]);
    expect(await service.getFarmerGroup(FARMER, inActive.id)).toMatchObject({ communityId, communityName: 'Nilgiris Organic Growers' });
    expect(await service.getFarmerGroup(FARMER, standalone.id)).toMatchObject({ communityId: null, communityName: null });
  });

  it('BR-270: the admin group list shape is unchanged (no communityName)', async () => {
    const res = await serviceWith([inActive]).listAdminGroups({ page: 1, limit: 20 });
    expect(res.items[0]).not.toHaveProperty('communityName');
    expect(res.items[0]).toMatchObject({ communityId });
  });
});
