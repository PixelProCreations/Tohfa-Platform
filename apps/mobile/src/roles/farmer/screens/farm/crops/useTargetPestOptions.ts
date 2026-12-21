/**
 * Target-pest options for Add / Edit Input Applied: the pest library
 * (GET /pest-library, admin-managed). The form stores the chosen pest's NAME
 * in `targetPest`. No list of the app's own: while loading, after a failure or
 * when the library is empty, the picker says so.
 */
import { useCallback, useEffect, useState } from 'react';
import { listPestLibrary, type PestLibraryEntry } from '../../../api/pest';

export type TargetPestLoadState = 'idle' | 'loading' | 'ready' | 'error';

/** `enabled` false (e.g. the form is on the fertigation kind) loads nothing yet. */
export function useTargetPestOptions(enabled: boolean = true): {
  state: TargetPestLoadState;
  pests: PestLibraryEntry[];
  retry: () => void;
} {
  const [loaded, setLoaded] = useState<{ state: TargetPestLoadState; pests: PestLibraryEntry[] }>({
    state: enabled ? 'loading' : 'idle',
    pests: [],
  });
  const [reloadCount, setReloadCount] = useState(0);
  // Once loaded, switching the form kind back and forth does not refetch.
  const [requested, setRequested] = useState(enabled);
  useEffect(() => {
    if (enabled) setRequested(true);
  }, [enabled]);

  useEffect(() => {
    if (!requested) return undefined;
    let cancelled = false;
    setLoaded({ state: 'loading', pests: [] });
    listPestLibrary()
      .then((pests) => {
        if (!cancelled) setLoaded({ state: 'ready', pests });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: 'error', pests: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [requested, reloadCount]);

  const retry = useCallback(() => setReloadCount((n) => n + 1), []);
  return { state: loaded.state, pests: loaded.pests, retry };
}
