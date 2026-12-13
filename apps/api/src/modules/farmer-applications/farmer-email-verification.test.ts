/**
 * BR-302: the farmer's email changes only by code (`POST /farmers/me/email/otp`,
 * `POST /farmers/me/email/verify`) and `emailVerified` on `FarmerProfile` is tied to the address
 * that was proved. The same code budget as the customer flow (system_config otp_length,
 * email_otp_ttl_minutes, otp_max_attempts; OTP_RESEND_SECONDS; EMAIL_OTP_MAX_SENDS_PER_HOUR).
 * Unit tests against a mocked repo; the real-SQL half is farmer-profile-email.db.test.ts.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { anActor, IDS } from '../../test/factories.js';
import type { UploadsRepo } from '../uploads/uploads.repo.js';
import type { FarmerApplicationsRepo, FarmerEmailChallenge, FarmerProfileRow } from './farmer-applications.repo.js';
import { createFarmerApplicationsService } from './farmer-applications.service.js';

const FARMER_USER = IDS.userFarmer;

function aProfileRow(overrides: Partial<FarmerProfileRow> = {}): FarmerProfileRow {
  return {
    id: IDS.farmer,
    user_id: FARMER_USER,
    tohfa_farmer_id: 'TOHFA-F-2026-0002',
    full_name: 'Mahalingam Bellie',
    mobile: '+919871100001',
    email: null,
    email_verified_at: null,
    verified_email: null,
    alt_mobile: null,
    preferred_locale: 'en',
    zone_id: null,
    zone_name: null,
    farming_experience_years: 26,
    farming_type: 'Organic',
    address_line1: '14 Aravenu Road',
    village: 'Kotagiri',
    taluk: 'Kotagiri',
    district: 'The Nilgiris',
    aadhaar_last4: '4821',
    kyc_status: 'VERIFIED',
    application_status: 'APPROVED',
    overall_rating: null,
    rating_tier_code: null,
    is_market_blocked: false,
    market_block_reason: null,
    dob: '1972-06-14',
    gender: 'MALE',
    photo_key: null,
    created_at: new Date('2026-12-04T09:40:29.848Z'),
    ...overrides,
  };
}

function setup(opts: {
  configured?: boolean;
  taken?: boolean;
  exposeDevCode?: boolean;
  profile?: Partial<FarmerProfileRow>;
} = {}) {
  let profile = aProfileRow(opts.profile);
  const challenges: Array<FarmerEmailChallenge & { createdAt: Date; consumedAt: Date | null }> = [];
  const sent: Array<{ email: string; code: string; ttl: number }> = [];
  const clock = { t: new Date('2026-12-14T00:00:00.000Z').getTime() };
  const sysConfig: Record<string, unknown> = {
    email_otp_ttl_minutes: 10,
    otp_max_attempts: 5,
    otp_length: 6,
  };

  const repo = {
    findFarmerByUserId: async () => profile,
    findFarmerById: async () => profile,
    updateFarmerProfile: async (_db: unknown, _id: string, updates: Record<string, unknown>) => {
      updateCalls.push(updates);
      if (updates['email'] !== undefined) profile = { ...profile, email: updates['email'] as string | null };
      if (updates['clearEmailVerified']) profile = { ...profile, email_verified_at: null, verified_email: null };
      return profile;
    },
    emailTakenByOtherUser: async () => opts.taken ?? false,
    lockFarmerEmailChallenges: vi.fn(async () => undefined),
    getConfigValue: async (_db: unknown, key: string) => sysConfig[key],
    insertFarmerEmailChallenge: async (
      _db: unknown,
      row: { farmerId: string; email: string; codeHash: string; maxAttempts: number; expiresAt: Date },
    ) => {
      challenges.push({
        id: `ch-${challenges.length + 1}`,
        email: row.email,
        codeHash: row.codeHash,
        attempts: 0,
        maxAttempts: row.maxAttempts,
        expiresAt: row.expiresAt,
        createdAt: new Date(clock.t),
        consumedAt: null,
      });
    },
    recentFarmerEmailChallengeTimes: async (_db: unknown, _farmerId: string, since: Date) =>
      challenges.filter((c) => c.createdAt.getTime() > since.getTime()).map((c) => c.createdAt),
    lockLatestFarmerEmailChallenge: async () =>
      [...challenges].reverse().find((c) => c.consumedAt === null) ?? null,
    incrementFarmerEmailChallengeAttempts: async (_db: unknown, id: string) => {
      const ch = challenges.find((c) => c.id === id);
      if (ch) ch.attempts += 1;
    },
    // Mirrors the real SQL: spending one code spends every live code of the farmer.
    consumeFarmerEmailChallenge: async () => {
      for (const ch of challenges) if (ch.consumedAt === null) ch.consumedAt = new Date(clock.t);
    },
    setVerifiedFarmerEmail: async (_db: unknown, _farmerId: string, email: string) => {
      profile = { ...profile, email, email_verified_at: new Date(clock.t), verified_email: email.toLowerCase() };
      return profile;
    },
  } as unknown as FarmerApplicationsRepo;

  // Records every statement run through the transaction (the audit INSERT answers one row).
  const updateCalls: Array<Record<string, unknown>> = [];
  const txQueries: Array<{ sql: string; params: unknown[] }> = [];
  const stubTx = {
    query: async (sql: string, params: unknown[] = []) => {
      txQueries.push({ sql, params });
      return { rows: [{ id: 'audit-row' }], rowCount: 1 };
    },
  } as unknown as Executor;

  const photoUploads = { findById: async () => null } as unknown as UploadsRepo;
  const service = createFarmerApplicationsService(repo, undefined, {
    uploads: photoUploads,
    photoStorage: new InMemoryBlobStorage(),
    transaction: async <T>(fn: (tx: Executor) => Promise<T>) => fn(stubTx),
    emailConfigured: () => opts.configured ?? true,
    sendEmailOtp: async (email: string, code: string, ttl: number) => {
      sent.push({ email, code, ttl });
    },
    exposeDevEmailOtp: opts.exposeDevCode ?? false,
    now: () => new Date(clock.t),
  });

  const actor = () => anActor({ userId: FARMER_USER, farmerId: IDS.farmer });
  return { service, repo, challenges, sent, clock, actor, txQueries, updateCalls, getProfile: () => profile };
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describe('BR-302: farmer email changes only by code', () => {
  it('BR-302f: sends a code stored only as sha256(code), and verify writes the address + verified mark', async () => {
    const { service, challenges, sent, actor } = setup();

    const sentRes = (await service.requestMyEmailOtp(actor(), {
      email: 'bellie@farm.in',
    })) as Record<string, unknown>;
    expect(sentRes['email']).toBe('bellie@farm.in');
    expect(sentRes['codeLength']).toBe(6);
    expect(sentRes).not.toHaveProperty('_mockCode');
    expect(sent).toHaveLength(1);
    expect(challenges[0]!.codeHash).toBe(sha256(sent[0]!.code));

    const verified = (await service.verifyMyEmail(actor(), {
      email: 'bellie@farm.in',
      code: sent[0]!.code,
    })) as Record<string, unknown>;
    expect(verified['email']).toBe('bellie@farm.in');
    expect(verified['emailVerified']).toBe(true);
  });

  it('BR-302f: exposes _mockCode only when the dev flag (EMAIL_OTP_EXPOSE_DEV_CODE) is on', async () => {
    const { service, sent, actor } = setup({ exposeDevCode: true });
    const sentRes = (await service.requestMyEmailOtp(actor(), {
      email: 'bellie@farm.in',
    })) as Record<string, unknown>;
    expect(sentRes['_mockCode']).toBe(sent[0]!.code);
  });

  it('BR-302f: rejects unconfigured email transport with 503 EMAIL_NOT_CONFIGURED and spends no budget', async () => {
    const { service, challenges, sent, actor } = setup({ configured: false });
    await expect(service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' })).rejects.toMatchObject({
      code: 'EMAIL_NOT_CONFIGURED',
      status: 503,
    });
    expect(sent).toEqual([]);
    expect(challenges).toEqual([]);
  });

  it('BR-302b: rejects an email already held by another live user with 409 CONFLICT (as the customer flow does)', async () => {
    const { service, actor } = setup({ taken: true });
    await expect(service.requestMyEmailOtp(actor(), { email: 'taken@farm.in' })).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
    });
  });

  it('BR-302f: enforces resend cooldown (429 OTP_RESEND_TOO_SOON) and hourly cap (429 RATE_LIMITED) under a per-farmer lock', async () => {
    const { service, repo, clock, actor } = setup();
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    expect(repo.lockFarmerEmailChallenges).toHaveBeenCalledWith(expect.anything(), IDS.farmer);

    await expect(service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' })).rejects.toMatchObject({
      code: 'OTP_RESEND_TOO_SOON',
      status: 429,
    });

    clock.t += 61_000;
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    clock.t += 61_000;
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    clock.t += 61_000;
    await expect(service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
    });
  });

  it('BR-302f: counts wrong attempts and locks with 429 OTP_LOCKED; rejects expired code with 422 OTP_EXPIRED', async () => {
    const { service, sent, clock, actor } = setup();
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    const wrongCode = sent[0]!.code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i += 1) {
      await expect(
        service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: wrongCode }),
      ).rejects.toMatchObject({ code: 'OTP_INVALID' });
    }
    await expect(
      service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: sent[0]!.code }),
    ).rejects.toMatchObject({ code: 'OTP_LOCKED', status: 429 });

    // Fresh challenge that expires before verification
    clock.t += 61_000;
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    clock.t += 11 * 60_000;
    await expect(
      service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: sent[1]!.code }),
    ).rejects.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  // Replaces "PATCH changing email resets emailVerified back to false": since BR-302 PATCH can no
  // longer change the address at all; the old verified address stays until a new one is proved.
  it('BR-302b: PATCH to a new email is 422 and the verified address is kept', async () => {
    const { service, actor, updateCalls } = setup({
      profile: { email: 'old@farm.in', verified_email: 'old@farm.in', email_verified_at: new Date('2026-12-01T00:00:00Z') },
    });
    await expect(service.updateMyProfile(actor(), { email: 'new@farm.in' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 422,
    });
    expect(updateCalls).toEqual([]);
    const after = (await service.getMyProfile(actor())) as Record<string, unknown>;
    expect(after['email']).toBe('old@farm.in');
    expect(after['emailVerified']).toBe(true);
  });

  it('BR-302b: requesting a code for a NEW address does not touch the current email until verify', async () => {
    const { service, actor, sent, getProfile } = setup({
      profile: { email: 'old@farm.in', verified_email: 'old@farm.in' },
    });
    await service.requestMyEmailOtp(actor(), { email: 'new@farm.in' });
    expect(sent[0]!.email).toBe('new@farm.in');
    expect(getProfile().email).toBe('old@farm.in');

    const verified = (await service.verifyMyEmail(actor(), { email: 'new@farm.in', code: sent[0]!.code })) as Record<string, unknown>;
    expect(verified['email']).toBe('new@farm.in');
    expect(verified['emailVerified']).toBe(true);
  });

  it('BR-302f: a code is checked against the address it was sent to, and is single-use', async () => {
    const { service, actor, sent } = setup();
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });

    await expect(
      service.verifyMyEmail(actor(), { email: 'someone-else@farm.in', code: sent[0]!.code }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID', status: 422 });

    await service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: sent[0]!.code });
    await expect(
      service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: sent[0]!.code }),
    ).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });

  it('BR-302g: verify writes a farmer.profile.email_verified audit row in the same transaction', async () => {
    const { service, actor, sent, txQueries } = setup();
    await service.requestMyEmailOtp(actor(), { email: 'bellie@farm.in' });
    await service.verifyMyEmail(actor(), { email: 'bellie@farm.in', code: sent[0]!.code });

    const audit = txQueries.find((q) => /INSERT INTO audit_log/.test(q.sql));
    expect(audit).toBeDefined();
    expect(audit!.params[3]).toBe('farmer.profile.email_verified');
    expect(audit!.params[5]).toBe(IDS.farmer);
    expect(audit!.params[10]).toEqual(['email', 'emailVerified']);
  });
});

describe('BR-302f: EMAIL_OTP_EXPOSE_DEV_CODE config', () => {
  async function load(env: Record<string, string>) {
    vi.resetModules();
    // Hermetic: the developer's repo-root .env must not leak in (same pattern as email.test.ts).
    vi.doMock('dotenv', () => ({ config: () => ({}) }));
    const saved = { ...process.env };
    for (const k of ['EMAIL_TRANSPORT', 'EMAIL_PROVIDER', 'EMAIL_OTP_EXPOSE_DEV_CODE', 'SENDGRID_API_KEY', 'SENDGRID_FROM_EMAIL']) {
      delete process.env[k];
    }
    Object.assign(process.env, { DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x', JWT_SECRET: 'x'.repeat(40) }, env);
    try {
      return await import('../../config.js');
    } finally {
      vi.doUnmock('dotenv');
      process.env = saved;
    }
  }

  it('defaults to OFF even in development with the log transport', async () => {
    const m = await load({ NODE_ENV: 'development' });
    expect(m.config.EMAIL_TRANSPORT).toBe('log');
    expect(m.config.EMAIL_OTP_EXPOSE_DEV_CODE).toBe(false);
  });

  it('is ON only when explicitly set to true', async () => {
    expect((await load({ NODE_ENV: 'development', EMAIL_OTP_EXPOSE_DEV_CODE: 'true' })).config.EMAIL_OTP_EXPOSE_DEV_CODE).toBe(true);
  });

  it('refuses to boot with the flag on in production', async () => {
    await expect(
      load({
        NODE_ENV: 'production',
        PAYMENT_PROVIDER: 'razorpay',
        SMS_PROVIDER: 'msg91',
        OTP_PROVIDER: 'local',
        EMAIL_TRANSPORT: 'sendgrid',
        SENDGRID_API_KEY: 'SG.test-key',
        SENDGRID_FROM_EMAIL: 'a@example.com',
        EMAIL_OTP_EXPOSE_DEV_CODE: 'true',
      }),
    ).rejects.toThrow(/EMAIL_OTP_EXPOSE_DEV_CODE/);
  });
});
