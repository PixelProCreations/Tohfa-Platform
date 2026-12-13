/**
 * BR-272 PostgreSQL + HTTP integration tests:
 *  - BR-272a/c/d/e/f: end-to-end signed upload, M4A probe, privacy, V10 RBAC
 *    (`farmer.diary.voice_note.listen`), audit safety, and dynamic config (V1).
 *  - BR-272g: migration 0235 Up / Down / Up inside a rolled-back transaction.
 */
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { splitSections } from '../../db/migrationFiles.js';
import { pool } from '../../db/pool.js';
import { MIGRATIONS_DIR } from '../../paths.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import {
  insertCrop,
  insertFarmerWithPlot,
  plantFarmCrop,
  randomMobile,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { describeIfDatabase, newId } from '../../test/factories.js';

function u32(n: number): Buffer {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'ascii'), body]);
}

function buildValidM4a(durationSeconds: number): Buffer {
  const timescale = 1000;
  const durationUnits = Math.round(durationSeconds * timescale);
  const ftyp = box('ftyp', Buffer.from('M4A \x00\x00\x00\x00M4A mp42', 'latin1'));
  const mvhd = box(
    'mvhd',
    Buffer.from([0, 0, 0, 0]),
    u32(0),
    u32(0),
    u32(timescale),
    u32(durationUnits),
    Buffer.alloc(76),
  );
  const hdlr = box('hdlr', Buffer.from([0, 0, 0, 0]), u32(0), Buffer.from('soun', 'ascii'), Buffer.alloc(12));
  const moov = box('moov', mvhd, box('trak', box('mdia', hdlr)));
  const mdat = box('mdat', Buffer.from([1, 2, 3, 4]));
  return Buffer.concat([ftyp, moov, mdat]);
}

const TABLES = ['diary_entries', 'uploads', 'system_config', 'role_permissions', 'farmers', 'plots', 'farm_crops'];

