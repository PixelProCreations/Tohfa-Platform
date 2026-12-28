/**
 * Farmer rating logic. Run with `npm run test:unit`.
 * Pins the web mapping to the Super Admin mobile module (Dev: api/farmRatings.ts editFarmerRating,
 * api/farmerMappers.ts toFarmerRating) and to BR-06 (the overall is the server's 0-100 sum).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FARM_RATING_STRINGS } from '../src/app/features/farm-rating/farm-rating.strings';
import { buildEditRatingBody, categoryLabel, toFarmRating } from '../src/app/features/farm-rating/farm-rating.logic';
import { toFarmerRatingRow } from '../src/app/features/farmer-ratings-list/farmer-ratings-list.logic';

describe('toFarmRating', () => {
  it('BR-06: keeps the server overall and tier, labels modules from the client catalogue', () => {
    const r = toFarmRating({
      farmerId: 'f1',
      periodLabel: '2026-Q3',
      status: 'COMPLETE',
      modules: [
        { categoryCode: 'SOIL_LAND', score: 7, maxScore: 10 },
        { categoryCode: 'NEW_THING', score: null, maxScore: 10 },
      ],
      overallRating: 77,
      ratingTier: 'GOOD',
      ratedAt: '2026-08-01T00:00:00.000Z',
      source: 'AUDIT',
    });
    assert.equal(r.overallRating, 77);
    assert.equal(r.ratingTier, 'GOOD');
    assert.equal(r.modules[0]?.name, 'Soil & Land Management');
    assert.equal(r.modules[1]?.name, 'New Thing');
    assert.equal(r.modules[1]?.score, null);
    assert.equal(r.source, 'AUDIT');
  });

  it('a never-rated shell stays all-null', () => {
    const r = toFarmRating({ farmerId: 'f1', modules: [], overallRating: null, ratingTier: null, ratedAt: null, source: null });
    assert.equal(r.overallRating, null);
    assert.equal(r.ratedAt, null);
  });
});

describe('buildEditRatingBody', () => {
  it('sends the mobile body: reason + scores, remarks only when present', () => {
    const body = buildEditRatingBody({
      reason: ' recheck ',
      modules: [
        { categoryCode: 'CERTIFICATION', score: 8, remarks: ' valid ' },
        { categoryCode: 'FINANCIAL', score: 6, remarks: '   ' },
      ],
    });
    assert.deepEqual(body, {
      reason: 'recheck',
      scores: [
        { categoryCode: 'CERTIFICATION', score: 8, remarks: 'valid' },
        { categoryCode: 'FINANCIAL', score: 6 },
      ],
    });
  });

  it('a blank reason falls back to the mobile default', () => {
    assert.equal(buildEditRatingBody({ modules: [] }).reason, FARM_RATING_STRINGS.defaultReason);
  });
});

describe('categoryLabel / list row', () => {
  it('prettifies an unknown code', () => {
    assert.equal(categoryLabel('A_B'), 'A B');
  });
  it('maps a directory item to a rating row with the server tier label', () => {
    const row = toFarmerRatingRow({
      id: 'u1',
      tohfaFarmerId: 'TOHFA-F-2026-0001',
      fullName: 'A Farmer',
      zone: { id: 'z', code: 'OOT', name: 'Ooty' },
      overallRating: 82,
      ratingTier: { code: 'EXCELLENT', label: 'Excellent' },
    });
    assert.deepEqual(row, { id: 'u1', farmerCode: 'TOHFA-F-2026-0001', name: 'A Farmer', zone: 'Ooty', rating: 82, tier: 'Excellent' });
    assert.equal(toFarmerRatingRow({ id: 'u2', tohfaFarmerId: 'x', fullName: 'n', zone: null, overallRating: null, ratingTier: null }).tier, null);
  });
});
