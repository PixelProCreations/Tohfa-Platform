import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import DocumentPicker from '../../../../native/documentPicker';
import { formatErrorMessage } from '../../../../../../shell/api/client';
import { t } from '../../../../../../i18n/farmer';
import { getFarms, getPlots, type Farm, type Plot } from '../../../../api/farms';
import { defaultSoilFarmId } from '../soilFarmChoice';
import { signUpload } from '../../../../api/registration';
import { uploadWithResume } from '../../../../api/uploader';
import { createSoilTest, type CreateSoilTestInput, type LimeStatus } from '../../../../api/soil';
import {
  BYTES_FALLBACK,
  BYTES_PER_MB,
  DEFAULT_REPORT_FILE_NAME,
  PRESET_WATER_SOURCES_SEPARATOR,
} from './constants';
import { addOneYear, formatSoilDate, toIsoDate } from './dateUtils';
import { st } from './i18n';
import { useFieldValidation } from '../../../../utils/validation';
import { SOIL_TEST_FIELD_ORDER, soilTestRules } from './validation';
import {
  clearSoilTestDraft,
  peekSoilTestDraft,
  saveSoilTestDraft,
  type SoilTestDraft,
} from '../../../../storage/soilTestDraft';

const SIZE_DECIMALS = 1;
const MIME_PDF = 'application/pdf';
const MIME_IMAGE = 'image/jpeg';

export interface SavedSoilTestData {
  testDate: string;
  nextDue: string;
  ph: number;
  oc: number;
  ec: number;
  tds?: number | null | undefined;
  nitrogen?: number | null | undefined;
  phosphorus?: number | null | undefined;
  potassium?: number | null | undefined;
  limeStatus: string;
  waterSources?: string | undefined;
  documentName?: string | undefined;
}

export interface AttachedDoc {
  name: string;
  size: string;
  uri: string;
}

export type TextFieldName =
  | 'testDate'
  | 'nextDue'
  | 'organicCarbon'
  | 'ph'
  | 'ec'
  | 'tds'
  | 'nitrogen'
  | 'phosphorus'
  | 'potassium'
  | 'limeStatus';

export interface SoilTestFormState {
  // Form values
  testDate: string;
  nextDue: string;
  organicCarbon: string;
  ph: string;
  ec: string;
  tds: string;
  nitrogen: string;
  phosphorus: string;
  potassium: string;
  limeStatus: string;
  attachedDoc: AttachedDoc | null;
  // Plot / farm context
  /** The farmer's farms; the Farm field lets them choose when there are 2+. */
  farms: Farm[];
  farmsLoading: boolean;
  farmsLoadError: string | null;
  /** The farm this test is saved against (preselected from the `farmId` option). */
  selectedFarmId: string;
  /** The chosen farm's zones, listed by the Zone field (only ever this farm's). */
  plots: Plot[];
  /** The chosen zone; the first zone until the farmer picks another. */
  plotId: string;
  /**
   * The farm `plotId` was loaded for. Save requires it to equal `selectedFarmId`,
   * so a zone from the previously chosen farm can never be submitted.
   */
  plotFarmId: string;
  plotLoading: boolean;
  plotLoadError: string | null;
  /** True when plotLoadError is a failed request (Retry offered), not "this farm has no zones". */
  plotLoadFailed: boolean;
  waterSourcesText: string;
  // Submission
  saving: boolean;
  saveError: string | null;
  docPickError: string | null;
  savedSuccess: SavedSoilTestData | null;
  // Pickers
  testDatePickerVisible: boolean;
  nextDuePickerVisible: boolean;
  limePickerVisible: boolean;
  farmPickerVisible: boolean;
  zonePickerVisible: boolean;
}

