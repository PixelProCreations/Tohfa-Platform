/**
 * Loads one admin-managed list for a dropdown. Same abortable useEffect +
 * reload-counter pattern as livestock/useAnimalRecords.ts, plus a small
 * module-level cache: these lists change rarely (an admin edits them), so a
 * form opened twice in a session does not wait for the same list again, and
 * two fields asking for the same list at once share one request.
 *
 * Only a good response is cached. A failed load is never remembered, so the
 * form's Retry (and the next form opened) asks the server again.
 */
import { useCallback, useEffect, useState } from 'react';
import { listCatalogOptions, type CatalogOption, type CatalogOptionKind } from '../../../api/catalogOptions';

export type CatalogLoadState = 'idle' | 'loading' | 'ready' | 'error';

export interface CatalogOptionsState {
  /** 'idle' while disabled (e.g. a breed list with no species chosen yet). */
  state: CatalogLoadState;
  options: CatalogOption[];
  retry: () => void;
}

/** How long a loaded list is reused before it is fetched again. */
const CACHE_TTL_MS = 30 * 60 * 1000;

interface CacheEntry {
  items: CatalogOption[];
  loadedAt: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<CatalogOption[]>>();

function cacheKey(kind: CatalogOptionKind, parentId: string | undefined): string {
  return parentId === undefined ? kind : `${kind}:${parentId}`;
}

function freshEntry(key: string, now: number = Date.now()): CacheEntry | undefined {
  const entry = cache.get(key);
  return entry && now - entry.loadedAt < CACHE_TTL_MS ? entry : undefined;
}

/** Forget every cached list (tests; a future "refresh lists" action). */
export function clearCatalogOptionsCache(): void {
  cache.clear();
  inFlight.clear();
}

/**
 * The list from the cache, the request already under way, or a new request.
 * `force` skips the cache (Retry). The shared request is not tied to any one
 * caller's AbortSignal: a caller that unmounts just ignores the result.
 */
export function loadCatalogOptions(
  kind: CatalogOptionKind,
  parentId?: string,
  force = false,
): Promise<CatalogOption[]> {
  const key = cacheKey(kind, parentId);
  if (!force) {
    const entry = freshEntry(key);
    if (entry) return Promise.resolve(entry.items);
    const pending = inFlight.get(key);
    if (pending) return pending;
  }
  const request = listCatalogOptions(kind, parentId)
    .then((result) => {
      cache.set(key, { items: result.items, loadedAt: Date.now() });
      return result.items;
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

export function useCatalogOptions(
  kind: CatalogOptionKind,
  parentId?: string,
  enabled: boolean = true,
): CatalogOptionsState {
  const key = cacheKey(kind, parentId);
  const [loaded, setLoaded] = useState<{ key: string; state: CatalogLoadState; options: CatalogOption[] }>(() => {
    const entry = enabled ? freshEntry(key) : undefined;
    return entry ? { key, state: 'ready', options: entry.items } : { key, state: enabled ? 'loading' : 'idle', options: [] };
  });
  const [reload, setReload] = useState({ count: 0, force: false });

  useEffect(() => {
    if (!enabled) {
      setLoaded({ key, state: 'idle', options: [] });
      return undefined;
    }
    let cancelled = false;
    const entry = reload.force ? undefined : freshEntry(key);
    if (entry) {
      setLoaded({ key, state: 'ready', options: entry.items });
      return undefined;
    }
    setLoaded({ key, state: 'loading', options: [] });
    loadCatalogOptions(kind, parentId, reload.force)
      .then((items) => {
        if (!cancelled) setLoaded({ key, state: 'ready', options: items });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, state: 'error', options: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [kind, parentId, key, enabled, reload]);

  const retry = useCallback(() => setReload((r) => ({ count: r.count + 1, force: true })), []);

  // A new kind / parent shows as loading until its own list arrives, never
  // the previous parent's options (a breed list of the old species).
  if (loaded.key !== key) return { state: enabled ? 'loading' : 'idle', options: [], retry };
  return { state: loaded.state, options: loaded.options, retry };
}
