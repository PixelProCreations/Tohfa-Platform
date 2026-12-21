/**
 * Approved inputs for LogFertigationScreen, from the admin-managed catalogue
 * (GET /inputs, BR-304), and the units the screen offers.
 *
 * The farmer app used to carry its own typed-in list of five inputs. It no
 * longer does: every name, type, method, unit, PHI, dosage text and N-P-K
 * percentage here comes from the server. When the server has no approved
 * input (or the list fails to load) the picker says so -- it never falls back
 * to a list of its own.
 *
 * Deliberately NOT here: unit prices and default quantities. The quantity box
 * starts empty and the farmer types what they actually applied.
 */
import { useCallback, useEffect, useState } from 'react';
import type { CropInputUnit } from '../../../api/crops';
import {
  listApprovedInputs,
  listMyInputSuggestions,
  type ApprovedInput,
  type InputSuggestion,
  type InputType,
} from '../../../api/inputs';
import type { TranslationKey } from '../../../../../i18n/farmer';

/** Units offered on this screen, as the API's `CropInputUnit` enum, with display labels. */
export const FERTIGATION_UNITS: readonly { unit: CropInputUnit; labelKey: TranslationKey }[] = [
  { unit: 'KG', labelKey: 'farmer.logFertigation.unit.kg' },
  { unit: 'LITRE', labelKey: 'farmer.logFertigation.unit.litre' },
  { unit: 'GRAM', labelKey: 'farmer.logFertigation.unit.gram' },
  { unit: 'ML', labelKey: 'farmer.logFertigation.unit.ml' },
];

/** Labels for a unit an admin set as an input's default that the picker does not list. */
const EXTRA_UNIT_LABEL_KEY: Partial<Record<CropInputUnit, TranslationKey>> = {
  BAG: 'farmer.inputHistory.unit.BAG',
  TONNE: 'farmer.inputHistory.unit.TONNE',
  OTHER: 'farmer.addInput.unit.OTHER',
};

export function unitLabelKey(unit: CropInputUnit): TranslationKey {
  return (
    FERTIGATION_UNITS.find((u) => u.unit === unit)?.labelKey ??
    EXTRA_UNIT_LABEL_KEY[unit] ??
    'farmer.addInput.unit.OTHER'
  );
}

const INPUT_TYPE_LABEL_KEY: Record<InputType, TranslationKey> = {
  FERTILIZER: 'farmer.logFertigation.inputType.FERTILIZER',
  MANURE: 'farmer.logFertigation.inputType.MANURE',
  BIO_INPUT: 'farmer.logFertigation.inputType.BIO_INPUT',
  PESTICIDE: 'farmer.logFertigation.inputType.PESTICIDE',
  OTHER: 'farmer.logFertigation.inputType.OTHER',
};

export function inputTypeLabelKey(type: InputType): TranslationKey {
  return INPUT_TYPE_LABEL_KEY[type];
}

/** One approved input as the screen uses it. */
export interface FertigationInputChoice {
  id: string;
  /** Sent verbatim as `inputName`. */
  name: string;
  /** Sent as `inputType`; an input with no type is sent as OTHER. */
  backendType: InputType;
  /** The type the admin set, or null (the Type box then shows "—", not "Other"). */
  adminType: InputType | null;
  /** The admin's application method (a method NAME), or '' when not set. */
  method: string;
  /** The admin's default unit, or null (the screen then uses its first unit). */
  unit: CropInputUnit | null;
  /** The admin's PHI in days as text, or '' when not set (never an invented 0). */
  phiDays: string;
  /** The admin's dosage guidance text, or null. */
  dosage: string | null;
  /** BR-56 N-P-K percentages, sent with the log only when set. */
  nitrogenPct: number | null;
  phosphorusPct: number | null;
  potassiumPct: number | null;
}

export function toFertigationInputChoice(input: ApprovedInput): FertigationInputChoice {
  return {
    id: input.id,
    name: input.name,
    backendType: input.inputType ?? 'OTHER',
    adminType: input.inputType ?? null,
    method: input.applicationMethod ?? '',
    unit: input.defaultUnit,
    phiDays: typeof input.phiDays === 'number' ? String(input.phiDays) : '',
    dosage: input.dosage && input.dosage.trim() !== '' ? input.dosage : null,
    nitrogenPct: typeof input.nitrogenPct === 'number' ? input.nitrogenPct : null,
    phosphorusPct: typeof input.phosphorusPct === 'number' ? input.phosphorusPct : null,
    potassiumPct: typeof input.potassiumPct === 'number' ? input.potassiumPct : null,
  };
}

/** The N-P-K part of the crop-input POST body: only the percentages the admin set. */
export function npkBodyFor(choice: FertigationInputChoice): {
  nitrogenPct?: number;
  phosphorusPct?: number;
  potassiumPct?: number;
} {
  return {
    ...(choice.nitrogenPct === null ? {} : { nitrogenPct: choice.nitrogenPct }),
    ...(choice.phosphorusPct === null ? {} : { phosphorusPct: choice.phosphorusPct }),
    ...(choice.potassiumPct === null ? {} : { potassiumPct: choice.potassiumPct }),
  };
}

export type ListLoadState = 'loading' | 'ready' | 'error';

/** GET /inputs (approved only), with a Retry the farmer can see. */
export function useApprovedInputs(): {
  state: ListLoadState;
  items: FertigationInputChoice[];
  retry: () => void;
} {
  const [loaded, setLoaded] = useState<{ state: ListLoadState; items: FertigationInputChoice[] }>({
    state: 'loading',
    items: [],
  });
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded({ state: 'loading', items: [] });
    listApprovedInputs()
      .then((items) => {
        if (!cancelled) setLoaded({ state: 'ready', items: items.map(toFertigationInputChoice) });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: 'error', items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]);

  const retry = useCallback(() => setReloadCount((n) => n + 1), []);
  return { state: loaded.state, items: loaded.items, retry };
}

/** GET /inputs/suggestions: the farmer's own requests, so they can see their status. */
export function useMyInputSuggestions(): {
  state: ListLoadState;
  items: InputSuggestion[];
  reload: () => void;
} {
  const [loaded, setLoaded] = useState<{ state: ListLoadState; items: InputSuggestion[] }>({
    state: 'loading',
    items: [],
  });
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listMyInputSuggestions()
      .then((items) => {
        if (!cancelled) setLoaded({ state: 'ready', items });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ state: 'error', items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]);

  const reload = useCallback(() => setReloadCount((n) => n + 1), []);
  return { state: loaded.state, items: loaded.items, reload };
}
