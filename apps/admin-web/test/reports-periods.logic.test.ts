/** Report ranges are IST calendar days (the server's day boundary), never UTC ones. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ANALYTICS_PERIODS, analyticsPeriodLabel, analyticsRange, presetRange } from '../src/app/features/reports/reports-periods.logic';

describe('operational presets', () => {
  it('Today is one day, Week the last 7 days with today, Month from the 1st', () => {
    assert.deepEqual(presetRange('Today', '2026-12-28'), { from: '2026-12-28', to: '2026-12-28' });
    assert.deepEqual(presetRange('Week', '2026-12-28'), { from: '2026-12-22', to: '2026-12-28' });
    assert.deepEqual(presetRange('Month', '2026-12-28'), { from: '2026-12-01', to: '2026-12-28' });
  });

  it('crosses a month and a year', () => {
    assert.deepEqual(presetRange('Week', '2027-01-03'), { from: '2026-12-28', to: '2027-01-03' });
    assert.deepEqual(presetRange('Month', '2027-01-01'), { from: '2027-01-01', to: '2027-01-01' });
  });

  it('takes the Indian day of an instant: 18:30 UTC is already tomorrow in IST', () => {
    assert.deepEqual(presetRange('Today', new Date('2026-12-31T18:29:59Z')), { from: '2026-12-31', to: '2026-12-31' });
    assert.deepEqual(presetRange('Today', new Date('2026-12-31T18:30:00Z')), { from: '2027-01-01', to: '2027-01-01' });
    assert.equal(presetRange('Month', new Date('2026-11-30T20:00:00Z')).from, '2026-12-01');
  });
});

describe('analytics periods (mobile AnalyticsDashboardScreen)', () => {
  it('Last Month is 30 days back, This Quarter 90 days back, both up to today', () => {
    assert.deepEqual(analyticsRange('lastMonth', '2026-12-28'), { from: '2026-11-28', to: '2026-12-28' });
    assert.deepEqual(analyticsRange('thisQuarter', '2026-12-28'), { from: '2026-09-29', to: '2026-12-28' });
  });

  it('the financial year starts on 1 April', () => {
    assert.deepEqual(analyticsRange('financialYear', '2026-12-28'), { from: '2026-04-01', to: '2026-12-28' });
    assert.deepEqual(analyticsRange('financialYear', '2027-03-31'), { from: '2026-04-01', to: '2027-03-31' });
    assert.deepEqual(analyticsRange('financialYear', '2027-04-01'), { from: '2027-04-01', to: '2027-04-01' });
  });

  it('switches financial year at Indian midnight', () => {
    assert.equal(analyticsRange('financialYear', new Date('2027-03-31T18:29:00Z')).from, '2026-04-01');
    assert.equal(analyticsRange('financialYear', new Date('2027-03-31T18:30:00Z')).from, '2027-04-01');
  });

  it('names the financial year of the day', () => {
    assert.deepEqual(ANALYTICS_PERIODS.map((p) => analyticsPeriodLabel(p, '2026-12-28')), ['Last Month', 'This Quarter', 'FY 2026-27']);
    assert.equal(analyticsPeriodLabel('financialYear', '2100-02-01'), 'FY 2099-00');
  });
});