const initialState: SoilTestFormState = {
  testDate: '',
  nextDue: '',
  organicCarbon: '',
  ph: '',
  ec: '',
  tds: '',
  nitrogen: '',
  phosphorus: '',
  potassium: '',
  limeStatus: '',
  attachedDoc: null,
  farms: [],
  farmsLoading: true,
  farmsLoadError: null,
  selectedFarmId: '',
  plots: [],
  plotId: '',
  plotFarmId: '',
  plotLoading: true,
  plotLoadError: null,
  plotLoadFailed: false,
  // Empty until the farm's real water sources load; the UI renders "Not set".
  // This used to default to "Borewell · Rainwater harvesting", which a farmer
  // with no recorded sources saw (and had saved into the success modal) as theirs.
  waterSourcesText: '',
  saving: false,
  saveError: null,
  docPickError: null,
  savedSuccess: null,
  testDatePickerVisible: false,
  nextDuePickerVisible: false,
  limePickerVisible: false,
  farmPickerVisible: false,
  zonePickerVisible: false,
};

function waterSourcesTextFor(farms: readonly Farm[], farmId: string): string {
  const farm = farms.find((f) => f.id === farmId);
  return (farm?.waterSources ?? []).join(PRESET_WATER_SOURCES_SEPARATOR);
}

/** The form values a draft carries back from the water-source editor (see storage/soilTestDraft.ts). */
function stateFromDraft(draft: SoilTestDraft | null): SoilTestFormState {
  if (!draft) return initialState;
  const { routeFarmId: _routeFarmId, plotId: _plotId, ...values } = draft;
  // The zone is applied once the farm's zones have loaded (the zones effect).
  return { ...initialState, ...values };
}

type Action = { type: 'patch'; patch: Partial<SoilTestFormState> };

function reducer(state: SoilTestFormState, action: Action): SoilTestFormState {
  return { ...state, ...action.patch };
}

interface Options {
  /** Farm to preselect (the hub's current farm); '' or unknown falls back to the primary farm. */
  farmId: string;
  onBack?: (() => void) | undefined;
  onSave?: (() => void) | undefined;
  /** Opens the farm's water-source editor (Field Context) for the farm chosen in the form. */
  onEditWaterSources?: ((farmId: string) => void) | undefined;
}

/**
 * All state and side effects of the Upload Soil Test screen.
 *
 * Twenty-odd independent `useState`s were collapsed into one reducer so the
 * save/load flows update related fields (loading + error + plot id, saving +
 * error) together instead of as a cascade of separate renders.
 */
