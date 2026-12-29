import { useMemo, useReducer } from 'react';
import { fromPaise } from '@tohfa/shared-types';
import type { CropMasterResponse, FarmCropResponse, SeedQuantityUnit } from '../../../../api/crops';
import type { DiaryPlot } from '../../../../api/farmDiary';
import { formatDisplayDate, GRADE_FROM_API, isoToDisplayDate, parseDisplayDate, type UiGrade } from './constants';
import { suggestHarvestDate } from './harvestSuggestion';

export type DateField = 'plantation' | 'harvest';

export interface NewCropFormState {
  step: 1 | 2;

  // Real picker data (crop_master + this farmer's plots), loaded once on mount.
  plots: DiaryPlot[];
  cropMasterList: CropMasterResponse[];
  loadingOptions: boolean;
  optionsError: unknown | null;

  // Step 1: Basic
  cropName: string;
  selectedCropMasterId: string | null;
  seedVariety: string;
  seedCompany: string;
  quantityUsed: string;
  quantityUnit: SeedQuantityUnit;
  costRs: string;

  // Step 2: Dates & Grade
  selectedZone: string;
  selectedPlotId: string | null;
  areaAcres: string;
  plantationDate: string;
  /** Display date ("22 Feb 2027"), or '' when not set (it is optional when saving). */
  expectedHarvestDate: string;
  /**
   * BR-301: the farmer picked the expected harvest date by hand. From then on a
   * change of crop or planting date never overwrites it; until then it follows
   * the crop's own suggestion (or stays empty when there is none).
   */
  harvestDateEdited: boolean;
  expectedQtyKg: string;
  /**
   * Always set when creating (starts at Grade A). Null only when editing a crop
   * saved without a grade: no button is shown as chosen, and none is invented.
   */
  expectedGrade: UiGrade | null;

  // Submit state
  isSubmitting: boolean;
  submitError: string;
  fieldErrors: Record<string, string>;

  // Modal pickers
  showCropPicker: boolean;
  showUnitPicker: boolean;
  showZonePicker: boolean;

  // Calendar modal
  showDatePicker: boolean;
  activeDateField: DateField;
  calendarViewYear: number;
  calendarViewMonth: number;
  selectedCalendarDate: Date;
}

/** Fields a caller may set directly with `set`. */
export type NewCropFormPatch = Partial<NewCropFormState>;

export type NewCropAction =
  | { type: 'set'; patch: NewCropFormPatch }
  | { type: 'optionsLoaded'; plots: DiaryPlot[]; crops: CropMasterResponse[] }
  | { type: 'editLoaded'; plots: DiaryPlot[]; crops: CropMasterResponse[]; farmCrop: FarmCropResponse }
  | { type: 'selectCrop'; crop: CropMasterResponse }
  | { type: 'selectZone'; plot: DiaryPlot }
  | { type: 'openCalendar'; field: DateField }
  | { type: 'prevMonth' }
  | { type: 'nextMonth' }
  | { type: 'confirmDate' };

function areaText(plot: DiaryPlot): string {
  return plot.areaAcres !== null ? String(plot.areaAcres) : '';
}

/** The selected crop's master row, if it is in the loaded list. */
function selectedCrop(state: NewCropFormState): CropMasterResponse | undefined {
  return state.cropMasterList.find((c) => c.id === state.selectedCropMasterId);
}

/**
 * BR-301: re-derive the expected harvest date from the selected crop and the
 * planting date, unless the farmer picked it by hand. No suggestion (perennial
 * crop, or days to harvest not set) leaves it empty; there is no fixed default.
 */
function withSuggestedHarvest(state: NewCropFormState): NewCropFormState {
  if (state.harvestDateEdited) return state;
  const suggestion = suggestHarvestDate(selectedCrop(state), parseDisplayDate(state.plantationDate));
  return {
    ...state,
    expectedHarvestDate: suggestion.kind === 'date' ? formatDisplayDate(suggestion.date) : '',
  };
}

export function initialNewCropState(): NewCropFormState {
  const now = new Date();
  return {
    step: 1,
    plots: [],
    cropMasterList: [],
    loadingOptions: true,
    optionsError: null,
    cropName: '',
    selectedCropMasterId: null,
    seedVariety: '',
    seedCompany: '',
    quantityUsed: '',
    quantityUnit: 'grams',
    costRs: '',
    selectedZone: '',
    selectedPlotId: null,
    areaAcres: '',
    plantationDate: formatDisplayDate(now),
    expectedHarvestDate: '',
    harvestDateEdited: false,
    expectedQtyKg: '',
    expectedGrade: 'Grade A',
    isSubmitting: false,
    submitError: '',
    fieldErrors: {},
    showCropPicker: false,
    showUnitPicker: false,
    showZonePicker: false,
    showDatePicker: false,
    activeDateField: 'plantation',
    calendarViewYear: now.getFullYear(),
    calendarViewMonth: now.getMonth(),
    selectedCalendarDate: now,
  };
}

