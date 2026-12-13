/**
 * BR-302: the farmer edits their own profile (`GET/PATCH /v1/farmers/me`): `altMobile`,
 * `farmingType`, `dob`, `gender`, the email rule (PATCH only removes or keeps the email; a new one
 * goes through the code flow), the single transaction + audit row, the strict body, and the SQL
 * projection. Unit tests against a mocked repo; the real-SQL half is
 * farmer-profile-email.db.test.ts. The BR-33 locked-field check itself is tested in
 * farmer-applications.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { istDateOf } from '../warehouses/market-state.js';
import type { PoolClient } from 'pg';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { anActor, IDS } from '../../test/factories.js';
import type { UploadsRepo } from '../uploads/uploads.repo.js';
import {
  farmerApplicationsRepo,
  type FarmerApplicationsRepo,
  type FarmerProfileRow,
} from './farmer-applications.repo.js';
import { updateFarmerProfileBody } from './farmer-applications.schema.js';
import { createFarmerApplicationsService } from './farmer-applications.service.js';

const FARMER_USER = IDS.userFarmer;

function aProfileRow(overrides: Partial<FarmerProfileRow> = {}): FarmerProfileRow {
  return {
    id: IDS.farmer,
    user_id: FARMER_USER,
    tohfa_farmer_id: 'TOHFA-F-2026-0002',
    full_name: 'Mahalingam Bellie',
    mobile: '+919812345678',
    email: null,
    email_verified_at: null,
    verified_email: null,
    alt_mobile: null,
    preferred_locale: 'en',
    zone_id: null,
    zone_name: null,
    farming_experience_years: 10,
    farming_type: 'Organic',
    address_line1: '14 Aravenu Road',
    village: 'Aravenu',
    taluk: 'Kotagiri',
    district: 'The Nilgiris',
    aadhaar_last4: '4321',
    kyc_status: 'VERIFIED',
    application_status: 'APPROVED',
    overall_rating: null,
    rating_tier_code: null,
    is_market_blocked: false,
    market_block_reason: null,
    dob: '1982-04-15',
    gender: 'MALE',
    photo_key: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeService(
  rowOverrides: Partial<FarmerProfileRow> = {},
  updateHook?: (updates: Record<string, unknown>) => FarmerProfileRow | Promise<FarmerProfileRow>,
) {
  let current = aProfileRow(rowOverrides);
  const capturedUpdates: Array<Record<string, unknown>> = [];

  const repo = {
    findFarmerByUserId: async () => current,
    findFarmerById: async () => current,
    updateFarmerProfile: async (_db: unknown, _farmerId: string, updates: Record<string, unknown>) => {
      capturedUpdates.push(updates);
      if (updateHook) {
        current = await updateHook(updates);
      } else {
        current = {
          ...current,
          ...(updates['fullName'] !== undefined ? { full_name: updates['fullName'] as string } : {}),
          ...(updates['email'] !== undefined ? { email: updates['email'] as string | null } : {}),
          ...(updates['altMobile'] !== undefined ? { alt_mobile: updates['altMobile'] as string | null } : {}),
          ...(updates['dob'] !== undefined ? { dob: updates['dob'] as string | null } : {}),
          ...(updates['gender'] !== undefined ? { gender: updates['gender'] as FarmerProfileRow['gender'] } : {}),
          ...(updates['farmingType'] !== undefined ? { farming_type: updates['farmingType'] as string | null } : {}),
          ...(updates['farmingExperienceYears'] !== undefined
            ? { farming_experience_years: updates['farmingExperienceYears'] as number }
            : {}),
          ...(updates['addressLine1'] !== undefined ? { address_line1: updates['addressLine1'] as string } : {}),
          ...(updates['clearEmailVerified'] === true ? { email_verified_at: null, verified_email: null } : {}),
        };
      }
      return current;
    },
  } as unknown as FarmerApplicationsRepo;

  // BR-302: the save runs in one transaction with its audit row. The stub executor records every
  // statement so a test can prove the audit INSERT went through the SAME transaction.
  const txQueries: Array<{ sql: string; params: unknown[] }> = [];
  const stubTx = {
    query: async (sql: string, params: unknown[] = []) => {
      txQueries.push({ sql, params });
      return { rows: [{ id: 'audit-row' }], rowCount: 1 };
    },
  } as unknown as PoolClient;
  let transactions = 0;

  const photoUploads = { findById: async () => null } as unknown as UploadsRepo;
  const service = createFarmerApplicationsService(repo, undefined, {
    uploads: photoUploads,
    photoStorage: new InMemoryBlobStorage(),
    transaction: async <T>(fn: (tx: PoolClient) => Promise<T>) => {
      transactions += 1;
      return fn(stubTx);
    },
  });
  return { service, capturedUpdates, txQueries, transactionCount: () => transactions };
}

describe('BR-302: farmer edits own profile (email, altMobile, farmingType, dob, gender)', () => {
  it('BR-302a: findFarmerByUserId and findFarmerById SELECT email, verified_email, alt_mobile, and farming_type', async () => {
    const sqls: string[] = [];
    const executor = {
      query: async (sql: string) => {
        sqls.push(sql);
        return { rows: [], rowCount: 0 };
      },
    } as unknown as PoolClient;

    await farmerApplicationsRepo.findFarmerByUserId(executor, FARMER_USER);
    await farmerApplicationsRepo.findFarmerById(executor, IDS.farmer);

    expect(sqls).toHaveLength(2);
    for (const sql of sqls) {
      expect(sql).toMatch(/u\.email\b/);
      expect(sql).toMatch(/f\.verified_email\b/);
      expect(sql).toMatch(/f\.alt_mobile\b/);
      expect(sql).toMatch(/f\.farming_type\b/);
    }
  });

  it('BR-302a: getMyProfile returns email, altMobile, and farmingType (and null when unset)', async () => {
    const { service } = makeService({
      email: 'bellie@farm.in',
      alt_mobile: '+919876543210',
      farming_type: 'ORGANIC',
    });
    const full = (await service.getMyProfile(anActor({ userId: FARMER_USER }))) as Record<string, unknown>;
    expect(full['email']).toBe('bellie@farm.in');
    expect(full['altMobile']).toBe('+919876543210');
    expect(full['farmingType']).toBe('ORGANIC');

    const { service: emptySvc } = makeService({
      email: null,
      alt_mobile: null,
      farming_type: null,
    });
    const empty = (await emptySvc.getMyProfile(anActor({ userId: FARMER_USER }))) as Record<string, unknown>;
    expect(empty).toHaveProperty('email', null);
    expect(empty).toHaveProperty('altMobile', null);
    expect(empty).toHaveProperty('farmingType', null);
  });

  it('BR-302d: updateFarmerProfileBody schema validates dob, gender, altMobile, email, and farmingType', () => {
    expect(
      updateFarmerProfileBody.safeParse({
        fullName: 'Mahalingam B',
        dob: '1982-04-15',
        gender: 'MALE',
        altMobile: '+919876543211',
        email: 'Farmer@Example.IN',
        farmingExperienceYears: 12,
        farmingType: 'BIODYNAMIC',
        address: '14 Aravenu Road',
      }).success,
    ).toBe(true);

    // Nullable clearing is valid
    expect(
      updateFarmerProfileBody.safeParse({
        altMobile: null,
        email: null,
        dob: null,
        gender: null,
        farmingType: null,
      }).success,
    ).toBe(true);

    expect(updateFarmerProfileBody.safeParse({ email: 'not-an-email' }).success).toBe(false);
    expect(updateFarmerProfileBody.safeParse({ altMobile: '9876543211' }).success).toBe(false);
    expect(updateFarmerProfileBody.safeParse({ dob: '15-04-1982' }).success).toBe(false);
  });

  // The email in this body is the farmer's CURRENT address in another case: a no-op (BR-302b).
  it('BR-302a: updateMyProfile persists dob, gender, altMobile and farmingType; the current email (any case) is a no-op', async () => {
    const { service, capturedUpdates } = makeService({ email: 'bellie.farm@example.in' });

    const updated = (await service.updateMyProfile(anActor({ userId: FARMER_USER }), {
      fullName: 'Mahalingam Bellie',
      dob: '1980-01-20',
      gender: 'OTHER',
      altMobile: '+919876501234',
      email: 'Bellie.Farm@Example.IN',
      farmingType: 'NATURAL',
      farmingExperienceYears: 18,
      address: 'Aravenu',
    })) as Record<string, unknown>;

    expect(capturedUpdates[0]).toMatchObject({
      dob: '1980-01-20',
      gender: 'OTHER',
      altMobile: '+919876501234',
      farmingType: 'NATURAL',
      farmingExperienceYears: 18,
      addressLine1: 'Aravenu',
    });
    expect(capturedUpdates[0]).not.toHaveProperty('email');
    expect(capturedUpdates[0]).not.toHaveProperty('clearEmailVerified');
    expect(updated['dob']).toBe('1980-01-20');
    expect(updated['gender']).toBe('OTHER');
    expect(updated['altMobile']).toBe('+919876501234');
    expect(updated['email']).toBe('bellie.farm@example.in');
    expect(updated['farmingType']).toBe('NATURAL');
  });

  it('BR-302d: rejects altMobile identical to primary mobile with 422 VALIDATION_FAILED', async () => {
    const { service } = makeService({ mobile: '+919812345678' });
    await expect(
      service.updateMyProfile(anActor({ userId: FARMER_USER }), {
        altMobile: '+919812345678',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 422 });
  });

  // Replaces the old "PATCH maps uq_users_email_live to 409" test: since BR-302 a new address
  // never reaches users.email through PATCH, so it is refused before any write (and the 409 that
  // revealed which addresses exist cannot happen here).
  it('BR-302b: PATCH with a DIFFERENT email is 422 VALIDATION_FAILED on body.email and writes nothing', async () => {
    const { service, capturedUpdates, transactionCount } = makeService({ email: 'old@farm.in' });

    await expect(
      service.updateMyProfile(anActor({ userId: FARMER_USER }), { fullName: 'Changed Name', email: 'taken@farm.in' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
      errors: { 'body.email': [expect.stringMatching(/verify/i)] },
    });
    expect(capturedUpdates).toEqual([]);
    expect(transactionCount()).toBe(0);
  });

  it('BR-302b: PATCH email:null removes the email AND clears the verified mark', async () => {
    const { service, capturedUpdates } = makeService({
      email: 'bellie@farm.in',
      verified_email: 'bellie@farm.in',
      email_verified_at: new Date('2026-12-01T00:00:00Z'),
    });
    expect(((await service.getMyProfile(anActor({ userId: FARMER_USER }))) as Record<string, unknown>)['emailVerified']).toBe(true);

    const after = (await service.updateMyProfile(anActor({ userId: FARMER_USER }), { email: null })) as Record<string, unknown>;

    expect(capturedUpdates[0]).toMatchObject({ email: null, clearEmailVerified: true });
    expect(after['email']).toBeNull();
    expect(after['emailVerified']).toBe(false);
  });

  it('BR-302c: emailVerified is true only when the CURRENT address equals the verified one (case-insensitive)', async () => {
    const same = makeService({ email: 'Bellie@Farm.in', verified_email: 'bellie@farm.in' });
    expect(((await same.service.getMyProfile(anActor({ userId: FARMER_USER }))) as Record<string, unknown>)['emailVerified']).toBe(true);

    // A stamp with a timestamp but for ANOTHER address (e.g. an admin changed users.email) is not verified.
    const other = makeService({
      email: 'new@farm.in',
      verified_email: 'old@farm.in',
      email_verified_at: new Date('2026-12-01T00:00:00Z'),
    });
    expect(((await other.service.getMyProfile(anActor({ userId: FARMER_USER }))) as Record<string, unknown>)['emailVerified']).toBe(false);
  });

  it('BR-302e: dob must be a real calendar date and not after today (Asia/Kolkata)', () => {
    const today = istDateOf(new Date());
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

    expect(updateFarmerProfileBody.safeParse({ dob: today }).success).toBe(true);
    expect(updateFarmerProfileBody.safeParse({ dob: '2000-02-29' }).success).toBe(true);
    for (const bad of ['2000-02-30', '2001-02-29', '1999-13-01', tomorrow]) {
      const parsed = updateFarmerProfileBody.safeParse({ dob: bad });
      expect(parsed.success, bad).toBe(false);
      // The message never echoes the value (personal data).
      expect(JSON.stringify(parsed.error?.issues)).not.toContain(bad);
    }
  });

  it('BR-302h: PATCH body is strict: an unknown key is refused (FarmerProfileUpdate additionalProperties: false)', () => {
    expect(updateFarmerProfileBody.safeParse({ fullName: 'Murugan S', village: 'Ithalar' }).success).toBe(false);
    // The BR-33 locked keys stay declared so the service answers 403 FIELD_LOCKED for them.
    expect(updateFarmerProfileBody.safeParse({ mobile: '+919999999999' }).success).toBe(true);
  });

  it('BR-302g: the save and its audit row (farmer.profile.edit_own) run in ONE transaction', async () => {
    const { service, txQueries, transactionCount } = makeService({ full_name: 'Old Name' });

    await service.updateMyProfile(anActor({ userId: FARMER_USER }), { fullName: 'New Name' });

    expect(transactionCount()).toBe(1);
    const audit = txQueries.find((q) => /INSERT INTO audit_log/.test(q.sql));
    expect(audit).toBeDefined();
    expect(audit!.params[3]).toBe('farmer.profile.edit_own');
    expect(audit!.params[4]).toBe('farmer');
    expect(audit!.params[5]).toBe(IDS.farmer);
    expect(audit!.params[10]).toEqual(['fullName']);
  });
});
