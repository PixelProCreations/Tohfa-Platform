import { useCallback, useEffect, useRef, useState } from 'react';
import { getMyDocuments, type FarmerDocumentItem } from '../../../api/farmerDocuments';
import type { WidgetState } from '../../dashboard/dashboardWidgets';
import { toProfileDocumentRows, type ProfileDocumentRow } from './profileDocuments';

/**
 * The Documents modal's list (GET /farmers/me/documents). Loaded each time the
 * modal opens, not with the rest of the Profile screen: the response carries
 * signed URLs nobody may need, and a re-open should show current statuses.
 * Same loading / error / ready shape and abort handling as useProfileAudits.
 */
export function useProfileDocuments(visible: boolean): {
  state: WidgetState<ProfileDocumentRow[]>;
  retry: () => void;
} {
  const [state, setState] = useState<WidgetState<ProfileDocumentRow[]>>({ kind: 'loading' });
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'loading' });
    getMyDocuments(controller.signal).then(
      (items: FarmerDocumentItem[]) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'ready', data: toProfileDocumentRows(items) });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: 'error', error });
      },
    );
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    load();
    return () => controllerRef.current?.abort();
  }, [visible, load]);

  return { state, retry: load };
}
