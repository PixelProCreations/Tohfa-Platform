/** Accounts & Finance requests: query strings, the mandatory Idempotency-Key and its life across retries (CLAUDE.md 2.4). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { financeQuery, moneyHeaders, writeFingerprint } from '../src/app/features/finance/finance-api.logic';
import { createIdempotencyKeyCache } from '../src/app/features/pricing/pricing-idempotency.logic';

describe('financeQuery', () => {
  it('sends only the filters that are set, as strings', () => {
    assert.deepEqual(financeQuery({ status: 'PENDING_APPROVAL', limit: 1, cursor: undefined, farmerId: '', from: null }), {
      status: 'PENDING_APPROVAL',
      limit: '1',
    });
    assert.deepEqual(financeQuery({}), {});
  });
});

describe('the Idempotency-Key of a money write', () => {
  it('refuses to build a request without a key', () => {
    assert.deepEqual(moneyHeaders('k-1'), { 'Idempotency-Key': 'k-1' });
    assert.throws(() => moneyHeaders(''), /Idempotency-Key/);
    assert.throws(() => moneyHeaders('   '), /Idempotency-Key/);
  });

  it('replays the key on a retry and renews it only for another action or after success', () => {
    let n = 0;
    const keys = createIdempotencyKeyCache(() => `key-${(n += 1)}`);
    const approve = writeFingerprint('approve', 'p1', { note: 'ok' });
    assert.equal(keys.keyFor(approve), 'key-1');
    assert.equal(keys.keyFor(writeFingerprint('approve', 'p1', { note: 'ok' })), 'key-1');
    assert.equal(keys.keyFor(writeFingerprint('approve', 'p2', { note: 'ok' })), 'key-2');
    const again = keys.keyFor(approve);
    keys.reset();
    assert.notEqual(keys.keyFor(approve), again);
  });

  it('never shares a key between approving and rejecting the same payout', () => {
    assert.notEqual(writeFingerprint('approve', 'p1', {}), writeFingerprint('reject', 'p1', {}));
  });

  it('gives the same fingerprint whatever order the body was built in', () => {
    assert.equal(writeFingerprint('expense', '', { a: '1', b: '2' }), writeFingerprint('expense', '', { b: '2', a: '1' }));
  });
});
