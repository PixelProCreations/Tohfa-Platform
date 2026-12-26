/**
 * BR-336 — SQL of the audit inspection. The ONLY table written here is audit_inspection_steps:
 * the farmer's profile, farm, plots, certificates, soil tests and documents are read, never
 * written, on purpose (rule 7).
 *
 * "The audited farm" is audits.farm_id. An audit may name no farm; then it covers the farmer's live
 * farms, so `farmIds` is resolved once and every other read is confined to it.
 */
import type { Executor } from '../../db/pool.js';
import type { AnyStepData, DocumentRef, InspectionContext, StoredStep } from './audit-inspection.schema.js';

export interface StoredStepRow {
  step: StoredStep;
  data: AnyStepData;
  version: number;
  savedBy: string;
  savedByName: string;
  savedAt: Date;
}

/** Farm documents and certificates only: identity and bank proofs are not inspection evidence. */
const EVIDENCE_DOC_TYPES = ['FARM_DOC', 'CERTIFICATE'];

const num = (value: string | number | null): number | null => (value === null ? null : Number(value));
const joined = (parts: Array<string | null>): string | null => {
  const present = parts.filter((part): part is string => part !== null && part.trim() !== '');
  return present.length === 0 ? null : present.join(', ');
};

async function exists(tx: Executor, sql: string, params: unknown[]): Promise<boolean> {
  return (await tx.query(sql, params)).rows.length > 0;
}