describeIfDatabase('BR-272 PostgreSQL + HTTP integration', () => {
  let ready = false;
  let server: Server;

  let zoneAId: string;
  let zoneBId: string;
  let whAId: string;
  let whBId: string;

  let farmerAId: string;
  let farmerAUserId: string;
  let plotAId: string;

  let farmerBId: string;
  let farmerBUserId: string;

  let superAdminUserId: string;
  let tohfaAdminUserId: string;
  let farmerAdminUserId: string;
  let mainWhAdminUserId: string;
  let subWhAdminUserId: string;
  let customerUserId: string;
  let customerId: string;

  const createdUploadKeys: string[] = [];

  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
    if (!ready) return;
    await requireTestDatabaseName(pool);

    const app = createApp();
    server = app.listen(0);

    const tag = newId().slice(0, 8);
    whAId = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (code, name, type, city) VALUES ($1, $2, 'MAIN', 'Ooty') RETURNING id`,
        [`VN-WHA-${tag}`, `Voice Note WH A ${tag}`],
      )
    ).rows[0]!.id;
    whBId = (
      await pool.query<{ id: string }>(
        `INSERT INTO warehouses (code, name, type, city) VALUES ($1, $2, 'SUB', 'Coonoor') RETURNING id`,
        [`VN-WHB-${tag}`, `Voice Note WH B ${tag}`],
      )
    ).rows[0]!.id;
    zoneAId = (
      await pool.query<{ id: string }>(
        `INSERT INTO zones (code, name, warehouse_id) VALUES ($1, $2, $3) RETURNING id`,
        [`VN-ZA-${tag}`, `Voice Note Zone A ${tag}`, whAId],
      )
    ).rows[0]!.id;
    zoneBId = (
      await pool.query<{ id: string }>(
        `INSERT INTO zones (code, name, warehouse_id) VALUES ($1, $2, $3) RETURNING id`,
        [`VN-ZB-${tag}`, `Voice Note Zone B ${tag}`, whBId],
      )
    ).rows[0]!.id;

    const cropId = await insertCrop(pool);
    const fa = await insertFarmerWithPlot(pool);
    await pool.query(`UPDATE farmers SET zone_id = $1 WHERE id = $2`, [zoneAId, fa.farmerId]);
    const faPlanted = await plantFarmCrop(pool, fa.farmerId, cropId, 'GROWING');
    farmerAId = fa.farmerId;
    farmerAUserId = fa.userId;
    plotAId = faPlanted.plotId;

    const fb = await insertFarmerWithPlot(pool);
    await pool.query(`UPDATE farmers SET zone_id = $1 WHERE id = $2`, [zoneBId, fb.farmerId]);
    farmerBId = fb.farmerId;
    farmerBUserId = fb.userId;

    const insertAdminUser = async (name: string) =>
      (
        await pool.query<{ id: string }>(
          `INSERT INTO users (full_name, mobile, user_type, status) VALUES ($1, $2, 'ADMIN', 'ACTIVE') RETURNING id`,
          [name, randomMobile()],
        )
      ).rows[0]!.id;

    superAdminUserId = await insertAdminUser(`VN SA ${tag}`);
    tohfaAdminUserId = await insertAdminUser(`VN TA ${tag}`);
    farmerAdminUserId = await insertAdminUser(`VN FA ${tag}`);
    mainWhAdminUserId = await insertAdminUser(`VN MWH ${tag}`);
    subWhAdminUserId = await insertAdminUser(`VN SWH ${tag}`);

    customerUserId = (
      await pool.query<{ id: string }>(
        `INSERT INTO users (full_name, mobile, user_type, status) VALUES ($1, $2, 'CUSTOMER', 'ACTIVE') RETURNING id`,
        [`VN Cust ${tag}`, randomMobile()],
      )
    ).rows[0]!.id;
    customerId = (
      await pool.query<{ id: string }>(
        `INSERT INTO customers (user_id, customer_code) VALUES ($1, $2) RETURNING id`,
        [customerUserId, `VN-C-${tag}`],
      )
    ).rows[0]!.id;
  });

  afterAll(async () => {
    if (!ready) return;
    await pool.query(`UPDATE system_config SET value = '60'::jsonb WHERE key = 'diary.voice_note_max_seconds'`).catch(() => undefined);
    server?.close();
    for (const k of createdUploadKeys) {
      await defaultBlobStorage.delete(k).catch(() => undefined);
    }
  });

  function tokenForFarmer(userId: string, farmerId: string) {
    return signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
  }

  async function signAndUploadAudio(userToken: string, seconds: number): Promise<{ id: string; storageKey: string }> {
    const audio = buildValidM4a(seconds);
    const signRes = await request(server)
      .post('/v1/uploads/sign')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ purpose: 'DIARY_VOICE_NOTE', contentType: 'audio/mp4', sizeBytes: audio.length, fileName: 'clip.html' });
    expect(signRes.status, JSON.stringify(signRes.body)).toBe(201);
    const signed = signRes.body as { id: string; uploadUrl: string; storageKey: string };
    createdUploadKeys.push(signed.storageKey);

    const uploadPath = new URL(signed.uploadUrl).pathname;
    const putRes = await request(server)
      .put(uploadPath)
      .set('Content-Type', 'audio/mp4')
      .send(audio);
    expect(putRes.status, JSON.stringify(putRes.body)).toBe(201);
    return { id: signed.id, storageKey: signed.storageKey };
  }

  it('BR-272a: registration-scoped applicant sibling rejects DIARY_VOICE_NOTE with 403', async (ctx) => {
    if (!ready) return ctx.skip();
    const appRowId = (
      await pool.query<{ id: string }>(
        `INSERT INTO farmer_applications (full_name, mobile, zone_id, status, is_draft) VALUES ('VN App', $1, $2, 'SUBMITTED', true) RETURNING id`,
        [randomMobile(), zoneAId],
      )
    ).rows[0]!.id;

    const res = await request(server)
      .post(`/v1/farmers/applications/${appRowId}/uploads/sign`)
      .send({ purpose: 'DIARY_VOICE_NOTE', contentType: 'audio/mp4', sizeBytes: 1024 });
    expect(res.status).toBe(403);
  });

  it('BR-272c / BR-272d / BR-272e: full private lifecycle, serving headers, V10 warehouse redaction, legacy isolation & audit', async (ctx) => {
    if (!ready) return ctx.skip();

    const fAToken = tokenForFarmer(farmerAUserId, farmerAId);
    const fBToken = tokenForFarmer(farmerBUserId, farmerBId);
    const saToken = signAccessToken({ sub: superAdminUserId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null });
    const taToken = signAccessToken({ sub: tohfaAdminUserId, roles: [{ code: RoleCode.TOHFA_ADMIN }], farmerId: null, customerId: null });
    const faInZoneToken = signAccessToken({ sub: farmerAdminUserId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: zoneAId }], farmerId: null, customerId: null });
    const faOutZoneToken = signAccessToken({ sub: farmerAdminUserId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: zoneBId }], farmerId: null, customerId: null });
    const mwhToken = signAccessToken({ sub: mainWhAdminUserId, roles: [{ code: RoleCode.MAIN_WH_ADMIN }], farmerId: null, customerId: null });
    const swhToken = signAccessToken({ sub: subWhAdminUserId, roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: whAId }], farmerId: null, customerId: null });
    const custToken = signAccessToken({ sub: customerUserId, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId });

    const up1 = await signAndUploadAudio(fAToken, 24.4);
    const createRes = await request(server)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${fAToken}`)
      .send({
        plotId: plotAId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityFields: { irrigationMethod: 'DRIP' },
        activityOn: '2026-08-15',
        voiceNoteUploadId: up1.id,
      });
    expect(createRes.status, JSON.stringify(createRes.body)).toBe(201);
    const entryId = createRes.body.id as string;
    expect(createRes.body.voiceNoteDurationS).toBe(24);
    expect(createRes.body.voiceNoteUrl).toContain('sig=');
    expect(JSON.stringify(createRes.body)).not.toContain('voiceNoteKey');

    // Duplicate upload attach on a second entry -> 422
    const dupRes = await request(server)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${fAToken}`)
      .send({
        plotId: plotAId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 15,
        activityFields: { irrigationMethod: 'DRIP' },
        activityOn: '2026-08-15',
        voiceNoteUploadId: up1.id,
      });
    expect(dupRes.status).toBe(422);
    expect(dupRes.body.errors?.['body.voiceNoteUploadId']).toBeDefined();

    // Farmer GET + serving route headers & tamper check
    const getRes = await request(server)
      .get(`/v1/farmers/me/diary/entries/${entryId}`)
      .set('Authorization', `Bearer ${fAToken}`);
    expect(getRes.status).toBe(200);
    const signedUrl = new URL(getRes.body.voiceNoteUrl as string);
    const audioFetch = await request(server).get(`${signedUrl.pathname}${signedUrl.search}`);
    expect(audioFetch.status).toBe(200);
    expect(audioFetch.headers['content-type']).toBe('audio/mp4');
    expect(audioFetch.headers['cache-control']).toBe('private, no-store');

    const tampered = await request(server).get(`${signedUrl.pathname}${signedUrl.search}tampered`);
    expect(tampered.status).toBe(404);

    // List summary has voiceNoteDurationS, never voiceNoteUrl or voiceNoteKey
    const listRes = await request(server)
      .get('/v1/farmers/me/diary/entries?month=2026-08')
      .set('Authorization', `Bearer ${fAToken}`);
    expect(listRes.status).toBe(200);
    const item = listRes.body.items.find((x: { id: string }) => x.id === entryId);
    expect(item.voiceNoteDurationS).toBe(24);
    expect(item.voiceNoteUrl).toBeUndefined();
    expect(JSON.stringify(listRes.body)).not.toContain('voiceNoteKey');

    // Another farmer gets 404; customer gets 403
    expect(
      (await request(server).get(`/v1/farmers/me/diary/entries/${entryId}`).set('Authorization', `Bearer ${fBToken}`)).status,
    ).toBe(404);
    expect(
      (await request(server).get(`/v1/farmers/me/diary/entries/${entryId}`).set('Authorization', `Bearer ${custToken}`)).status,
    ).toBe(403);

    // V10: SUPER_ADMIN, TOHFA_ADMIN, in-zone FARMER_ADMIN see voice note; out-of-zone FA -> 404; WH admins get nulls!
    for (const [label, tok] of [
      ['SUPER_ADMIN', saToken],
      ['TOHFA_ADMIN', taToken],
      ['FARMER_ADMIN_IN_ZONE', faInZoneToken],
    ] as const) {
      const aGet = await request(server)
        .get(`/v1/admin/farmers/${farmerAId}/diary/entries/${entryId}`)
        .set('Authorization', `Bearer ${tok}`);
      expect(aGet.status, label).toBe(200);
      expect(aGet.body.voiceNoteDurationS, label).toBe(24);
      expect(aGet.body.voiceNoteUrl, label).toContain('sig=');
    }

    expect(
      (await request(server).get(`/v1/admin/farmers/${farmerAId}/diary/entries/${entryId}`).set('Authorization', `Bearer ${faOutZoneToken}`)).status,
    ).toBe(404);

    for (const [label, whTok] of [
      ['MAIN_WH_ADMIN', mwhToken],
      ['SUB_WH_ADMIN', swhToken],
    ] as const) {
      const whGet = await request(server)
        .get(`/v1/admin/farmers/${farmerAId}/diary/entries/${entryId}`)
        .set('Authorization', `Bearer ${whTok}`);
      expect(whGet.status, label).toBe(200);
      expect(whGet.body.voiceNoteUrl, label).toBeNull();
      expect(whGet.body.voiceNoteDurationS, label).toBeNull();

      const whList = await request(server)
        .get(`/v1/admin/farmers/${farmerAId}/diary/entries?month=2026-08`)
        .set('Authorization', `Bearer ${whTok}`);
      expect(whList.status, label).toBe(200);
      const whItem = whList.body.items.find((x: { id: string }) => x.id === entryId);
      expect(whItem.voiceNoteDurationS, label).toBeNull();
    }

    // BR-272e: admin on-behalf refuses voiceNoteUploadId; admin notes edit logs audit image without URL/key
    const adminCreateVoice = await request(server)
      .post(`/v1/admin/farmers/${farmerAId}/diary/entries`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        plotId: plotAId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 20,
        activityFields: { irrigationMethod: 'DRIP' },
        activityOn: '2026-08-15',
        voiceNoteUploadId: up1.id,
      });
    expect(adminCreateVoice.status).toBe(422);

    const adminPatchNotes = await request(server)
      .patch(`/v1/admin/farmers/${farmerAId}/diary/entries/${entryId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ notes: 'Admin edited notes safely' });
    expect(adminPatchNotes.status).toBe(200);

    const auditRow = (
      await pool.query<{ before: unknown; after: unknown }>(
        `SELECT before, after FROM audit_log WHERE entity_type = 'diary_entry' AND entity_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [entryId],
      )
    ).rows[0]!;
    const auditText = JSON.stringify(auditRow);
    expect(auditText).toContain(up1.id);
    expect(auditText).not.toContain('http');
    expect(auditText).not.toContain('diary_voice_note/');

    // Legacy row (voice_note_key set directly in SQL, no upload_id) -> null / null
    const legacyId = (
      await pool.query<{ id: string }>(
        `INSERT INTO diary_entries (farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, minutes, activity_on, voice_note_key, voice_note_duration_s)
         VALUES ($1, $2, (SELECT id FROM farm_crops WHERE plot_id = $2 LIMIT 1), 'water_mgmt', 'water_mgmt.irrigation', 15, '2026-08-14', 'diary_voice_note/legacy.m4a', 19)
         RETURNING id`,
        [farmerAId, plotAId],
      )
    ).rows[0]!.id;
    const legacyGet = await request(server)
      .get(`/v1/farmers/me/diary/entries/${legacyId}`)
      .set('Authorization', `Bearer ${fAToken}`);
    expect(legacyGet.status).toBe(200);
    expect(legacyGet.body.voiceNoteUrl).toBeNull();
    expect(legacyGet.body.voiceNoteDurationS).toBeNull();

    // Soft-deleted entry -> 404 + absent from list
    expect(
      (await request(server).delete(`/v1/farmers/me/diary/entries/${entryId}`).set('Authorization', `Bearer ${fAToken}`)).status,
    ).toBe(204);
    expect(
      (await request(server).get(`/v1/farmers/me/diary/entries/${entryId}`).set('Authorization', `Bearer ${fAToken}`)).status,
    ).toBe(404);
    const listAfterDel = await request(server)
      .get('/v1/farmers/me/diary/entries?month=2026-08')
      .set('Authorization', `Bearer ${fAToken}`);
    expect(listAfterDel.body.items.some((x: { id: string }) => x.id === entryId)).toBe(false);
  });

  it('BR-272f: GET /config/farmer returns diaryVoiceNoteMaxSeconds; V1 editable 5..180 enforces sign + attach cap & falls back to 60', async (ctx) => {
    if (!ready) return ctx.skip();

    const fAToken = tokenForFarmer(farmerAUserId, farmerAId);
    const saToken = signAccessToken({ sub: superAdminUserId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null });

    const cfg0 = await request(server).get('/v1/config/farmer').set('Authorization', `Bearer ${fAToken}`);
    expect(cfg0.status).toBe(200);
    expect(cfg0.body.diaryVoiceNoteMaxSeconds).toBe(60);

    // V1 bounds: 4 and 181 rejected, 90 accepted
    expect(
      (
        await request(server)
          .patch('/v1/admin/system-config/diary.voice_note_max_seconds')
          .set('Authorization', `Bearer ${saToken}`)
          .send({ value: 4 })
      ).status,
    ).toBe(422);
    expect(
      (
        await request(server)
          .patch('/v1/admin/system-config/diary.voice_note_max_seconds')
          .set('Authorization', `Bearer ${saToken}`)
          .send({ value: 181 })
      ).status,
    ).toBe(422);
    const set90 = await request(server)
      .patch('/v1/admin/system-config/diary.voice_note_max_seconds')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ value: 90 });
    expect(set90.status, JSON.stringify(set90.body)).toBe(200);

    const cfg90 = await request(server).get('/v1/config/farmer').set('Authorization', `Bearer ${fAToken}`);
    expect(cfg90.body.diaryVoiceNoteMaxSeconds).toBe(90);

    // Lower to 30 -> 30*32768 + 1 byte refused at sign; 45s file refused at attach
    await pool.query(`UPDATE system_config SET value = '30'::jsonb WHERE key = 'diary.voice_note_max_seconds'`);
    const overCapSign = await request(server)
      .post('/v1/uploads/sign')
      .set('Authorization', `Bearer ${fAToken}`)
      .send({ purpose: 'DIARY_VOICE_NOTE', contentType: 'audio/mp4', sizeBytes: 30 * 32768 + 1 });
    expect(overCapSign.status).toBe(422);

    const u45 = await signAndUploadAudio(fAToken, 45);
    const create45 = await request(server)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${fAToken}`)
      .send({
        plotId: plotAId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 10,
        activityFields: { irrigationMethod: 'DRIP' },
        activityOn: '2026-08-15',
        voiceNoteUploadId: u45.id,
      });
    expect(create45.status).toBe(422);
    expect(create45.body.errors?.['body.voiceNoteUploadId']).toBeDefined();

    // Deleting row falls back to 60 cleanly (tested in rolled-back check or temporarily restore after)
    await pool.query(`DELETE FROM system_config WHERE key = 'diary.voice_note_max_seconds'`);
    const cfgFallback = await request(server).get('/v1/config/farmer').set('Authorization', `Bearer ${fAToken}`);
    expect(cfgFallback.body.diaryVoiceNoteMaxSeconds).toBe(60);
    await pool.query(
      `INSERT INTO system_config (key, value, data_type, description) VALUES ('diary.voice_note_max_seconds', '60'::jsonb, 'number', 'BR-272 restored') ON CONFLICT (key) DO UPDATE SET value = '60'::jsonb`,
    );
  });

  it('BR-272g: migration 0235 Up/Down/Up cleanly applies in a rolled-back transaction without modifying existing rows', async (ctx) => {
    if (!ready) return ctx.skip();

    const rawSql = readFileSync(join(MIGRATIONS_DIR, '0235_diary_voice_note.sql'), 'utf8');
    const sections = splitSections(rawSql);
    expect(sections.up.toUpperCase()).not.toContain('UPDATE ');
    expect(sections.up.toUpperCase()).not.toContain('DELETE ');

    const client: pg.PoolClient = await pool.connect();
    try {
      await requireTestDatabaseName(client);
      await client.query('BEGIN');
      expect(sections.down).not.toBeNull();
      await client.query(sections.down!);
      await client.query(sections.up);
      const col = await client.query(
        `SELECT is_nullable FROM information_schema.columns WHERE table_name = 'diary_entries' AND column_name = 'voice_note_upload_id'`,
      );
      expect(col.rows[0]?.is_nullable).toBe('YES');
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });
});
