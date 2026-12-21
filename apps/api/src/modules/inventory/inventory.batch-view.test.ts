import { describe, expect, it } from 'vitest';
import { toBatchView, type BatchRow } from './inventory.repo.js';

function row(over: Partial<BatchRow> = {}): BatchRow {
  return {
    id: '703938df-9929-4b24-abe2-44ffcb35c72f',
    batch_code: 'BATCH-2026-000019',
    warehouse_id: 'c8d7f0ef-3703-4cc4-8d2e-4e5bbf6e4e4f',
    crop_id: '72ed66fe-6ed1-45f7-920c-403866ea092d',
    crop_name: 'Onion',
    grade: 'GRADE_1',
    goods_receipt_id: 'dea2d7ae-acab-450a-866d-e56c28d879f1',
    goods_receipt_number: 'GRN-2026-000020',
    source_farmer_id: '16eb026b-3c37-4595-ab8e-6ff248f440f1',
    qty_received: '150.000',
    qty_available: '150.000',
    cost_per_kg: '40.00',
    storage_location: null,
    received_on: '2026-12-13',
    expiry_on: null,
    status: 'ACTIVE',
    ...over,
  } as BatchRow;
}

describe('batch admin view: traceability names', () => {
  it('returns the goods receipt number and the source farmer name the read joined in', () => {
    const v = toBatchView(row({ source_farmer_name: 'Ganesh' }));
    expect(v.goodsReceiptNumber).toBe('GRN-2026-000020');
    expect(v.sourceFarmerName).toBe('Ganesh');
  });

  it('returns null (not undefined, not the id) when the farmer name is not known', () => {
    const v = toBatchView(row());
    expect(v.sourceFarmerName).toBeNull();
    expect(v.sourceFarmerId).toBe('16eb026b-3c37-4595-ab8e-6ff248f440f1');
  });
});