export function newCropReducer(state: NewCropFormState, action: NewCropAction): NewCropFormState {
  switch (action.type) {
    case 'set':
      return { ...state, ...action.patch };
    case 'optionsLoaded': {
      const next: NewCropFormState = {
        ...state,
        plots: action.plots,
        cropMasterList: action.crops,
      };
      const firstPlot = action.plots[0];
      if (firstPlot) {
        next.selectedZone = firstPlot.name;
        next.selectedPlotId = firstPlot.id;
        next.areaAcres = areaText(firstPlot);
      }
      const firstCrop = action.crops[0];
      if (firstCrop) {
        next.cropName = firstCrop.name;
        next.selectedCropMasterId = firstCrop.id;
      }
      return withSuggestedHarvest(next);
    }
    case 'editLoaded': {
      // Editing: every field comes from the saved crop, nothing from the create
      // defaults. Zone and crop type are shown but cannot change (the server's
      // update body has no plotId / cropMasterId).
      const row = action.farmCrop;
      const plot = action.plots.find((p) => p.id === row.plotId);
      const plantationDate = isoToDisplayDate(row.plantedOn);
      const expectedHarvestDate = isoToDisplayDate(row.expectedHarvestOn);
      return {
        ...state,
        plots: action.plots,
        cropMasterList: action.crops,
        selectedPlotId: row.plotId,
        selectedZone: plot?.name ?? '',
        areaAcres: plot ? areaText(plot) : '',
        selectedCropMasterId: row.cropMasterId,
        cropName: row.cropName,
        seedVariety: row.seedVariety ?? '',
        seedCompany: row.seedCompany ?? '',
        quantityUsed: row.seedQuantity !== null ? String(row.seedQuantity) : '',
        quantityUnit: row.seedQuantityUnit ?? state.quantityUnit,
        costRs: row.seedCostPaise !== null ? fromPaise(row.seedCostPaise) : '',
        plantationDate,
        expectedHarvestDate,
        // A saved harvest date is the farmer's own: a later planting-date change must not overwrite it.
        harvestDateEdited: expectedHarvestDate !== '',
        expectedQtyKg: row.expectedYieldKg !== null ? String(row.expectedYieldKg) : '',
        expectedGrade: row.expectedGrade !== null ? GRADE_FROM_API[row.expectedGrade] : null,
      };
    }
    case 'selectCrop':
      return withSuggestedHarvest({
        ...state,
        cropName: action.crop.name,
        selectedCropMasterId: action.crop.id,
        showCropPicker: false,
      });
    // When the plot changes, auto-fill Area from the plot's own recorded size
    // (informational display only — CreateFarmCropBody has no area field).
    case 'selectZone':
      return {
        ...state,
        selectedZone: action.plot.name,
        selectedPlotId: action.plot.id,
        areaAcres: areaText(action.plot),
        showZonePicker: false,
      };
    case 'openCalendar': {
      // An empty expected harvest date opens the calendar at the planting date.
      const initialDate = parseDisplayDate(
        action.field === 'harvest' && state.expectedHarvestDate ? state.expectedHarvestDate : state.plantationDate,
      );
      return {
        ...state,
        activeDateField: action.field,
        selectedCalendarDate: initialDate,
        calendarViewYear: initialDate.getFullYear(),
        calendarViewMonth: initialDate.getMonth(),
        showDatePicker: true,
      };
    }
    case 'prevMonth':
      return state.calendarViewMonth === 0
        ? { ...state, calendarViewMonth: 11, calendarViewYear: state.calendarViewYear - 1 }
        : { ...state, calendarViewMonth: state.calendarViewMonth - 1 };
    case 'nextMonth':
      return state.calendarViewMonth === 11
        ? { ...state, calendarViewMonth: 0, calendarViewYear: state.calendarViewYear + 1 }
        : { ...state, calendarViewMonth: state.calendarViewMonth + 1 };
    case 'confirmDate': {
      const formatted = formatDisplayDate(state.selectedCalendarDate);
      if (state.activeDateField === 'plantation') {
        // BR-301: re-suggest the harvest date from the crop's own days to harvest.
        return withSuggestedHarvest({ ...state, plantationDate: formatted, showDatePicker: false });
      }
      return { ...state, expectedHarvestDate: formatted, harvestDateEdited: true, showDatePicker: false };
    }
  }
}

export interface NewCropFormApi {
  state: NewCropFormState;
  set: (patch: NewCropFormPatch) => void;
  optionsLoaded: (plots: DiaryPlot[], crops: CropMasterResponse[]) => void;
  selectCrop: (crop: CropMasterResponse) => void;
  selectZone: (plot: DiaryPlot) => void;
  openCalendar: (field: DateField) => void;
  prevMonth: () => void;
  nextMonth: () => void;
  confirmDate: () => void;
}

/** The screen's own extra: filling the form from a saved crop (the steps never need it). */
export interface NewCropScreenFormApi extends NewCropFormApi {
  editLoaded: (plots: DiaryPlot[], crops: CropMasterResponse[], farmCrop: FarmCropResponse) => void;
}

export function useNewCropForm(): NewCropScreenFormApi {
  const [state, dispatch] = useReducer(newCropReducer, undefined, initialNewCropState);
  // dispatch is referentially stable, so the action creators are too; callers
  // can safely close over them in a mount-only effect / useCallback([]).
  const actions = useMemo(
    () => ({
      set: (patch: NewCropFormPatch) => dispatch({ type: 'set', patch }),
      optionsLoaded: (plots: DiaryPlot[], crops: CropMasterResponse[]) =>
        dispatch({ type: 'optionsLoaded', plots, crops }),
      editLoaded: (plots: DiaryPlot[], crops: CropMasterResponse[], farmCrop: FarmCropResponse) =>
        dispatch({ type: 'editLoaded', plots, crops, farmCrop }),
      selectCrop: (crop: CropMasterResponse) => dispatch({ type: 'selectCrop', crop }),
      selectZone: (plot: DiaryPlot) => dispatch({ type: 'selectZone', plot }),
      openCalendar: (field: DateField) => dispatch({ type: 'openCalendar', field }),
      prevMonth: () => dispatch({ type: 'prevMonth' }),
      nextMonth: () => dispatch({ type: 'nextMonth' }),
      confirmDate: () => dispatch({ type: 'confirmDate' }),
    }),
    [],
  );
  return { state, ...actions };
}
