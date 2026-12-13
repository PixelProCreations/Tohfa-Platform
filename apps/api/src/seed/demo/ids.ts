/**
 * Deterministic identifiers for the demo seed.
 *
 * WHY uuid v5: a re-run must address the same rows, so every row the seed inserts itself gets an
 * id derived from a stable key (`demoId('user:farmer-kotagiri')`), never `gen_random_uuid()`.
 * Rows that a real service creates (applications, farmers, farms, plots, crops, certificates,
 * bank accounts, wallets) keep the service's own random id; the seed finds them again by a
 * natural key that hangs off a deterministic id (usually the user id), see stageA.ts.
 */
import { createHash } from 'node:crypto';

/** Fixed namespace for every demo id. Changing it orphans every demo row already seeded. */
export const DEMO_NAMESPACE = '6f1c2b9e-4d7a-5e3b-9c41-7a0d2e5f8b13';

function uuidBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex');
}

/** RFC 4122 version-5 UUID of `name` in `namespace`. */
export function uuidV5(name: string, namespace: string = DEMO_NAMESPACE): string {
  const hash = createHash('sha1').update(uuidBytes(namespace)).update(name, 'utf8').digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The demo id for a stable key such as `user:farmer-kotagiri`. */
export function demoId(key: string): string {
  return uuidV5(`tohfa-demo:${key}`);
}

/**
 * The Idempotency-Key a demo step sends to a service that requires one. Fixed per stage and
 * entity, so a replayed step is answered from `idempotency_keys` instead of acting twice.
 */
export function demoIdempotencyKey(stage: string, entity: string): string {
  return `demo:${stage}:${entity}`;
}
