/** The farmer's Audit tab asks the API only for a farmer the API can know (the farmers module still shows demo farmers). */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isServerFarmerId } from '../src/app/features/audits/audits-farmer.logic';

it('knows a server farmer id from a demo one', () => {
  assert.equal(isServerFarmerId('3f2c1a9e-0000-4000-8000-000000000001'), true);
  assert.equal(isServerFarmerId('farmer-001'), false);
  assert.equal(isServerFarmerId(''), false);
});
