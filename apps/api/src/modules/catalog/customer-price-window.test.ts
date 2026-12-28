/**
 * BR-282 / BR-283 without a database: the SQL every customer-price reader sends (catalog, cart and
 * the counter sale) is captured through a fake Executor. The PostgreSQL versions are
 * catalog.unpriced.db.test.ts and pricing/pricing.window-*.db.test.ts; those are skipped or fail
 * where no migrated test database exists, and this money path must not go untested there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/pool.js';
import { cartRepo } from '../cart/cart.repo.js';
import { salesRepo } from '../sales/sales.repo.js';
import { catalogRepo } from './catalog.repo.js';

const CROP = '20000000-0000-4000-8000-000000000282';
const WAREHOUSE = '10000000-0000-4000-8000-000000000282';

interface Call {
  sql: string;
  params: unknown[];
}

function capture(rows: unknown[] = []): { db: Executor; calls: Call[] } {
  const calls: Call[] = [];
  const db = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows };
    },
  } as unknown as Executor;
  return { db, calls };
}

const READERS: [string, (db: Executor) => Promise<unknown>][] = [
  ['catalog list', (db) => catalogRepo.listProducts(db, { limit: 20, sort: 'NAME_ASC' })],
  ['catalog search', (db) => catalogRepo.searchProducts(db, { q: 'carrot', limit: 20 })],
  ['catalog featured', (db) => catalogRepo.getFeaturedProducts(db, WAREHOUSE)],
  ['catalog detail', (db) => catalogRepo.getProductById(db, CROP)],
  ['catalog grades', (db) => catalogRepo.listProductGrades!(db, CROP)],
  ['cart', (db) => cartRepo.findActiveRetailPrice(db, CROP, 'GRADE_1')],
  ['counter sale', (db) => salesRepo.activePrice(db, CROP, 'GRADE_1')],
];

/** The price statement a reader sent, with the value bound to its "today" placeholder. */
async function priceCall(read: (db: Executor) => Promise<unknown>): Promise<Call & { today: unknown }> {
  const { db, calls } = capture();
  await read(db);
  const call = calls.find((c) => c.sql.includes('fair_prices'))!;
  const placeholder = /effective_to >= \$(\d+)::date/.exec(call.sql);
  return { ...call, today: placeholder ? call.params[Number(placeholder[1]) - 1] : undefined };
}

describe('BR-282 / BR-283: every customer-price reader (SQL sent, no database)', () => {
  beforeEach(() => {
    // 02:00 IST on 28 Dec is 20:30 UTC on 27 Dec: the two calendars disagree.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T20:30:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it.each(READERS)('BR-282a/b: %s keeps a window in force on its last day (effective_to is inclusive)', async (_name, read) => {
    const { sql } = await priceCall(read);
    expect(sql).not.toMatch(/effective_to\s*>\s*[^=\s]/);
    expect(sql.match(/effective_to >= \$\d+::date/g)).toHaveLength(2);
  });

  it.each(READERS)('BR-282g: %s uses the Asia/Kolkata day, not the UTC session day', async (_name, read) => {
    const { sql, today } = await priceCall(read);
    expect(sql).not.toContain('CURRENT_DATE');
    expect(today).toBe('2026-12-28');
  });

  it.each(READERS)('BR-283: %s never sends an invented price', async (_name, read) => {
    const { sql } = await priceCall(read);
    expect(sql).not.toContain("'50.00'");
  });

  it.each(READERS.slice(0, 5))('BR-283a-d: %s leaves out a product with neither a retail price nor a ceiling', async (_name, read) => {
    const { sql } = await priceCall(read);
    expect(sql).toContain('(rp.price IS NOT NULL OR fp.ceiling_price IS NOT NULL)');
  });

  it('BR-283e: the cart reports no price as null, never as an amount', async () => {
    const { db } = capture([{ price: null, cropName: 'Carrot' }]);
    expect(await cartRepo.findActiveRetailPrice(db, CROP, 'GRADE_1')).toEqual({ price: null, cropName: 'Carrot' });
  });

  it.each(['PRICE_ASC', 'PRICE_DESC'] as const)('BR-283i: %s sorts the price as a number, not as text', async (sort) => {
    const { db, calls } = capture();
    await catalogRepo.listProducts(db, { limit: 20, sort });
    expect(calls[0]!.sql).toContain('ORDER BY COALESCE(rp.price, fp.ceiling_price)');
  });
});
