/**
 * A crop's admin-set reference values (BR-307) for the Log Fertigation
 * reference card and the NPK Contribution screen.
 *
 * These are static numbers an admin typed in the Crop Master: ideal soil pH
 * range and N / P / K in kg PER HECTARE per crop cycle. The app shows them as
 * they are -- no unit conversion, no comparison with what was applied, no
 * "recommendation" (BR-38). A value the admin did not set is the neutral "—",
 * never an estimate.
 */
import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../../../i18n/farmer';
import { getCropReferenceValues, type CropReferenceValues } from '../../../api/crops';

/** Shown for any reference value that is not set (or not loaded). */
export const NO_REFERENCE_VALUE = '—';

/** A reference number as the server sent it (it already holds at most 2 decimals), or "—". */
export function formatReferenceNumber(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : NO_REFERENCE_VALUE;
}

/** "6–7.5" when both pH bounds are set, else "—" (the server stores both or neither). */
export function formatPhRange(reference: CropReferenceValues | null | undefined): string {
  if (!reference) return NO_REFERENCE_VALUE;
  const { soilPhMin, soilPhMax } = reference;
  if (typeof soilPhMin !== 'number' || typeof soilPhMax !== 'number') return NO_REFERENCE_VALUE;
  return t('farmer.cropReference.phRange', { min: String(soilPhMin), max: String(soilPhMax) });
}

/** True when at least one reference value is set (the NPK screen hides an empty block). */
export function hasAnyReferenceValue(reference: CropReferenceValues | null | undefined): boolean {
  if (!reference) return false;
  return [reference.soilPhMin, reference.soilPhMax, reference.nKgPerHa, reference.pKgPerHa, reference.kKgPerHa].some(
    (v) => typeof v === 'number',
  );
}

export type CropReferenceLoadState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * GET /farmers/me/crops/:farmCropId/reference-values for the selected
 * planting. Re-fetches whenever the planting changes; a response for a
 * planting that is no longer selected is ignored. While loading, after a
 * failure, or with no planting, `reference` is null so every value reads "—".
 */
export function useCropReference(farmCropId: string | null | undefined): {
  state: CropReferenceLoadState;
  reference: CropReferenceValues | null;
  retry: () => void;
} {
  const [loaded, setLoaded] = useState<{
    id: string | null;
    state: CropReferenceLoadState;
    reference: CropReferenceValues | null;
  }>({ id: null, state: 'idle', reference: null });
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    if (!farmCropId) {
      setLoaded({ id: null, state: 'idle', reference: null });
      return undefined;
    }
    let cancelled = false;
    setLoaded({ id: farmCropId, state: 'loading', reference: null });
    getCropReferenceValues(farmCropId)
      .then((res) => {
        if (!cancelled) setLoaded({ id: farmCropId, state: 'ready', reference: res?.reference ?? null });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ id: farmCropId, state: 'error', reference: null });
      });
    return () => {
      cancelled = true;
    };
  }, [farmCropId, reloadCount]);

  const retry = useCallback(() => setReloadCount((n) => n + 1), []);

  if (!farmCropId) return { state: 'idle', reference: null, retry };
  // A newly selected planting reads as loading until its own values arrive,
  // never the previous crop's numbers.
  if (loaded.id !== farmCropId) return { state: 'loading', reference: null, retry };
  return { state: loaded.state, reference: loaded.reference, retry };
}
