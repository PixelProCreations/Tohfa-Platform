/**
 * soil.repo — classification-band configuration (BR-40).
 *
 * No seed inserts the `soil.classification.*` system_config rows, so a freshly
 * migrated database must answer with a clear, actionable 503 instead of an
 * opaque 500 from a bare `Error`.
 */
import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { SOIL_CLASSIFICATION_CONFIG_KEYS, soilRepo } from './soil.repo.js';

/** An Executor that answers the single system_config read with the given rows. */
function executorReturning(rows: Array<{ key: string; value: unknown }>): Executor {
  return {
    query: async () => ({ rows, rowCount: rows.length, command: 'SELECT', oid: 0, fields: [] }),
  } as unknown as Executor;
}

describe('soilRepo.getClassificationBands', () => {
  it('BR-40: a missing config is a 503 AppError naming every missing key, not a plain Error', async () => {
    const err = await soilRepo.getClassificationBands(executorReturning([])).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    const appError = err as AppError;
    expect(appError.status).toBe(503);
    expect(appError.code).toBe('INTERNAL');
    for (const key of Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS)) {
      expect(appError.detail).toContain(key);
    }
    expect(appError.meta).toEqual({
      missingConfigKeys: Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS),
    });
  });

  it('BR-40: a partly configured database names only the keys that are missing', async () => {
    const band = { low: 1, high: 2, belowLabel: 'L', insideLabel: 'M', aboveLabel: 'H' };
    const present = Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS).slice(0, 6);
    const err = await soilRepo
      .getClassificationBands(executorReturning(present.map((key) => ({ key, value: band }))))
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).meta).toEqual({
      missingConfigKeys: [SOIL_CLASSIFICATION_CONFIG_KEYS.potassium],
    });
  });

  it('BR-40: returns the bands keyed by metric when every key is present', async () => {
    const band = { low: 1, high: 2, belowLabel: 'L', insideLabel: 'M', aboveLabel: 'H' };
    const rows = Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS).map((key) => ({ key, value: band }));

    const bands = await soilRepo.getClassificationBands(executorReturning(rows));

    expect(Object.keys(bands).sort()).toEqual(Object.keys(SOIL_CLASSIFICATION_CONFIG_KEYS).sort());
    expect(bands.ph).toEqual(band);
  });
});

// ---------------------------------------------------------------------------
// Calendar dates must round-trip unchanged whatever TZ the API host runs in.
// ---------------------------------------------------------------------------

/** The calendar dates stored in the fake rows below, keyed by DATE column. */
const STORED_DATES = {
  test_date: '2026-04-01',
  next_due_date: '2026-10-01',
  applied_date: '2026-04-01',
  planned_date: '2026-05-15',
  window_start: '2026-06-01',
  window_end: '2026-07-01',
} as const;

/**
 * Mimics what `pg` hands back for a `date` column: read bare, it is parsed into
 * a JS Date at LOCAL midnight of the host (so its UTC instant is the previous
 * day east of Greenwich); read `::text`, it is the 'YYYY-MM-DD' string as
 * stored. One superset row answers every soil query; each mapper picks its own
 * columns.
 */
function pgLikeExecutor(): Executor {
  return {
    query: async (sql: string) => {
      const row: Record<string, unknown> = {
        id: '00000000-0000-4000-8000-000000000001',
        plot_id: '00000000-0000-4000-8000-000000000002',
        organic_carbon_pct: '0.60',
        ph: '6.8',
        ec_ds_per_m: '0.50',
        tds_ppm: 300,
        nitrogen_kg_per_ha: '400.00',
        phosphorus_kg_per_ha: '18.00',
        potassium_kg_per_ha: '200.00',
        lime_status: null,
        lab_report_upload_id: null,
        amendment_type: 'Compost',
        quantity_kg: '50.00',
        notes: null,
        sequence_order: 1,
        crop_name: 'Carrot',
        status: 'CURRENT',
        cover_crop_type: 'Sunn hemp',
        created_at: new Date('2026-04-01T06:00:00.000Z'),
        updated_at: null,
      };
      for (const [column, iso] of Object.entries(STORED_DATES)) {
        const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
        row[column] = sql.includes(`${column}::text`) ? iso : new Date(y, m - 1, d);
      }
      return { rows: [row], rowCount: 1, command: 'SELECT', oid: 0, fields: [] };
    },
  } as unknown as Executor;
}

describe('soilRepo date columns round-trip as written, whatever TZ the API host runs in', () => {
  const TZS = ['UTC', 'Asia/Kolkata', 'America/Los_Angeles'];

  it.each(TZS)('testDate/nextDueDate/appliedDate/plannedDate/windowStart/windowEnd are exact calendar dates under TZ=%s', async (tz) => {
    const savedTz = process.env['TZ'];
    process.env['TZ'] = tz;
    try {
      const db = pgLikeExecutor();
      const plotId = '00000000-0000-4000-8000-000000000002';
      const id = '00000000-0000-4000-8000-000000000001';

      const [listedTest] = await soilRepo.listSoilTests(db, plotId);
      const foundTest = await soilRepo.findSoilTestById(db, plotId, id);
      const insertedTest = await soilRepo.insertSoilTest(db, {
        plotId,
        testDate: STORED_DATES.test_date,
        nextDueDate: STORED_DATES.next_due_date,
        organicCarbonPct: 0.6,
        ph: 6.8,
        ecDsPerM: 0.5,
        tdsPpm: 300,
        nitrogenKgPerHa: null,
        phosphorusKgPerHa: null,
        potassiumKgPerHa: null,
        limeStatus: null,
        labReportUploadId: null,
      });
      for (const record of [listedTest, foundTest, insertedTest]) {
        expect(record?.testDate).toBe(STORED_DATES.test_date);
        expect(record?.nextDueDate).toBe(STORED_DATES.next_due_date);
      }

      const [listedAmendment] = await soilRepo.listSoilAmendments(db, plotId);
      const foundAmendment = await soilRepo.findSoilAmendmentById(db, plotId, id);
      const insertedAmendment = await soilRepo.insertSoilAmendment(db, {
        plotId,
        amendmentType: 'Compost',
        quantityKg: 50,
        appliedDate: STORED_DATES.applied_date,
        notes: null,
      });
      for (const amendment of [listedAmendment, foundAmendment, insertedAmendment]) {
        expect(amendment?.appliedDate).toBe(STORED_DATES.applied_date);
      }

      const [listedEntry] = await soilRepo.listCropRotation(db, plotId);
      const [replacedEntry] = await soilRepo.replaceCropRotationSequence(db, plotId, [
        { sequenceOrder: 1, cropName: 'Carrot', plannedDate: STORED_DATES.planned_date, status: 'CURRENT' },
      ]);
      expect(listedEntry?.plannedDate).toBe(STORED_DATES.planned_date);
      expect(replacedEntry?.plannedDate).toBe(STORED_DATES.planned_date);

      const currentWindow = await soilRepo.findCurrentCoverCropWindow(db, plotId);
      const insertedWindow = await soilRepo.insertCoverCropWindow(db, {
        plotId,
        coverCropType: 'Sunn hemp',
        windowStart: STORED_DATES.window_start,
        windowEnd: STORED_DATES.window_end,
      });
      for (const window of [currentWindow, insertedWindow]) {
        expect(window?.windowStart).toBe(STORED_DATES.window_start);
        expect(window?.windowEnd).toBe(STORED_DATES.window_end);
      }
    } finally {
      if (savedTz === undefined) delete process.env['TZ'];
      else process.env['TZ'] = savedTz;
    }
  });
});