export function useSoilTestForm({ farmId, onBack, onSave, onEditWaterSources }: Options) {
  // Back from the water-source editor remounts this form: start from the draft
  // saved when Edit was tapped, if there is one for this entry.
  const [restored] = useState(() => peekSoilTestDraft(farmId));
  const [state, dispatch] = useReducer(reducer, restored, stateFromDraft);
  /** Farm / zone from the draft, applied once by the load effects below, then dropped. */
  const restoredFarmId = useRef(restored?.selectedFarmId ?? '');
  const restoredPlotId = useRef(restored?.plotId ?? '');
  // Used once: whatever happens next (Save, Cancel, Back) the next new test opens blank.
  useEffect(() => {
    clearSoilTestDraft();
  }, []);
  const patch = useCallback(
    (p: Partial<SoilTestFormState>) => dispatch({ type: 'patch', patch: p }),
    [],
  );

  const fieldValues = useMemo(
    () => ({
      testDate: state.testDate,
      nextDue: state.nextDue,
      organicCarbon: state.organicCarbon,
      ph: state.ph,
      ec: state.ec,
      tds: state.tds,
      nitrogen: state.nitrogen,
      phosphorus: state.phosphorus,
      potassium: state.potassium,
    }),
    [
      state.testDate,
      state.nextDue,
      state.organicCarbon,
      state.ph,
      state.ec,
      state.tds,
      state.nitrogen,
      state.phosphorus,
      state.potassium,
    ],
  );
  const rules = useMemo(() => soilTestRules(state.testDate), [state.testDate]);
  const validation = useFieldValidation({ values: fieldValues, rules, order: SOIL_TEST_FIELD_ORDER });

  /** Bumped by the farms-load Retry to re-run the farms effect. */
  const [farmsReloadKey, setFarmsReloadKey] = useState(0);

  // 1. Which farm. The `farmId` option (the hub's current farm) is only a
  // preselection: the farmer can pick any of their farms in the Farm field. A
  // caller that does not know the farm passes '' and gets the primary farm.
  useEffect(() => {
    let cancelled = false;
    patch({ farmsLoading: true, farmsLoadError: null });
    void (async () => {
      try {
        const farms = await getFarms();
        if (cancelled) return;
        const draftFarm = restoredFarmId.current;
        restoredFarmId.current = '';
        const chosen = draftFarm && farms.some((f) => f.id === draftFarm)
          ? draftFarm
          : defaultSoilFarmId(farms, farmId);
        if (chosen !== draftFarm) restoredPlotId.current = '';
        patch({
          farms,
          farmsLoading: false,
          selectedFarmId: chosen,
          waterSourcesText: waterSourcesTextFor(farms, chosen),
          ...(chosen ? {} : { plotLoadError: st('error.noFarm'), plotLoading: false }),
        });
      } catch (err) {
        if (!cancelled) {
          patch({
            farmsLoading: false,
            farmsLoadError: formatErrorMessage(err, t('farmer.soil.farm.loadErrorMessage')),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [farmId, farmsReloadKey, patch]);

  /** Bumped by the zones-load Retry to re-run the zones effect. */
  const [zonesReloadKey, setZonesReloadKey] = useState(0);

  // 2. The chosen farm's zones, listed by the Zone field; the first is
  // preselected. Re-runs whenever the farm changes; the cleanup drops a slow
  // response for the previous farm so it cannot land on the new one.
  const { selectedFarmId } = state;
  useEffect(() => {
    if (!selectedFarmId) return undefined;
    let cancelled = false;
    patch({
      plots: [],
      plotId: '',
      plotFarmId: '',
      plotLoading: true,
      plotLoadError: null,
      plotLoadFailed: false,
    });
    void (async () => {
      try {
        const plots = await getPlots(selectedFarmId);
        if (cancelled) return;
        const firstPlot = plots[0];
        const draftPlot = plots.find((p) => p.id === restoredPlotId.current);
        restoredPlotId.current = '';
        if (!firstPlot) {
          patch({ plotLoadError: st('error.noZones') });
        } else {
          patch({ plots, plotId: (draftPlot ?? firstPlot).id, plotFarmId: selectedFarmId });
        }
      } catch (err) {
        if (!cancelled) {
          patch({ plotLoadError: formatErrorMessage(err, st('error.loadZones')), plotLoadFailed: true });
        }
      } finally {
        if (!cancelled) patch({ plotLoading: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedFarmId, zonesReloadKey, patch]);

  /** Farm field choice: switches the farm and clears its zone until the new farm's zones load. */
  const selectFarm = useCallback(
    (nextFarmId: string) => {
      if (nextFarmId === state.selectedFarmId) {
        patch({ farmPickerVisible: false });
        return;
      }
      patch({
        selectedFarmId: nextFarmId,
        plots: [],
        plotId: '',
        plotFarmId: '',
        plotLoading: true,
        plotLoadError: null,
        saveError: null,
        farmPickerVisible: false,
        waterSourcesText: waterSourcesTextFor(state.farms, nextFarmId),
      });
    },
    [patch, state.selectedFarmId, state.farms],
  );

  const retryFarms = useCallback(() => setFarmsReloadKey((k) => k + 1), []);
  const retryZones = useCallback(() => setZonesReloadKey((k) => k + 1), []);

  /**
   * Zone field choice. Only a zone in the list loaded for the chosen farm is
   * accepted, so a plot of another farm can never become the one saved.
   */
  const selectZone = useCallback(
    (nextPlotId: string) => {
      const belongs = state.plots.some((p) => p.id === nextPlotId);
      patch(belongs ? { plotId: nextPlotId, zonePickerVisible: false } : { zonePickerVisible: false });
    },
    [patch, state.plots],
  );

  const setField = useCallback(
    (name: TextFieldName, value: string) => patch({ [name]: value }),
    [patch],
  );

  /**
   * Edit on the water source. The router unmounts this form while Field Context
   * is open, so everything entered is kept as a draft the remounted form starts from.
   */
  const editWaterSources = () => {
    saveSoilTestDraft({
      routeFarmId: farmId,
      testDate: state.testDate,
      nextDue: state.nextDue,
      organicCarbon: state.organicCarbon,
      ph: state.ph,
      ec: state.ec,
      tds: state.tds,
      nitrogen: state.nitrogen,
      phosphorus: state.phosphorus,
      potassium: state.potassium,
      limeStatus: state.limeStatus,
      attachedDoc: state.attachedDoc,
      selectedFarmId: state.selectedFarmId,
      plotId: state.plotFarmId === state.selectedFarmId ? state.plotId : '',
    });
    onEditWaterSources?.(state.selectedFarmId);
  };

  const handleSuccessModalClose = () => {
    patch({ savedSuccess: null });
    if (onSave) {
      onSave();
    } else if (onBack) {
      onBack();
    }
  };

  const handleSelectTestDate = (date: Date) => {
    // Auto-suggest next due date as test date + 1 year (editable).
    patch({
      testDate: formatSoilDate(date),
      nextDue: formatSoilDate(addOneYear(date)),
      testDatePickerVisible: false,
    });
  };

  const handleSelectNextDue = (date: Date) => {
    patch({ nextDue: formatSoilDate(date), nextDuePickerVisible: false });
  };

  const handlePickDocument = async () => {
    try {
      const picked = await DocumentPicker.pickSingle({
        type: [DocumentPicker.types.pdf, DocumentPicker.types.images],
        copyTo: 'cachesDirectory',
      });
      const sizeMB = ((picked.size ?? BYTES_FALLBACK) / BYTES_PER_MB).toFixed(SIZE_DECIMALS);
      const isPdf = (picked.name ?? '').toLowerCase().endsWith('.pdf');
      patch({
        attachedDoc: {
          name: picked.name ?? DEFAULT_REPORT_FILE_NAME,
          size: st('lab.meta', {
            size: sizeMB,
            kind: st(isPdf ? 'lab.kind.pdf' : 'lab.kind.image'),
          }),
          uri: picked.fileCopyUri ?? picked.uri,
        },
        docPickError: null,
      });
    } catch (err) {
      // User cancelling the picker is not an error -- just leave attachedDoc
      // untouched. Any other failure must be shown to the farmer, never
      // papered over with a fabricated "attached" document (that previously
      // let the UI claim a real file was attached when nothing was picked).
      if (!DocumentPicker.isCancel(err)) {
        patch({ docPickError: formatErrorMessage(err, st('error.attachDocument')) });
      }
    }
  };

  const handleSave = async () => {
    const {
      testDate,
      nextDue,
      organicCarbon,
      ph,
      ec,
      tds,
      nitrogen,
      phosphorus,
      potassium,
      limeStatus,
      attachedDoc,
      selectedFarmId: saveFarmId,
      plotId,
      plotFarmId,
      waterSourcesText,
    } = state;
    patch({ saveError: null });

    // Per-field messages render under each input; the banner below stays for the
    // blank-required / unparseable-date backstops.
    if (!validation.validateAll().valid) return;

    if (!testDate.trim() || !nextDue.trim() || !organicCarbon.trim() || !ph.trim() || !ec.trim()) {
      patch({ saveError: st('error.requiredFields') });
      return;
    }

    const isoTestDate = toIsoDate(testDate);
    const isoNextDue = toIsoDate(nextDue);
    if (!isoTestDate || !isoNextDue) {
      patch({ saveError: st('error.invalidDate') });
      return;
    }
    // The zone must belong to the farm being saved: right after a farm switch the
    // new farm's zones may still be loading, and the old farm's zone must not go.
    if (
      !saveFarmId ||
      !plotId ||
      plotFarmId !== saveFarmId ||
      !state.plots.some((p) => p.id === plotId)
    ) {
      patch({ saveError: st('error.noZoneForTest') });
      return;
    }

    patch({ saving: true, saveError: null });
    try {
      // Lab report upload. POST /uploads/sign returns the
      // uploads-table row id (`id`) alongside the signed target, so it can be
      // linked to this soil test record as `labReportUploadId` -- soil.service.ts's
      // requireOwnUpload looks it up by primary key and rejects anything the
      // caller doesn't own.
      let labReportUploadId: string | undefined;
      if (attachedDoc) {
        try {
          const fileResp = await fetch(attachedDoc.uri);
          const buffer = await fileResp.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          const contentType = attachedDoc.name.toLowerCase().endsWith('.pdf')
            ? MIME_PDF
            : MIME_IMAGE;
          const signed = await signUpload({
            purpose: 'SOIL_TEST_REPORT',
            fileName: attachedDoc.name,
            contentType,
            sizeBytes: bytes.length,
          });
          await uploadWithResume({
            uploadUrl: signed.uploadUrl,
            fileUrl: signed.fileUrl,
            resumable: signed.resumable ?? false,
            data: bytes,
            contentType,
            headers: signed.headers,
            method: signed.method,
          });
          labReportUploadId = signed.id;
        } catch {
          // Stop here rather than save without the report. Saving anyway used to
          // show the file name in the success modal, so the farmer believed the
          // report was attached when it was not. The document stays attached, so
          // Save retries the upload; removing it saves the test without one.
          patch({ saveError: st('error.uploadReport') });
          return;
        }
      }

      const body: CreateSoilTestInput = {
        testDate: isoTestDate,
        nextDueDate: isoNextDue,
        organicCarbonPct: parseFloat(organicCarbon),
        ph: parseFloat(ph),
        ecDsPerM: parseFloat(ec),
        ...(tds.trim() ? { tdsPpm: Math.round(parseFloat(tds)) } : {}),
        ...(nitrogen.trim() ? { nitrogenKgPerHa: parseFloat(nitrogen) } : {}),
        ...(phosphorus.trim() ? { phosphorusKgPerHa: parseFloat(phosphorus) } : {}),
        ...(potassium.trim() ? { potassiumKgPerHa: parseFloat(potassium) } : {}),
        ...(limeStatus ? { limeStatus: limeStatus as LimeStatus } : {}),
        ...(labReportUploadId ? { labReportUploadId } : {}),
      };

      const saved = await createSoilTest(saveFarmId, plotId, body);

      patch({
        savedSuccess: {
          testDate,
          nextDue,
          ph: saved.ph,
          oc: saved.organicCarbonPct,
          ec: saved.ecDsPerM,
          tds: saved.tdsPpm ?? (tds.trim() ? parseFloat(tds) : null),
          nitrogen: saved.nitrogenKgPerHa ?? (nitrogen.trim() ? parseFloat(nitrogen) : null),
          phosphorus:
            saved.phosphorusKgPerHa ?? (phosphorus.trim() ? parseFloat(phosphorus) : null),
          potassium: saved.potassiumKgPerHa ?? (potassium.trim() ? parseFloat(potassium) : null),
          limeStatus: saved.limeStatus || limeStatus,
          waterSources: waterSourcesText,
          documentName: attachedDoc?.name,
        },
      });
    } catch (err) {
      patch({ saveError: formatErrorMessage(err, st('error.save')) });
    } finally {
      patch({ saving: false });
    }
  };

  return {
    state,
    patch,
    validation,
    setField,
    selectFarm,
    retryFarms,
    selectZone,
    retryZones,
    editWaterSources,
    handleSuccessModalClose,
    handleSelectTestDate,
    handleSelectNextDue,
    handlePickDocument,
    handleSave,
  };
}
