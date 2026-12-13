/**
 * Stage A: four fully onboarded Nilgiris farmers (fixtures in stageA.data.ts).
 *
 * Each farmer goes through the SAME path a real one does, so status history, review rows, audit
 * rows, idempotency rows, document carry-over and the market-block recompute all happen exactly
 * as in production:
 *
 *   registration  farmerApplicationsService.createDraft / updateStep 1-5 / requestDocumentUploadUrl / submit
 *   review        reviewApplicationDocument (VERIFIED) -> advance to FARM_VERIFICATION
 *                 -> reviewApplicationFmb (VERIFIED, per land location) -> approveApplication
 *                 (approval creates the FARMER role, the farmers row, one farms row per location
 *                 with its PostGIS boundary, and copies the reviewed documents)
 *   land          farmsService.update (taluk, water sources, FMB note) / createPlot
 *   crops         cropsService.createFarmCrop / updateFarmCrop (GROWING, HARVESTED + actual yield)
 *   crop history  farmDiaryService.createEntry, cropMilestonesService, cropInputsService
 *                 (stageA.history.ts: every planting's diary, milestones and organic inputs; a
 *                 HARVESTED crop's diary is written while it is GROWING, BR-42b)
 *   certificate   certificationsService.createCertification (farmer) -> verifyCertification (admin),
 *                 which recomputes farmers.is_market_blocked
 *   payout        farmerBankAccountsService.createMyBankAccount (farmer)
 *   wallet        walletService.getWalletForActor (the lazy-create path; balance 0, no ledger row)
 *
 * Raw SQL is used only where no service path exists, and each such place says so:
 *   - the two user accounts (the seed's own login identities; registration has no password path),
 *   - farms.survey_number (no endpoint writes it),
 *   - marking the bank account verified (BR-53: "only by an admin action", but no admin endpoint
 *     exists yet; written with an audit row in the same transaction).
 * No balance column is ever written.
 *
 * Re-running is safe: every step first checks the state it would produce and skips when it is
 * already there, so a second run writes nothing (the stage-A idempotency test counts rows).
 */
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Actor } from '../../auth/requireAuth.js';
import { withTransaction, type Executor } from '../../db/pool.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import { certificationsService } from '../../modules/certifications/certifications.service.js';
import { cropsService } from '../../modules/crops/crops.service.js';
import { farmerApplicationsService } from '../../modules/farmer-applications/farmer-applications.service.js';
import type {
  ApplicationDocumentView,
  ApplicationLocationView,
} from '../../modules/farmer-applications/farmer-applications.review.js';
import { farmerBankAccountsService } from '../../modules/farmer-bank-accounts/farmer-bank-accounts.service.js';
import { farmsService } from '../../modules/farms/farms.service.js';
import { walletService } from '../../modules/wallet/wallet.service.js';
import {
  addDays,
  loadActor,
  scopeFor,
  squarePolygon,
  todayKolkata,
  type DemoSeedContext,
  type DemoStage,
} from './context.js';
import { demoId, demoIdempotencyKey } from './ids.js';
import { ensureStaff, ensureUser } from './accounts.js';
import { cropHistoryFor, ensureCropLifecycle } from './stageA.history.js';
import {
  DEMO_VERIFIER,
  STAGE_A_FARMERS,
  type DemoFarmerSpec,
  type DemoLocation,
} from './stageA.data.js';

const STAGE = 'A';

/** The documents every stage-A applicant uploads in step 4 (ID_PROOF and FARM_DOC are mandatory). */
const APPLICATION_DOCUMENTS = [
  { docType: 'ID_PROOF', docSubType: 'Aadhaar Card', fileName: 'aadhaar-demo.pdf', contentType: 'application/pdf', sizeBytes: 182_404 },
  { docType: 'FARM_DOC', docSubType: 'FMB Sketch', fileName: 'fmb-sketch-demo.pdf', contentType: 'application/pdf', sizeBytes: 241_918 },
  { docType: 'FARM_DOC', docSubType: 'Patta / Chitta', fileName: 'patta-chitta-demo.jpg', contentType: 'image/jpeg', sizeBytes: 356_220 },
] as const;

interface ApplicationRow {
  id: string;
  status: string;
  is_draft: boolean;
}

interface AdminDetail {
  documents: ApplicationDocumentView[];
  locations: ApplicationLocationView[];
}