export const auditInspectionRepo = {
  async findSteps(tx: Executor, auditId: string): Promise<StoredStepRow[]> {
    const result = await tx.query<{
      step: number;
      data: AnyStepData;
      version: number;
      saved_by: string;
      saved_by_name: string;
      saved_at: Date;
    }>(
      `SELECT s.step, s.data, s.version, s.saved_by, u.full_name AS saved_by_name, s.saved_at
         FROM audit_inspection_steps s
         JOIN users u ON u.id = s.saved_by
        WHERE s.audit_id = $1
        ORDER BY s.step`,
      [auditId],
    );
    return result.rows.map((row) => ({
      step: Number(row.step) as StoredStep,
      data: row.data,
      version: row.version,
      savedBy: row.saved_by,
      savedByName: row.saved_by_name,
      savedAt: row.saved_at,
    }));
  },

  /** The caller holds the audit row lock and has compared versions. */
  async saveStep(tx: Executor, auditId: string, step: StoredStep, data: AnyStepData, savedBy: string): Promise<void> {
    await tx.query(
      `INSERT INTO audit_inspection_steps (audit_id, step, data, saved_by)
       VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (audit_id, step) DO UPDATE SET
         data = EXCLUDED.data, version = audit_inspection_steps.version + 1,
         saved_by = EXCLUDED.saved_by, saved_at = now()`,
      [auditId, step, JSON.stringify(data), savedBy],
    );
  },

  async auditedFarmIds(tx: Executor, audit: { farmId: string | null; farmerId: string }): Promise<string[]> {
    if (audit.farmId !== null) return [audit.farmId];
    const result = await tx.query<{ id: string }>(
      `SELECT id FROM farms WHERE farmer_id = $1 AND deleted_at IS NULL ORDER BY is_primary DESC, created_at, id`,
      [audit.farmerId],
    );
    return result.rows.map((row) => row.id);
  },

  // ----- does a chosen id belong to the audited farm? -----------------------

  plotBelongs(tx: Executor, plotId: string, farmIds: string[]): Promise<boolean> {
    return exists(tx, `SELECT 1 FROM plots WHERE id = $1 AND farm_id = ANY($2::uuid[]) AND deleted_at IS NULL`, [plotId, farmIds]);
  },

  async cropsBelong(tx: Executor, cropIds: string[], farmIds: string[]): Promise<boolean> {
    const result = await tx.query<{ n: number }>(
      `SELECT count(DISTINCT fc.crop_id)::int AS n
         FROM farm_crops fc JOIN plots p ON p.id = fc.plot_id
        WHERE fc.crop_id = ANY($1::uuid[]) AND p.farm_id = ANY($2::uuid[])
          AND fc.deleted_at IS NULL AND p.deleted_at IS NULL`,
      [cropIds, farmIds],
    );
    return Number(result.rows[0]?.n) === new Set(cropIds).size;
  },

  waterSourceBelongs(tx: Executor, value: string, farmIds: string[]): Promise<boolean> {
    return exists(tx, `SELECT 1 FROM farms WHERE id = ANY($2::uuid[]) AND $1 = ANY(water_sources)`, [value, farmIds]);
  },

  /** A certificate names a farm or only its farmer; one naming ANOTHER farm is not this farm's. */
  certificationBelongs(tx: Executor, id: string, farmerId: string, farmIds: string[]): Promise<boolean> {
    return exists(
      tx,
      `SELECT 1 FROM certifications
        WHERE id = $1 AND farmer_id = $2 AND deleted_at IS NULL AND (farm_id IS NULL OR farm_id = ANY($3::uuid[]))`,
      [id, farmerId, farmIds],
    );
  },

  soilTestBelongs(tx: Executor, id: string, farmIds: string[]): Promise<boolean> {
    return exists(
      tx,
      `SELECT 1 FROM soil_test_records s JOIN plots p ON p.id = s.plot_id
        WHERE s.id = $1 AND p.farm_id = ANY($2::uuid[]) AND p.deleted_at IS NULL`,
      [id, farmIds],
    );
  },

  documentBelongs(tx: Executor, doc: DocumentRef, farmerId: string, farmIds: string[]): Promise<boolean> {
    if (doc.source === 'CERTIFICATION') return auditInspectionRepo.certificationBelongs(tx, doc.id, farmerId, farmIds);
    if (doc.source === 'SOIL_TEST') return auditInspectionRepo.soilTestBelongs(tx, doc.id, farmIds);
    return exists(
      tx,
      `SELECT 1 FROM farmer_documents WHERE id = $1 AND farmer_id = $2 AND deleted_at IS NULL AND doc_type = ANY($3::text[])`,
      [doc.id, farmerId, EVIDENCE_DOC_TYPES],
    );
  },

  /** A live audit of the same farmer, later than the one being inspected. */
  upcomingAuditBelongs(tx: Executor, id: string, auditId: string): Promise<boolean> {
    return exists(
      tx,
      `SELECT 1 FROM audits n JOIN audits a ON a.id = $2
        WHERE n.id = $1 AND n.farmer_id = a.farmer_id AND n.status <> 'CANCELLED' AND n.scheduled_for > a.scheduled_for`,
      [id, auditId],
    );
  },

  // ----- what the steps show -------------------------------------------------

  async contact(tx: Executor, farmerId: string): Promise<InspectionContext['contact']> {
    const row = (
      await tx.query<Record<'mobile' | 'l1' | 'l2' | 'village' | 'taluk' | 'district' | 'pincode' | 'farming_type', string | null>>(
        `SELECT u.mobile, f.address_line1 AS l1, f.address_line2 AS l2, f.village, f.taluk, f.district, f.pincode, f.farming_type
           FROM farmers f JOIN users u ON u.id = f.user_id WHERE f.id = $1`,
        [farmerId],
      )
    ).rows[0]!;
    return {
      phone: row.mobile ?? '',
      address: joined([row.l1, row.l2, row.village, row.taluk, row.district, row.pincode]),
      farmingType: row.farming_type,
    };
  },

  async farms(tx: Executor, farmIds: string[]): Promise<InspectionContext['farms']> {
    const result = await tx.query<{
      id: string;
      name: string;
      survey_number: string | null;
      village: string | null;
      taluk: string | null;
      district: string | null;
      centroid_lat: string | null;
      centroid_lng: string | null;
      area_acres: string | null;
      water_sources: string[];
    }>(
      `SELECT id, name, survey_number, village, taluk, district, centroid_lat, centroid_lng, area_acres, water_sources
         FROM farms WHERE id = ANY($1::uuid[]) ORDER BY is_primary DESC, created_at, id`,
      [farmIds],
    );
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      surveyNumber: row.survey_number,
      location: joined([row.village, row.taluk, row.district]),
      latitude: num(row.centroid_lat),
      longitude: num(row.centroid_lng),
      areaAcres: num(row.area_acres),
      waterSources: row.water_sources,
    }));
  },

  /** Every live farm of the farmer, whichever one is audited: the design's Farms and Total Area. */
  async farmTotals(tx: Executor, farmerId: string): Promise<{ farmCount: number; totalAreaAcres: number }> {
    const row = (
      await tx.query<{ n: number; area: string }>(
        `SELECT count(*)::int AS n, COALESCE(sum(area_acres), 0)::text AS area
           FROM farms WHERE farmer_id = $1 AND deleted_at IS NULL`,
        [farmerId],
      )
    ).rows[0]!;
    return { farmCount: row.n, totalAreaAcres: Number(row.area) };
  },

  async plots(tx: Executor, farmIds: string[]): Promise<InspectionContext['plots']> {
    const result = await tx.query<{ id: string; farm_id: string; name: string; area_acres: string | null; irrigation_type: string | null }>(
      `SELECT id, farm_id, name, area_acres, irrigation_type FROM plots
        WHERE farm_id = ANY($1::uuid[]) AND deleted_at IS NULL ORDER BY name, id`,
      [farmIds],
    );
    return result.rows.map((row) => ({
      id: row.id,
      farmId: row.farm_id,
      name: row.name,
      areaAcres: num(row.area_acres),
      irrigationType: row.irrigation_type,
    }));
  },

  async crops(tx: Executor, farmIds: string[]): Promise<InspectionContext['crops']> {
    const result = await tx.query<{ id: string; name: string; name_ta: string | null }>(
      `SELECT DISTINCT c.id, c.name, c.name_ta
         FROM farm_crops fc JOIN plots p ON p.id = fc.plot_id JOIN crop_master c ON c.id = fc.crop_id
        WHERE p.farm_id = ANY($1::uuid[]) AND fc.deleted_at IS NULL AND p.deleted_at IS NULL
        ORDER BY c.name, c.id`,
      [farmIds],
    );
    return result.rows.map((row) => ({ id: row.id, name: row.name, nameTa: row.name_ta }));
  },

  async certifications(tx: Executor, farmerId: string, farmIds: string[]): Promise<NonNullable<InspectionContext['certifications']>> {
    const result = await tx.query<{
      id: string;
      cert_type: 'PGS' | 'NPOP' | 'OTHER';
      custom_type_name: string | null;
      cert_number: string;
      issuing_body: string;
      issued_on: string;
      expires_on: string;
      verification_status: string;
    }>(
      `SELECT id, cert_type, custom_type_name, cert_number, issuing_body, to_char(issued_on, 'YYYY-MM-DD') AS issued_on,
              to_char(expires_on, 'YYYY-MM-DD') AS expires_on, verification_status
         FROM certifications
        WHERE farmer_id = $1 AND deleted_at IS NULL AND (farm_id IS NULL OR farm_id = ANY($2::uuid[]))
        ORDER BY cert_type, expires_on DESC, id`,
      [farmerId, farmIds],
    );
    return result.rows.map((row) => ({
      id: row.id,
      certType: row.cert_type,
      customTypeName: row.custom_type_name,
      certNumber: row.cert_number,
      issuingBody: row.issuing_body,
      issuedOn: row.issued_on,
      expiresOn: row.expires_on,
      verificationStatus: row.verification_status,
    }));
  },

  async soilTests(tx: Executor, farmIds: string[]): Promise<NonNullable<InspectionContext['soilTests']>> {
    const result = await tx.query<{
      id: string;
      plot_id: string;
      plot_name: string;
      test_date: string;
      next_due_date: string;
      ph: string;
      organic_carbon_pct: string;
      ec_ds_per_m: string;
      tds_ppm: number | null;
      nitrogen_kg_per_ha: string | null;
      phosphorus_kg_per_ha: string | null;
      potassium_kg_per_ha: string | null;
      has_report: boolean;
    }>(
      `SELECT s.id, s.plot_id, p.name AS plot_name, to_char(s.test_date, 'YYYY-MM-DD') AS test_date,
              to_char(s.next_due_date, 'YYYY-MM-DD') AS next_due_date, s.ph, s.organic_carbon_pct, s.ec_ds_per_m, s.tds_ppm,
              s.nitrogen_kg_per_ha, s.phosphorus_kg_per_ha, s.potassium_kg_per_ha, s.lab_report_upload_id IS NOT NULL AS has_report
         FROM soil_test_records s JOIN plots p ON p.id = s.plot_id
        WHERE p.farm_id = ANY($1::uuid[]) AND p.deleted_at IS NULL
        ORDER BY s.test_date DESC, s.id`,
      [farmIds],
    );
    return result.rows.map((row) => ({
      id: row.id,
      plotId: row.plot_id,
      plotName: row.plot_name,
      testDate: row.test_date,
      nextDueDate: row.next_due_date,
      ph: Number(row.ph),
      organicCarbonPct: Number(row.organic_carbon_pct),
      ecDsPerM: Number(row.ec_ds_per_m),
      tdsPpm: num(row.tds_ppm),
      nitrogenKgPerHa: num(row.nitrogen_kg_per_ha),
      phosphorusKgPerHa: num(row.phosphorus_kg_per_ha),
      potassiumKgPerHa: num(row.potassium_kg_per_ha),
      hasReport: row.has_report,
    }));
  },

  /** Metadata only: the file itself is read through the farmer documents endpoint and its permission. */
  async documents(tx: Executor, farmerId: string): Promise<NonNullable<InspectionContext['documents']>> {
    const result = await tx.query<{ id: string; doc_type: string; size_bytes: string | null; created_at: Date }>(
      `SELECT id, doc_type, size_bytes, created_at FROM farmer_documents
        WHERE farmer_id = $1 AND deleted_at IS NULL AND doc_type = ANY($2::text[]) ORDER BY created_at DESC, id`,
      [farmerId, EVIDENCE_DOC_TYPES],
    );
    return result.rows.map((row) => ({
      id: row.id,
      docType: row.doc_type,
      sizeBytes: num(row.size_bytes),
      uploadedAt: row.created_at.toISOString(),
    }));
  },

  async upcomingAudits(tx: Executor, auditId: string): Promise<InspectionContext['upcomingAudits']> {
    const result = await tx.query<{ id: string; scheduled_for: Date; audit_type: 'INTERNAL' | 'EXTERNAL' }>(
      `SELECT n.id, n.scheduled_for, n.audit_type
         FROM audits n JOIN audits a ON a.id = $1
        WHERE n.farmer_id = a.farmer_id AND n.status <> 'CANCELLED' AND n.scheduled_for > a.scheduled_for
        ORDER BY n.scheduled_for, n.id`,
      [auditId],
    );
    return result.rows.map((row) => ({ id: row.id, scheduledFor: row.scheduled_for.toISOString(), auditType: row.audit_type }));
  },
};
export type AuditInspectionRepo = typeof auditInspectionRepo;
