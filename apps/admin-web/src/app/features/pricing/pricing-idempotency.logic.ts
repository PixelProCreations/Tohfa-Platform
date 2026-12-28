/**
 * Idempotency-Key helpers for the money-moving writes (root CLAUDE.md 2.4), ported from the mobile app (origin/Dev:
 * shell/api/idempotency.ts, roles/admin/api/hookHelpers.ts). One key per user action: a retry of the same body
 * replays the same key, a changed body or a finished action gets a new one.
 */
export interface IdempotencyKeyCache {
  keyFor: (fingerprint: string) => string;
  /** Call once the action is stored (or abandoned), so the next one gets a fresh key. */
  reset: () => void;
}

export function createIdempotencyKeyCache(generate: () => string = () => crypto.randomUUID()): IdempotencyKeyCache {
  let current: { fingerprint: string; key: string } | null = null;
  return {
    keyFor(fingerprint: string): string {
      if (current === null || current.fingerprint !== fingerprint) current = { fingerprint, key: generate() };
      return current.key;
    },
    reset(): void {
      current = null;
    },
  };
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) out[key] = sortKeys((value as Record<string, unknown>)[key]);
    return out;
  }
  return value;
}

/** A stable string for a request body: the same logical body maps to the same key whatever order it was built in. */
export function bodyFingerprint(body: unknown): string {
  return JSON.stringify(sortKeys(body)) ?? 'undefined';
}