/** The verifying admin: one TOHFA_ADMIN role and nothing else (BR-135). */
export async function ensureVerifier(ctx: DemoSeedContext): Promise<Actor> {
  return ensureStaff(ctx.db, { ...DEMO_VERIFIER, warehouseCode: null });
}

async function findApplication(db: Executor, userId: string): Promise<ApplicationRow | null> {
  const res = await db.query<ApplicationRow>(
    `SELECT id, status::text AS status, is_draft
       FROM farmer_applications
      WHERE user_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC, id ASC
      LIMIT 1`,
    [userId],
  );
  return res.rows[0] ?? null;
}

/**
 * Step-4 file URLs. Each comes from the real upload-signing path (an `uploads` row recorded
 * against the application), which is what lets approval copy the document into farmer_documents
 * (BR-219). Uploads already recorded by an interrupted earlier run are reused, not re-signed.
 * No bytes are written to storage: previews of these documents have no file behind them.
 */
async function applicationDocumentUrls(db: Executor, applicationId: string): Promise<string[]> {
  const existing = await db.query<{ storage_key: string }>(
    `SELECT storage_key FROM uploads
      WHERE entity_type = 'farmer_application' AND entity_id = $1 AND deleted_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [applicationId],
  );
  const urls = existing.rows.map((row) => defaultBlobStorage.getPublicUrl(row.storage_key));
  for (const doc of APPLICATION_DOCUMENTS.slice(urls.length)) {
    const signed = await farmerApplicationsService.requestDocumentUploadUrl(applicationId, {
      purpose: 'FARMER_DOCUMENT',
      contentType: doc.contentType,
      sizeBytes: doc.sizeBytes,
      fileName: doc.fileName,
    });
    urls.push(signed.fileUrl);
  }
  return urls;
}

function step3Locations(spec: DemoFarmerSpec) {
  return spec.locations.map((location) => ({
    id: location.id,
    label: location.label,
    areaAcres: location.areaAcres,
    gpsCaptured: true,
    latitude: location.centroid.lat,
    longitude: location.centroid.lng,
    fmbPolygon: squarePolygon(location.centroid, location.areaAcres),
    village: spec.village,
    taluk: spec.taluk,
    district: spec.district,
  }));
}

/** Registration through submit, as the farmer app does it. */
async function register(ctx: DemoSeedContext, spec: DemoFarmerSpec, farmerUser: Actor): Promise<ApplicationRow> {
  let app = await findApplication(ctx.db, farmerUser.userId);
  if (app === null) {
    await farmerApplicationsService.createDraft(
      { mobile: spec.mobile, fullName: spec.fullName, preferredLocale: spec.locale },
      farmerUser,
    );
    app = await findApplication(ctx.db, farmerUser.userId);
    if (app === null) throw new Error(`demo seed: application for ${spec.key} was not created`);
  }
  if (!app.is_draft) return app;

  const id = app.id;
  await farmerApplicationsService.updateStep(farmerUser, id, 1, {
    fullName: spec.fullName,
    mobile: spec.mobile,
    dob: spec.dob,
    gender: spec.gender,
    aadhaarLast4: spec.aadhaarLast4,
    addressLine1: spec.addressLine1,
    village: spec.village,
    taluk: spec.taluk,
    district: spec.district,
    state: 'Tamil Nadu',
    country: 'India',
    pincode: spec.pincode,
    preferredLocale: spec.locale,
  });
  await farmerApplicationsService.updateStep(farmerUser, id, 2, {
    farmName: spec.operationName,
    typeOfFarming: spec.farmingType,
    experienceYears: spec.experienceYears,
    totalAreaAcres: spec.statedTotalAcres,
    numberOfFarms: spec.locations.length,
    waterSource: spec.waterSource,
    primaryCrops: [...new Set(spec.locations.flatMap((l) => l.plots.flatMap((p) => p.crops.map((c) => c.cropSlug))))],
  });
  await farmerApplicationsService.updateStep(farmerUser, id, 3, { locations: step3Locations(spec) });
  const urls = await applicationDocumentUrls(ctx.db, id);
  await farmerApplicationsService.updateStep(farmerUser, id, 4, {
    documents: APPLICATION_DOCUMENTS.map((doc, index) => ({
      docType: doc.docType,
      docSubType: doc.docSubType,
      fileName: doc.fileName,
      fileUrl: urls[index]!,
    })),
  });
  await farmerApplicationsService.updateStep(farmerUser, id, 5, { confirmed: true });
  await farmerApplicationsService.submitApplication(farmerUser, id);
  ctx.log(`  ${spec.key}: application submitted`);
  return (await findApplication(ctx.db, farmerUser.userId))!;
}

/** Document review, farm verification (FMB) and approval, as the admin desk does it. */
async function review(ctx: DemoSeedContext, spec: DemoFarmerSpec, app: ApplicationRow, verifier: Actor): Promise<void> {
  const key = (what: string) => demoIdempotencyKey(STAGE, `${spec.key}:${what}`);
  const detail = async (): Promise<AdminDetail> =>
    (await farmerApplicationsService.getAdminApplication(
      verifier,
      scopeFor(verifier, 'farmer.application.view'),
      app.id,
    )) as AdminDetail;

  let status = app.status;
  if (status === 'DOCS_REVIEW') {
    for (const doc of (await detail()).documents) {
      if (doc.review.status !== 'PENDING') continue;
      await farmerApplicationsService.reviewApplicationDocument(
        verifier,
        scopeFor(verifier, 'farmer.application.verify_document'),
        app.id,
        doc.documentKey,
        { decision: 'VERIFIED' },
        key(`document:${doc.documentKey}`),
      );
    }
    await farmerApplicationsService.advanceApplication(
      verifier,
      scopeFor(verifier, 'farmer.application.advance'),
      app.id,
      { toStatus: 'FARM_VERIFICATION', note: 'Identity and land documents checked against originals.' },
      key('advance'),
    );
    status = 'FARM_VERIFICATION';
  }

  if (status === 'FARM_VERIFICATION') {
    for (const location of (await detail()).locations) {
      if (location.fmbReview.status !== 'PENDING') continue;
      await farmerApplicationsService.reviewApplicationFmb(
        verifier,
        scopeFor(verifier, 'farmer.application.verify_fmb'),
        app.id,
        location.locationId,
        { decision: 'VERIFIED' },
        key(`fmb:${location.locationId}`),
      );
    }
    await farmerApplicationsService.approveApplication(
      verifier,
      scopeFor(verifier, 'farmer.application.approve'),
      app.id,
      { note: 'Field visit done; FMB boundaries match the survey records.' },
      key('approve'),
    );
    ctx.log(`  ${spec.key}: application approved`);
  }
}

async function ensureLand(ctx: DemoSeedContext, spec: DemoFarmerSpec, farmer: Actor, today: string): Promise<void> {
  const farms = await ctx.db.query<{ id: string; name: string; taluk: string | null; survey_number: string | null }>(
    `SELECT id, name, taluk, survey_number FROM farms WHERE farmer_id = $1 AND deleted_at IS NULL`,
    [farmer.farmerId],
  );
  const cropIds = await ctx.db.query<{ id: string; slug: string }>(`SELECT id, slug FROM crop_master`);
  const cropIdBySlug = new Map(cropIds.rows.map((row) => [row.slug, row.id]));

  for (const location of spec.locations) {
    const farm = farms.rows.find((row) => row.name === location.label);
    if (farm === undefined) throw new Error(`demo seed: approval created no farm "${location.label}" for ${spec.key}`);

    if (farm.taluk === null) {
      await farmsService.update(scopeFor(farmer, 'farmer.farm.manage_own'), farm.id, {
        taluk: spec.taluk,
        waterSources: location.waterSources,
        notes: fmbNote(spec, location),
      });
    }

    // No endpoint writes farms.survey_number; the FMB survey/sub-division number is recorded here.
    if (farm.survey_number === null) {
      await ctx.db.query(`UPDATE farms SET survey_number = $2 WHERE id = $1 AND survey_number IS NULL`, [
        farm.id,
        location.surveyNumber,
      ]);
    }

    await ensurePlotsAndCrops(ctx, spec, farmer, farm.id, location, cropIdBySlug, today);
  }
}

/** farms has no FMB owner / area columns; the verified FMB particulars are kept on the farm note. */
function fmbNote(spec: DemoFarmerSpec, location: DemoLocation): string {
  return (
    `FMB sketch S.No. ${location.surveyNumber}, ${location.areaAcres} ac, ` +
    `patta holder ${spec.fullName}. Boundary verified at application review.`
  );
}

async function ensurePlotsAndCrops(
  ctx: DemoSeedContext,
  spec: DemoFarmerSpec,
  farmer: Actor,
  farmId: string,
  location: DemoLocation,
  cropIdBySlug: Map<string, string>,
  today: string,
): Promise<void> {
  const plots = await ctx.db.query<{ id: string; name: string }>(
    `SELECT id, name FROM plots WHERE farm_id = $1 AND deleted_at IS NULL`,
    [farmId],
  );
  for (const plotSpec of location.plots) {
    let plotId = plots.rows.find((row) => row.name === plotSpec.name)?.id;
    if (plotId === undefined) {
      const created = await farmsService.createPlot(scopeFor(farmer, 'farmer.farm.manage_own'), farmId, {
        name: plotSpec.name,
        areaAcres: plotSpec.areaAcres,
        soilType: plotSpec.soilType,
        irrigationType: plotSpec.irrigationType,
        sunExposure: plotSpec.sunExposure,
      });
      plotId = created.id;
    }

    // In listed order: the HARVESTED crop of a plot is closed before its GROWING one starts (BR-46).
    for (const crop of plotSpec.crops) {
      const cropMasterId = cropIdBySlug.get(crop.cropSlug);
      if (cropMasterId === undefined) throw new Error(`demo seed: crop_master has no slug "${crop.cropSlug}"`);
      const history = cropHistoryFor(spec.key, plotSpec.name, crop.cropSlug);

      const existing = await ctx.db.query<{ id: string }>(
        `SELECT id FROM farm_crops WHERE plot_id = $1 AND crop_id = $2 AND deleted_at IS NULL`,
        [plotId, cropMasterId],
      );
      let farmCropId = existing.rows[0]?.id;
      if (farmCropId === undefined) {
        const created = await cropsService.createFarmCrop(scopeFor(farmer, 'farmer.crops.create_own'), plotId, {
          cropMasterId,
          plantedOn: addDays(today, -crop.plantedDaysAgo),
          expectedHarvestOn: addDays(today, crop.expectedHarvestInDays),
          expectedYieldKg: crop.expectedYieldKg,
          seedVariety: crop.seedVariety,
          ...(crop.seedCompany !== undefined ? { seedCompany: crop.seedCompany } : {}),
          expectedGrade: crop.expectedGrade,
        });
        farmCropId = created.id;
      }

      // Status, diary, milestones and inputs (stageA.history.ts): a HARVESTED crop's diary is
      // written while it is GROWING (BR-42b) and the crop is closed afterwards.
      await ensureCropLifecycle(ctx, farmer, plotId, farmCropId, crop, history, today);
    }
  }
  ctx.log(`  ${spec.key}: land "${location.label}" ready`);
}

async function ensureCertification(
  ctx: DemoSeedContext,
  spec: DemoFarmerSpec,
  farmer: Actor,
  verifier: Actor,
  today: string,
): Promise<void> {
  const cert = spec.certification;
  const find = async () =>
    (
      await ctx.db.query<{ id: string; verification_status: string }>(
        `SELECT id, verification_status::text FROM certifications
          WHERE farmer_id = $1 AND cert_type = $2 AND cert_number = $3 AND deleted_at IS NULL`,
        [farmer.farmerId, cert.certType, cert.certNumber],
      )
    ).rows[0];

  let row = await find();
  if (row === undefined) {
    const issuedOn = addDays(today, -cert.issuedDaysAgo);
    await certificationsService.createCertification(farmer, {
      certType: cert.certType,
      certNumber: cert.certNumber,
      issuingBody: cert.issuingBody,
      issuedOn,
      expiresOn: addDays(issuedOn, cert.validityDays),
    });
    row = await find();
  }
  if (row === undefined) throw new Error(`demo seed: certificate for ${spec.key} was not created`);
  if (row.verification_status !== 'VERIFIED') {
    // certification.mark_verified: checked through the real resolver before the service call.
    scopeFor(verifier, 'certification.mark_verified');
    await certificationsService.verifyCertification(verifier, row.id, {
      portalReference: cert.portalReference,
      note: 'Certificate checked against the issuing body portal (demo reference).',
    });
  }
}

async function ensureBankAccount(ctx: DemoSeedContext, spec: DemoFarmerSpec, farmer: Actor, verifier: Actor): Promise<void> {
  const last4 = spec.bank.accountNumber.slice(-4);
  const find = async () =>
    (
      await ctx.db.query<{ id: string; is_verified: boolean }>(
        `SELECT id, is_verified FROM farmer_bank_accounts
          WHERE farmer_id = $1 AND upi_vpa IS NULL AND account_number_last4 = $2 AND deleted_at IS NULL`,
        [farmer.farmerId, last4],
      )
    ).rows[0];

  let row = await find();
  if (row === undefined) {
    scopeFor(farmer, 'farmer.bank_account.manage_own');
    await farmerBankAccountsService.createMyBankAccount(farmer, {
      accountHolderName: spec.fullName,
      accountNumber: spec.bank.accountNumber,
      ifsc: spec.bank.ifsc,
      bankName: spec.bank.bankName,
      branchName: spec.bank.branchName,
      isDefault: true,
    });
    row = await find();
  }
  if (row === undefined) throw new Error(`demo seed: bank account for ${spec.key} was not created`);
  if (row.is_verified) return;

  // BR-53 item 3: verification is an admin action, but no admin endpoint for it exists yet
  // (specification gap). Recorded as the verifier, with its audit row in the same transaction.
  const accountId = row.id;
  await withTransaction(async (tx) => {
    const updated = await tx.query(
      `UPDATE farmer_bank_accounts
          SET is_verified = true, verified_by = $2, verified_at = now()
        WHERE id = $1 AND is_verified = false`,
      [accountId, verifier.userId],
    );
    if (updated.rowCount === 0) return;
    await writeAuditLog(tx, {
      actorId: verifier.userId,
      actorRole: verifier.roles[0]?.code ?? DEMO_VERIFIER.roleCode,
      actionCode: 'farmer_bank_account.verify',
      entityType: 'farmer_bank_account',
      entityId: accountId,
      before: { isVerified: false },
      after: { isVerified: true, accountNumberLast4: last4 },
      changedFields: ['is_verified', 'verified_by', 'verified_at'],
    });
  });
}

async function onboardFarmer(ctx: DemoSeedContext, spec: DemoFarmerSpec, verifier: Actor, today: string): Promise<void> {
  const userId = demoId(`user:${spec.key}`);
  await ensureUser(ctx.db, {
    id: userId,
    mobile: spec.mobile,
    email: spec.email,
    fullName: spec.fullName,
    locale: spec.locale,
    userType: 'FARMER',
  });

  const app = await register(ctx, spec, await loadActor(ctx.db, userId));
  if (app.status !== 'APPROVED') await review(ctx, spec, app, verifier);

  const farmer = await loadActor(ctx.db, userId);
  if (farmer.farmerId === null) throw new Error(`demo seed: ${spec.key} has no farmers row after approval`);

  await ensureLand(ctx, spec, farmer, today);
  await ensureCertification(ctx, spec, farmer, verifier, today);
  await ensureBankAccount(ctx, spec, farmer, verifier);
  // The farmer app's own lazy-create path: an ACTIVE FARMER wallet with balance 0 and no ledger rows.
  await walletService.getWalletForActor(farmer);
  ctx.log(`  ${spec.key}: complete (${spec.fullName}, ${spec.village})`);
}

export const stageA: DemoStage = {
  key: STAGE,
  title: 'Four fully onboarded Nilgiris farmers',
  async run(ctx) {
    const verifier = await ensureVerifier(ctx);
    const today = todayKolkata();
    for (const spec of STAGE_A_FARMERS) {
      await onboardFarmer(ctx, spec, verifier, today);
    }
  },
};

/** Ids later stages need, resolved from the deterministic user ids. */
export async function stageAFarmerRefs(
  db: Executor,
): Promise<Array<{ key: string; userId: string; farmerId: string; zoneId: string | null }>> {
  const refs: Array<{ key: string; userId: string; farmerId: string; zoneId: string | null }> = [];
  for (const spec of STAGE_A_FARMERS) {
    const userId = demoId(`user:${spec.key}`);
    const res = await db.query<{ id: string; zone_id: string | null }>(
      `SELECT id, zone_id FROM farmers WHERE user_id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error(`demo seed: stage A has not run (${spec.key} has no farmer)`);
    refs.push({ key: spec.key, userId, farmerId: row.id, zoneId: row.zone_id });
  }
  return refs;
}

export function demoVerifierUserId(): string {
  return demoId(`user:${DEMO_VERIFIER.key}`);
}
