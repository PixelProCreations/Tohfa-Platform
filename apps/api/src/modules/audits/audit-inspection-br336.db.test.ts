/**
 * BR-336 — a farm audit is inspected in 12 steps, each saved as a draft with a version; the
 * inspection never changes the farmer's own records.
 *
 * Real PostgreSQL through the real app router. Rows are COMMITTED (the routes open their own
 * transactions), so run it against a throwaway / CI database; everything created is removed after.
 */
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { insertCrop, insertUser, randomMobile } from '../../test/dbFixtures.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { ratingCategoryCodes } from './audits.schema.js';

type Json = Record<string, unknown>;
interface Farm {
  userId: string;
  farmerId: string;
  farmId: string;
  plotId: string;
  cropId: string;
  certificationId: string;
  documentId: string;
  soilTestId: string;
  waterSource: string;
  mobile: string;
  token: string;
}

const PHONE_ON_VISIT = '+919812345670';
const ADDRESS_ON_VISIT = 'BR336 visited address';

describeIfDatabase('BR-336: audit inspection steps (PostgreSQL, real router)', () => {
  const app = createApp();
  const users: string[] = [];
  const farmers: string[] = [];
  const zones: string[] = [];
  const uploads: string[] = [];
  let ready = false;
  let zoneA = '';
  let zoneB = '';
  let mine: Farm;
  let other: Farm;
  let admin = { userId: '', token: '' };
  let secondAdmin = { userId: '', token: '' };
  let farmerAdmin = { userId: '', token: '' };
  let year = 2030;

  async function zone(): Promise<string> {
    const id = newId();
    await pool.query(`INSERT INTO zones (id, code, name, is_active) VALUES ($1, $2, 'BR-336 Zone', true)`, [
      id,
      `ZN-336-${id.slice(0, 8)}`,
    ]);
    zones.push(id);
    return id;
  }

  async function farm(zoneId: string, waterSource: string): Promise<Farm> {
    const [userId, farmerId, farmId, plotId, certificationId, documentId, soilTestId] = Array.from({ length: 7 }, newId) as [
      string, string, string, string, string, string, string,
    ];
    const mobile = randomMobile();
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR-336 Farmer', 'FARMER', 'ACTIVE')`,
      [userId, mobile],
    );
    users.push(userId);
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, kyc_status, application_status, address_line1)
       VALUES ($1, $2, $3, $4, 'VERIFIED', 'APPROVED', 'Recorded address')`,
      [farmerId, userId, `TF-336-${farmerId.slice(0, 8)}`, zoneId],
    );
    farmers.push(farmerId);
    await pool.query(
      `INSERT INTO farms (id, farmer_id, name, survey_number, area_acres, is_primary, water_sources)
       VALUES ($1, $2, 'BR-336 Farm', 'SF-1', 2.5, true, ARRAY[$3])`,
      [farmId, farmerId, waterSource],
    );
    await pool.query(`INSERT INTO plots (id, farm_id, name, area_acres) VALUES ($1, $2, 'Plot one', 1)`, [plotId, farmId]);
    const cropId = await insertCrop(pool);
    await pool.query(`INSERT INTO farm_crops (plot_id, crop_id) VALUES ($1, $2)`, [plotId, cropId]);
    await pool.query(
      `INSERT INTO farmer_documents (id, farmer_id, doc_type, storage_key, mime_type, size_bytes)
       VALUES ($1, $2, 'FARM_DOC', $3, 'application/pdf', 10)`,
      [documentId, farmerId, `farmer_document/${documentId}.pdf`],
    );
    await pool.query(
      `INSERT INTO certifications (id, farmer_id, farm_id, cert_type, cert_number, issuing_body, issued_on, expires_on)
       VALUES ($1, $2, $3, 'PGS', $4, 'BR-336 body', '2026-01-01', '2027-01-01')`,
      [certificationId, farmerId, farmId, `C-${certificationId}`],
    );
    await pool.query(
      `INSERT INTO soil_test_records (id, plot_id, test_date, next_due_date, organic_carbon_pct, ph, ec_ds_per_m)
       VALUES ($1, $2, '2026-05-01', '2027-05-01', 0.6, 6.5, 1.1)`,
      [soilTestId, plotId],
    );
    const token = signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
    return { userId, farmerId, farmId, plotId, cropId, certificationId, documentId, soilTestId, waterSource, mobile, token };
  }

  async function adminOf(code: RoleCode, zoneId?: string): Promise<{ userId: string; token: string }> {
    const userId = await insertUser(pool, 'ADMIN', `BR-336 ${code}`);
    users.push(userId);
    const role = zoneId === undefined ? { code } : { code, zoneId };
    return { userId, token: signAccessToken({ sub: userId, roles: [role], farmerId: null, customerId: null }) };
  }

  const call = (method: 'get' | 'put' | 'post', path: string, token: string) =>
    request(app)[method](`/v1/admin/audits${path}`).set('Authorization', `Bearer ${token}`);

  /** Every test takes its own fiscal year, so BR-03a never makes one test depend on another. */
  async function audit(who: Farm = mine, opts: { start?: boolean; withFarm?: boolean } = {}): Promise<string> {
    year += 1;
    const res = await call('post', '', admin.token).send({
      farmerId: who.farmerId,
      ...(opts.withFarm === false ? {} : { farmId: who.farmId }),
      auditType: 'INTERNAL',
      scheduledFor: `${year}-05-10T06:00:00Z`,
      auditorUserId: admin.userId,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.id as string;
    if (opts.start !== false) expect((await call('post', `/${id}/start`, admin.token).send({})).status).toBe(200);
    return id;
  }

  const save = (id: string, step: number | string, data: Json, expectedVersion = 0, token = admin.token) =>
    call('put', `/${id}/inspection/steps/${step}`, token).send({ expectedVersion, data });
  const read = (id: string, token = admin.token) => call('get', `/${id}/inspection`, token);
  const stored = async (id: string) =>
    (await pool.query(`SELECT step, version, data, saved_by FROM audit_inspection_steps WHERE audit_id = $1 ORDER BY step`, [id])).rows;
  const auditRows = async (id: string) =>
    (
      await pool.query(
        `SELECT before, after, changed_fields FROM audit_log WHERE action_code = 'audit.inspection.save' AND entity_id = $1`,
        [id],
      )
    ).rows;

  function fullSteps(f: Farm, upcomingAuditId: string): Record<number, Json> {
    const practice = { result: 'COMPLIANT', notes: 'ok', evidence: { source: 'FARMER_DOCUMENT', id: f.documentId } };
    return {
      1: { phone: PHONE_ON_VISIT, address: ADDRESS_ON_VISIT, preferredContactMethod: 'IN_PERSON', verificationStatus: 'VERIFIED', notes: 'met' },
      2: { surveyReference: 'SF-9', fmbAvailability: 'AVAILABLE', documentLegibility: 'LEGIBLE', boundaryVerification: 'VERIFIED_SURVEY_STONES', locationVerification: 'MATCHES_GPS', plotMappingStatus: 'MAPPED', landBoundaryStatus: 'NO_ENCROACHMENT', notes: null },
      3: { farmingType: 'ORGANIC', cropIds: [f.cropId], plotId: f.plotId, waterSource: f.waterSource, irrigationType: 'DRIP', recordsAvailability: 'COMPLETE', detailsVerification: 'FULLY_VERIFIED', notes: null },
      4: { certifications: [{ certificationId: f.certificationId, status: 'ACTIVE', certifiedDate: '2026-01-01', expiryDate: '2027-01-01', documentVerification: 'VERIFIED_VALID', notes: null }] },
      5: { reportAvailability: 'AVAILABLE', soilTestId: f.soilTestId, testDate: '2026-05-01', laboratoryName: 'A lab', plotId: f.plotId, verificationStatus: 'VERIFIED_VALIDATED', notes: null },
      6: { sources: [{ waterSource: f.waterSource, sourceType: 'BOREWELL', location: 'North', purpose: 'IRRIGATION', verification: 'VERIFIED_FUNCTIONAL', condition: 'CLEAN_GOOD', testDate: '2026-05-01', testingMethod: 'CHEMICAL_STRIP' }] },
      7: { farmDocumentation: practice, organicPractices: practice, cropManagement: practice, inputUsage: practice },
      8: { evidence: [{ category: 'LAND_DOCUMENTS', relatedStep: 2, observation: 'Sketch seen', followUp: 'NONE', recommendationNotes: null, verificationStatus: 'VERIFIED_VALID', missingDocumentReason: 'NOT_APPLICABLE', notes: null, document: { source: 'SOIL_TEST', id: f.soilTestId } }] },
      9: { overallAssessment: 'COMPLIANT', strengths: 'Mulch', followUpRequired: 'NO', recommendation: 'CONTINUE_CERTIFICATION', remarks: null },
      10: { issuingOrganization: 'TOHFA', auditDate: '2026-05-10', reportExpiryDate: '2027-05-10', upcomingAuditId, remarks: null },
      11: { issuingOrganization: 'Agency', auditDate: '2026-04-01', reportExpiryDate: '2027-04-01', nextAuditDate: '2027-03-01', remarks: null },
    };
  }

  beforeAll(async () => {
    ready = await databaseReady('audit_inspection_steps');
    if (!ready) return;
    zoneA = await zone();
    zoneB = await zone();
    mine = await farm(zoneA, 'Borewell');
    other = await farm(zoneB, 'Canal');
    admin = await adminOf(RoleCode.SUPER_ADMIN);
    secondAdmin = await adminOf(RoleCode.TOHFA_ADMIN);
    farmerAdmin = await adminOf(RoleCode.FARMER_ADMIN, zoneA);
  });

  beforeEach(() => expect(ready, 'run db:migrate (0271) on the test database').toBe(true));

  afterAll(async () => {
    if (!ready) return;
    await pool.query(`DELETE FROM farm_ratings WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
    await pool.query(`DELETE FROM audits WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
    await pool.query(`DELETE FROM uploads WHERE id = ANY($1::uuid[])`, [uploads]);
    await pool.query(`DELETE FROM certifications WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
    await pool.query(`DELETE FROM farms WHERE farmer_id = ANY($1::uuid[])`, [farmers]);
    await pool.query(`DELETE FROM farmers WHERE id = ANY($1::uuid[])`, [farmers]);
    await pool.query(`DELETE FROM zones WHERE id = ANY($1::uuid[])`, [zones]);
  });

  it('BR-336a: every one of steps 1 to 11 is saved as a draft and read back with who, when and version', async () => {
    const id = await audit();
    const next = await audit(mine, { start: false });
    const steps = fullSteps(mine, next);
    for (const [step, data] of Object.entries(steps)) {
      const res = await save(id, step, data);
      expect(res.status, `step ${step}: ${JSON.stringify(res.body)}`).toBe(200);
      expect(res.body.step).toMatchObject({ step: Number(step), state: 'DONE', version: 1, missingFields: [], savedByName: 'BR-336 SUPER_ADMIN' });
    }
    const res = await read(id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ auditId: id, status: 'IN_PROGRESS' });
    expect(res.body.steps).toHaveLength(12);
    for (const [step, data] of Object.entries(steps)) {
      const row = res.body.steps[Number(step) - 1];
      expect(row.data).toEqual(data);
      expect(Date.parse(row.savedAt)).not.toBeNaN();
    }

    const partial = await save(id, 9, { strengths: 'only this' }, 1, secondAdmin.token);
    expect(partial.status).toBe(200);
    expect(partial.body.step).toMatchObject({ state: 'IN_PROGRESS', version: 2, missingFields: ['overallAssessment'], savedByName: 'BR-336 TOHFA_ADMIN' });
    expect(partial.body.step.data).toEqual({ overallAssessment: null, strengths: 'only this', followUpRequired: null, recommendation: null, remarks: null });
  });

  it('BR-336b: a step cannot be saved before the start, after completion or after cancellation', async () => {
    const scheduled = await audit(mine, { start: false });
    const cancelled = await audit();
    await call('post', `/${cancelled}/cancel`, admin.token).send({ reason: 'not needed' });
    const completed = await audit();
    await call('put', `/${completed}/scores`, admin.token).send({ scores: ratingCategoryCodes.map((categoryCode) => ({ categoryCode, score: 8 })) });
    expect((await save(completed, 9, { overallAssessment: 'COMPLIANT' })).status).toBe(200);
    expect((await call('post', `/${completed}/complete`, admin.token).send({})).status).toBe(200);

    for (const id of [scheduled, cancelled]) {
      const res = await save(id, 9, { strengths: 'x' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INVALID_STATE_TRANSITION');
      expect(await stored(id)).toEqual([]);
    }
    const res = await save(completed, 9, { strengths: 'changed' }, 1);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_STATE_TRANSITION');
    expect((await stored(completed))[0]).toMatchObject({ version: 1, data: expect.objectContaining({ overallAssessment: 'COMPLIANT' }) });
    expect((await read(completed)).status).toBe(200);
  });

  it('BR-336c: a Farmer Admin reads their zone only and never saves; a farmer gets nothing on the admin path', async () => {
    const own = await audit(mine);
    const foreign = await audit(other);
    expect((await read(own, farmerAdmin.token)).status).toBe(200);
    expect((await read(foreign, farmerAdmin.token)).status).toBe(404);
    expect((await save(own, 9, { strengths: 'x' }, 0, farmerAdmin.token)).status).toBe(403);
    expect((await save(foreign, 9, { strengths: 'x' }, 0, farmerAdmin.token)).status).toBe(404);
    expect((await read(own, mine.token)).status).toBe(404);
    expect((await save(own, 9, { strengths: 'x' }, 0, mine.token)).status).toBe(403);
    expect((await read(newId())).status).toBe(404);
    expect(await stored(own)).toEqual([]);
    expect(await stored(foreign)).toEqual([]);
  });

  it('BR-336d: a stale version is refused with the current one; parallel first saves make one version; an identical resend is safe', async () => {
    const id = await audit();
    const both = await Promise.all([
      save(id, 9, { strengths: 'first' }),
      save(id, 9, { strengths: 'second' }, 0, secondAdmin.token),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = both.find((r) => r.status === 409)!;
    expect(loser.body).toMatchObject({ code: 'CONFLICT', meta: { currentVersion: 1 } });
    const [row] = await stored(id);
    expect(row).toMatchObject({ version: 1 });

    expect((await save(id, 9, { strengths: 'third' }, 1)).status).toBe(200);
    const stale = await save(id, 9, { strengths: 'late' }, 1);
    expect(stale.status).toBe(409);
    expect(stale.body.meta).toMatchObject({ currentVersion: 2 });
    const resend = await save(id, 9, { strengths: 'third' }, 1);
    expect(resend.status).toBe(200);
    expect(resend.body.step.version).toBe(2);
    expect((await save(id, 9, { strengths: 'third' }, 1, secondAdmin.token)).status).toBe(409);
    expect((await stored(id))[0]).toMatchObject({ version: 2, data: expect.objectContaining({ strengths: 'third' }) });
  });

  it('BR-336e: unknown fields, unknown codes, impossible dates and step 12 or 0 are 422', async () => {
    const id = await audit();
    const bad: Array<[number, Json]> = [
      [1, { verificationStatus: 'Verified' }],
      [1, { verificationStatus: 'VERIFIED', extra: 1 }],
      [5, { testDate: '2026-02-30' }],
      [8, { evidence: [{ relatedStep: 13 }] }],
      [12, { strengths: 'x' }],
      [0, {}],
    ];
    for (const [step, data] of bad) {
      const res = await save(id, step, data);
      expect(res.status, JSON.stringify([step, data])).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect((await call('put', `/${id}/inspection/steps/9`, admin.token).send({ data: {} })).status).toBe(422);
    expect(await stored(id)).toEqual([]);
  });

  it('BR-336f: a choice that belongs to another farm is 422 and nothing is written', async () => {
    const id = await audit(mine);
    const foreignAudit = await audit(other, { start: false });
    const earlier = await pool.query<{ id: string }>(
      `INSERT INTO audits (farmer_id, fiscal_year, quarter, audit_type, scheduled_for, created_by)
       VALUES ($1, '2020-21', 1, 'INTERNAL', '2020-05-01T00:00:00Z', $2) RETURNING id`,
      [mine.farmerId, admin.userId],
    );
    const bad: Array<[number, Json]> = [
      [3, { cropIds: [other.cropId] }],
      [3, { plotId: other.plotId }],
      [3, { waterSource: 'Canal' }],
      [4, { certifications: [{ certificationId: other.certificationId }] }],
      [5, { soilTestId: other.soilTestId }],
      [5, { plotId: other.plotId }],
      [6, { sources: [{ waterSource: 'Open Well 1' }] }],
      [7, { inputUsage: { evidence: { source: 'FARMER_DOCUMENT', id: other.documentId } } }],
      [8, { evidence: [{ document: { source: 'CERTIFICATION', id: other.certificationId } }] }],
      [10, { upcomingAuditId: foreignAudit }],
      [10, { upcomingAuditId: id }],
      [10, { upcomingAuditId: earlier.rows[0]!.id }],
    ];
    for (const [step, data] of bad) {
      const res = await save(id, step, data);
      expect(res.status, JSON.stringify([step, data])).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect(await stored(id)).toEqual([]);

    // No farm named on the audit: any of this farmer's own farms, still nobody else's.
    const noFarm = await audit(mine, { withFarm: false });
    expect((await save(noFarm, 3, { plotId: mine.plotId, cropIds: [mine.cropId] })).status).toBe(200);
    expect((await save(noFarm, 3, { plotId: other.plotId }, 1)).status).toBe(422);
  });

  it('BR-336g: saving every step leaves the farmer\'s own records unchanged', async () => {
    const snapshot = async (): Promise<unknown> =>
      (
        await pool.query(
          `SELECT (SELECT to_jsonb(u) FROM users u WHERE u.id = $1)                 AS u,
                  (SELECT to_jsonb(f) FROM farmers f WHERE f.id = $2)               AS f,
                  (SELECT jsonb_agg(to_jsonb(x)) FROM farms x WHERE x.farmer_id = $2) AS farms,
                  (SELECT jsonb_agg(to_jsonb(p)) FROM plots p WHERE p.farm_id = $3) AS plots,
                  (SELECT jsonb_agg(to_jsonb(c)) FROM certifications c WHERE c.farmer_id = $2) AS certs,
                  (SELECT jsonb_agg(to_jsonb(d)) FROM farmer_documents d WHERE d.farmer_id = $2) AS docs,
                  (SELECT jsonb_agg(to_jsonb(s)) FROM soil_test_records s WHERE s.plot_id = $4) AS soil`,
          [mine.userId, mine.farmerId, mine.farmId, mine.plotId],
        )
      ).rows[0];
    const id = await audit();
    const next = await audit(mine, { start: false });
    const before = await snapshot();
    for (const [step, data] of Object.entries(fullSteps(mine, next))) expect((await save(id, step, data)).status).toBe(200);
    expect(await snapshot()).toEqual(before);
  });

  it('BR-336h: one audit row per save, without the phone number or address; a failed save leaves none', async () => {
    const id = await audit();
    await save(id, 1, { phone: PHONE_ON_VISIT, address: ADDRESS_ON_VISIT, verificationStatus: 'VERIFIED' });
    await save(id, 1, { phone: 'stale' }, 0);
    await save(id, 3, { plotId: other.plotId });
    const rows = await auditRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0].after).toMatchObject({ step: 1, version: 1 });
    expect([...rows[0].changed_fields].sort()).toEqual(['address', 'phone', 'verificationStatus']);
    expect(JSON.stringify(rows)).not.toContain(PHONE_ON_VISIT);
    expect(JSON.stringify(rows)).not.toContain(ADDRESS_ON_VISIT);
  });

  it('BR-336i: unfinished steps are returned as a warning; ten scores still complete the audit', async () => {
    const id = await audit();
    const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect((await read(id)).body.unfinishedSteps).toEqual(all);
    const saved = await save(id, 9, { overallAssessment: 'COMPLIANT' });
    expect(saved.body.unfinishedSteps).toEqual(all.filter((s) => s !== 9));
    await save(id, 1, { notes: 'started' });
    const mid = await read(id);
    expect(mid.body.steps[0]).toMatchObject({ state: 'IN_PROGRESS', missingFields: ['verificationStatus'] });
    expect(mid.body.steps[1]).toMatchObject({ state: 'NOT_STARTED', version: 0, data: null });

    const half = ratingCategoryCodes.slice(0, 5).map((categoryCode) => ({ categoryCode, score: 8 }));
    await call('put', `/${id}/scores`, admin.token).send({ scores: half });
    expect((await read(id)).body.steps[11]).toMatchObject({ step: 12, state: 'IN_PROGRESS', missingFields: ratingCategoryCodes.slice(5) });
    const refused = await call('post', `/${id}/complete`, admin.token).send({});
    expect(refused.body.code).toBe('AUDIT_INCOMPLETE');
    await call('put', `/${id}/scores`, admin.token).send({ scores: ratingCategoryCodes.map((categoryCode) => ({ categoryCode, score: 8 })) });
    const done = await call('post', `/${id}/complete`, admin.token).send({});
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'COMPLETED', totalScore: 80, maxScore: 100 });
    expect((await read(id)).body.unfinishedSteps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10, 11]);
  });

  it('BR-336j: the farm\'s own data comes from the real tables, and is null without its source permission', async () => {
    const id = await audit();
    const { context } = (await read(id)).body;
    expect(context.contact).toMatchObject({ phone: mine.mobile, address: expect.stringContaining('Recorded address') });
    expect(context.farms).toEqual([expect.objectContaining({ id: mine.farmId, name: 'BR-336 Farm', surveyNumber: 'SF-1', areaAcres: 2.5, waterSources: ['Borewell'] })]);
    expect(context.plots).toEqual([expect.objectContaining({ id: mine.plotId, name: 'Plot one' })]);
    expect(context.crops).toEqual([expect.objectContaining({ id: mine.cropId })]);
    expect(context.certifications).toEqual([expect.objectContaining({ id: mine.certificationId, certType: 'PGS', issuedOn: '2026-01-01', expiresOn: '2027-01-01' })]);
    expect(context.soilTests).toEqual([expect.objectContaining({ id: mine.soilTestId, plotId: mine.plotId, testDate: '2026-05-01', ph: 6.5 })]);
    expect(context.documents).toEqual([expect.objectContaining({ id: mine.documentId, docType: 'FARM_DOC' })]);
    expect(JSON.stringify(context)).not.toContain(other.farmId);

    const limited = (await read(id, farmerAdmin.token)).body.context;
    expect(limited.certifications).toBeNull(); // certification.view is not a Farmer Admin permission
    expect(limited.soilTests).toHaveLength(1);
    expect(limited.contact).not.toBeNull();
    expect(JSON.stringify(limited)).not.toContain('storage');
  });

  it('BR-336k: step 10 links an audit made by the existing endpoint, which keeps one audit per quarter', async () => {
    const id = await audit();
    const at = `${year}-08-10T06:00:00Z`;
    const body = { farmerId: mine.farmerId, farmId: mine.farmId, auditType: 'INTERNAL', scheduledFor: at };
    const next = await call('post', '', admin.token).send(body);
    expect(next.status).toBe(201);
    expect((await read(id)).body.context.upcomingAudits).toContainEqual(expect.objectContaining({ id: next.body.id, scheduledFor: new Date(at).toISOString() }));
    expect((await save(id, 10, { upcomingAuditId: next.body.id })).status).toBe(200);
    const taken = await call('post', '', admin.token).send(body);
    expect(taken.body.code).toBe('AUDIT_QUARTER_TAKEN');
  });

  it('BR-336l: step 11 attaches only the caller\'s own AUDIT_REPORT upload to the audit', async () => {
    const id = await audit();
    const upload = async (key: string, by: string): Promise<string> => {
      const uploadId = newId();
      uploads.push(uploadId);
      await pool.query(
        `INSERT INTO uploads (id, storage_key, bucket, mime_type, size_bytes, uploaded_by) VALUES ($1, $2, 'b', 'application/pdf', 5, $3)`,
        [uploadId, key, by],
      );
      return key;
    };
    const own = await upload(`audit_report/${newId()}.pdf`, admin.userId);
    const foreign = await upload(`audit_report/${newId()}.pdf`, secondAdmin.userId);
    const wrongPurpose = await upload(`certificate/${newId()}.pdf`, admin.userId);
    for (const reportStorageKey of [foreign, wrongPurpose, 'audit_report/none.pdf']) {
      expect((await call('put', `/${id}/inspection/steps/11`, admin.token).send({ expectedVersion: 0, data: {}, reportStorageKey })).status).toBe(422);
    }
    expect((await call('put', `/${id}/inspection/steps/9`, admin.token).send({ expectedVersion: 0, data: {}, reportStorageKey: own })).status).toBe(422);
    expect(await stored(id)).toEqual([]);
    const ok = await call('put', `/${id}/inspection/steps/11`, admin.token).send({ expectedVersion: 0, data: {}, reportStorageKey: own });
    expect(ok.status).toBe(200);
    expect((await call('get', `/${id}`, admin.token)).body.reportUpload).toMatchObject({ mimeType: 'application/pdf' });
    expect(JSON.stringify(await stored(id))).not.toContain('audit_report/');
  });

  it('BR-336m: the tier for ten saved scores comes from the server\'s bands; before that there is none', async () => {
    const id = await audit();
    expect((await read(id)).body).toMatchObject({ provisionalTier: null });
    const all = ratingCategoryCodes.map((categoryCode) => ({ categoryCode, score: 8 }));
    await call('put', `/${id}/scores`, admin.token).send({ scores: all.slice(0, 9) });
    expect((await read(id)).body.provisionalTier).toBeNull();
    await call('put', `/${id}/scores`, admin.token).send({ scores: all.slice(9) });
    const provisional = (await read(id)).body.provisionalTier;
    expect(provisional).toEqual(expect.any(String));
    const done = await call('post', `/${id}/complete`, admin.token).send({});
    expect(done.body.tier).toBe(provisional);
  });

  it('BR-336n: the compliance summary counts this year\'s audits by status', async () => {
    const open = await audit(mine, { start: false });
    const counts = async () =>
      (await call('get', `/compliance?fiscalYear=${year}-${String((year + 1) % 100).padStart(2, '0')}&zoneId=${zoneA}`, admin.token)).body.counts;
    expect(await counts()).toMatchObject({ scheduledAudits: 1, inProgressAudits: 0, completedAudits: 0 });
    await call('post', `/${open}/start`, admin.token).send({});
    expect(await counts()).toMatchObject({ scheduledAudits: 0, inProgressAudits: 1, completedAudits: 0 });
    await call('put', `/${open}/scores`, admin.token).send({ scores: ratingCategoryCodes.map((categoryCode) => ({ categoryCode, score: 5 })) });
    await call('post', `/${open}/complete`, admin.token).send({});
    expect(await counts()).toMatchObject({ scheduledAudits: 0, inProgressAudits: 0, completedAudits: 1 });
  });
});
