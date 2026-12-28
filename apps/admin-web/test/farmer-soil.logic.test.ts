/**
 * Farmer soil tab logic. Run with `npm run test:unit`.
 * Pins the web mapping to mobile (Dev: api/farmerMappers.ts toFarmerSoilPlot) and BR-248 / BR-40.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toFarmerSoilView, toneOfLabel, type SoilTestRecordDto } from '../src/app/features/farmers/farmer-soil.logic';

function test(over: Partial<SoilTestRecordDto>): SoilTestRecordDto {
  return {
    id: 't1',
    plotId: 'p1',
    testDate: '2026-02-12',
    organicCarbonPct: 1.2,
    ph: 6.8,
    ecDsPerM: 0.4,
    nitrogenKgPerHa: 280,
    phosphorusKgPerHa: null,
    potassiumKgPerHa: 300,
    organicCarbonLabel: 'Good',
    phLabel: 'Optimal',
    ecLabel: 'Normal',
    nitrogenLabel: 'Optimal',
    phosphorusLabel: null,
    potassiumLabel: 'Low',
    ...over,
  };
}

describe('toFarmerSoilView', () => {
  it('BR-248: one latest test per plot, newest first, with the signed report link', () => {
    const v = toFarmerSoilView({
      items: [
        { plotId: 'p1', plotName: 'Plot A', farmId: 'f', farmName: 'F', soilType: 'Loamy', latestTest: test({ id: 'old', testDate: '2025-01-01' }), labReport: null },
        {
          plotId: 'p2',
          plotName: 'Plot B',
          farmId: 'f',
          farmName: 'F',
          soilType: ' Loamy ',
          latestTest: test({ id: 'new', testDate: '2026-03-01T00:00:00Z' }),
          labReport: { readUrl: 'https://x/report', expiresAt: '2026-03-01T00:15:00Z' },
        },
        { plotId: 'p3', plotName: 'Plot C', farmId: 'f', farmName: 'F', soilType: 'Clay', latestTest: null, labReport: null },
      ],
    });
    assert.deepEqual(v.tests.map((t) => t.id), ['new', 'old']);
    assert.equal(v.tests[0]?.testDate, '2026-03-01');
    assert.equal(v.tests[0]?.reportUrl, 'https://x/report');
    assert.equal(v.tests[1]?.reportUrl, null);
    assert.deepEqual(v.soilTypes, ['Loamy', 'Clay']);
    assert.equal(v.plotCount, 3);
  });

  it('BR-40: shows the server label text and leaves absent nutrient labels null', () => {
    const v = toFarmerSoilView({
      items: [{ plotId: 'p1', plotName: 'A', farmId: 'f', farmName: 'F', soilType: null, latestTest: test({}), labReport: null }],
    });
    const t = v.tests[0];
    assert.equal(t?.labels.ph.text, 'Optimal');
    assert.equal(t?.labels.p, null);
    assert.equal(t?.labels.k?.tone, 'err');
    assert.equal(t?.phosphorusKgPerHa, null);
  });

  it('an empty farmer has no tests and no soil types', () => {
    assert.deepEqual(toFarmerSoilView({ items: [] }), { tests: [], soilTypes: [], plotCount: 0 });
  });
});

describe('toneOfLabel', () => {
  it('colours by wording only', () => {
    assert.equal(toneOfLabel('Low'), 'err');
    assert.equal(toneOfLabel('Moderate'), 'warn');
    assert.equal(toneOfLabel('Optimal'), 'ok');
  });
});
