/**
 * Pure logic behind Reserve & Allocation → Stock Allocation / Set Channel Split / Adjust by Produce /
 * Override Split. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DISPLAY_CHANNELS,
  aggregateProduce,
  buildConfigUpdate,
  channelTotals,
  derivedSplit,
  isDefaultSplit,
  percentOptions,
  previousOverride,
  splitFromConfig,
  splitSummary,
  splitTotal,
  validateSplit,
  type ChannelSplit,
} from '../src/app/features/inventory/allocation-split.logic';

const split = (online: number, live: number, reserve: number, buffer: number): ChannelSplit => ({
  ONLINE: online,
  LIVE_MARKET: live,
  HORECA: 0,
  B2B: 0,
  RESERVE: reserve,
  BUFFER: buffer,
});

describe('BR-12 channel split sum guard', () => {
  it('BR-12b: rejects percentages that sum to 99', () => {
    const r = validateSplit(split(69, 10, 10, 10));
    assert.equal(r.valid, false);
    assert.equal(r.reason, 'SUM');
    assert.equal(splitTotal(split(69, 10, 10, 10)), 99);
  });

  it('BR-12b: rejects percentages that sum to 101', () => {
    const r = validateSplit(split(71, 10, 10, 10));
    assert.equal(r.valid, false);
    assert.equal(r.reason, 'SUM');
  });

  it('BR-12b: accepts 70/10/10/10 and fractional splits that sum to exactly 100', () => {
    assert.equal(validateSplit(split(70, 10, 10, 10)).valid, true);
    // 33.33 + 33.33 + 33.34 — summed in hundredths, so float drift cannot fail it.
    assert.equal(validateSplit(split(33.33, 33.33, 33.34, 0)).valid, true);
    assert.equal(splitTotal(split(33.33, 33.33, 33.34, 0)), 100);
  });

  it('BR-12b: rejects a negative or above-100 channel even when the sum is 100', () => {
    assert.equal(validateSplit(split(110, -10, 0, 0)).reason, 'RANGE');
  });

  it('BR-12b: the PATCH body is refused (null) for an invalid split, so nothing is sent', () => {
    assert.equal(buildConfigUpdate(split(70, 10, 10, 11), { effectiveFrom: '2026-12-02' }), null);
  });
});

describe('BR-13 HORECA / B2B are not allocation buckets', () => {
  it('BR-13a: the update body carries only the four AllocationChannel values', () => {
    const body = buildConfigUpdate(split(70, 10, 10, 10), { effectiveFrom: '2026-12-02' });
    assert.ok(body);
    assert.deepEqual(
      body.channels.map((c) => c.channel),
      ['ONLINE', 'LIVE_MARKET', 'RESERVE', 'BUFFER'],
    );
  });

  it('BR-13a: a non-zero HORECA or B2B share is invalid and is never sent', () => {
    const s: ChannelSplit = { ...split(60, 10, 10, 10), HORECA: 10 };
    assert.equal(splitTotal(s), 100);
    assert.equal(validateSplit(s).reason, 'DEFERRED_CHANNEL');
    assert.equal(buildConfigUpdate(s, { effectiveFrom: '2026-12-02' }), null);
  });

  it('BR-13: HORECA and B2B are displayed but marked deferred', () => {
    const deferred = DISPLAY_CHANNELS.filter((c) => c.apiChannel === null).map((c) => c.key);
    assert.deepEqual(deferred, ['HORECA', 'B2B']);
  });
});

describe('BR-148 / BR-166 allocation configuration', () => {
  it('BR-148a: reads the four configured channels into a split totalling 100', () => {
    const s = splitFromConfig({
      effectiveFrom: '2026-09-01',
      channels: [
        { channel: 'ONLINE', percentage: 70 },
        { channel: 'LIVE_MARKET', percentage: 10 },
        { channel: 'RESERVE', percentage: 10 },
        { channel: 'BUFFER', percentage: 10 },
      ],
    });
    assert.deepEqual(s, split(70, 10, 10, 10));
    assert.equal(splitTotal(s), 100);
  });

  it('BR-166a: a per-warehouse, per-produce update carries every dimension and the sum guard', () => {
    const body = buildConfigUpdate(split(50, 20, 20, 10), {
      effectiveFrom: '2026-12-02',
      warehouseId: 'w1',
      cropId: 'c1',
      grade: 'GRADE_1',
    });
    assert.deepEqual(body, {
      effectiveFrom: '2026-12-02',
      warehouseId: 'w1',
      cropId: 'c1',
      grade: 'GRADE_1',
      channels: [
        { channel: 'ONLINE', percentage: 50 },
        { channel: 'LIVE_MARKET', percentage: 20 },
        { channel: 'RESERVE', percentage: 20 },
        { channel: 'BUFFER', percentage: 10 },
      ],
    });
    assert.equal(
      buildConfigUpdate(split(50, 20, 20, 9), { effectiveFrom: '2026-12-02', cropId: 'c1', grade: 'GRADE_1' }),
      null,
    );
  });

  it('BR-166a: a produce row is on the default split when the resolved config is not crop-specific', () => {
    assert.equal(isDefaultSplit({ effectiveFrom: '2026-09-01', cropId: null, channels: [] }), true);
    assert.equal(isDefaultSplit({ effectiveFrom: '2026-09-01', cropId: 'c1', grade: 'GRADE_1', channels: [] }), false);
  });
});

describe('Override Split summary', () => {
  const label = (c: string): string => ({ ONLINE: 'Online', LIVE_MARKET: 'Live Market', RESERVE: 'Reserve', BUFFER: 'Buffer' })[c] ?? c;

  it('BR-13a: the default split summary lists only the four allocation buckets', () => {
    assert.equal(
      splitSummary(split(30, 20, 20, 30), label),
      'Online 30%, Live Market 20%, Reserve 20%, Buffer 30%',
    );
  });

  it('BR-166a: "Before" is the produce override only when the config resolved at crop level', () => {
    const override = { effectiveFrom: '2026-11-01', warehouseId: 'w1', cropId: 'c1', grade: 'GRADE_1', channels: [
      { channel: 'ONLINE', percentage: 50 }, { channel: 'LIVE_MARKET', percentage: 20 },
      { channel: 'RESERVE', percentage: 20 }, { channel: 'BUFFER', percentage: 10 },
    ] };
    assert.deepEqual(previousOverride(override), split(50, 20, 20, 10));
    assert.equal(previousOverride({ ...override, cropId: null }), null);
    assert.equal(previousOverride(null), null);
  });
});

describe('allocation figures', () => {
  const rows = [
    { warehouseId: 'w1', channel: 'ONLINE', allocatedQtyKg: '70.000', consumedQtyKg: '10.500', reservedQtyKg: '1.000', availableQtyKg: '58.500' },
    { warehouseId: 'w1', channel: 'BUFFER', allocatedQtyKg: '10.000', availableQtyKg: '10.000' },
    { warehouseId: 'w2', channel: 'ONLINE', allocatedQtyKg: '30.000' },
    { warehouseId: 'w2', channel: 'RESERVE', allocatedQtyKg: '10.000' },
  ];

  it('sums allocated / consumed / reserved / available per channel in integer grams', () => {
    const t = channelTotals(rows);
    assert.deepEqual(t.ONLINE, { allocatedGrams: 100_000, consumedGrams: 10_500, reservedGrams: 1_000, availableGrams: 58_500 });
    assert.deepEqual(t.HORECA, { allocatedGrams: 0, consumedGrams: 0, reservedGrams: 0, availableGrams: 0 });
  });

  it('derives each channel share of the allocated quantity, or null with nothing allocated', () => {
    const s = derivedSplit(rows.filter((r) => r.warehouseId === 'w2'));
    assert.ok(s);
    assert.equal(s.ONLINE, 75);
    assert.equal(s.RESERVE, 25);
    assert.equal(derivedSplit([]), null);
  });

  it('groups ACTIVE batches by crop and grade, in grams', () => {
    const produce = aggregateProduce([
      { id: 'b1', warehouseId: 'w1', cropId: 'c1', cropName: 'Beans', grade: 'GRADE_1', qtyAvailableKg: '45.250', receivedOn: '2026-11-01', status: 'ACTIVE' },
      { id: 'b2', warehouseId: 'w2', cropId: 'c1', cropName: 'Beans', grade: 'GRADE_1', qtyAvailableKg: '4.750', receivedOn: '2026-11-02', status: 'ACTIVE' },
      { id: 'b3', warehouseId: 'w1', cropId: 'c1', cropName: 'Beans', grade: 'GRADE_2', qtyAvailableKg: '1.000', receivedOn: '2026-11-02', status: 'ACTIVE' },
      { id: 'b4', warehouseId: 'w1', cropId: 'c2', cropName: 'Carrot', grade: 'GRADE_1', qtyAvailableKg: '9.000', receivedOn: '2026-11-02', status: 'DEPLETED' },
    ]);
    assert.deepEqual(
      produce.map((p) => [p.cropName, p.grade, p.stockGrams]),
      [
        ['Beans', 'GRADE_1', 50_000],
        ['Beans', 'GRADE_2', 1_000],
      ],
    );
  });

  it('offers 0..100 in steps of 5 and always includes the current value', () => {
    const opts = percentOptions(33);
    assert.equal(opts[0], 0);
    assert.equal(opts[opts.length - 1], 100);
    assert.ok(opts.includes(33));
    assert.ok(opts.includes(35));
  });
});
