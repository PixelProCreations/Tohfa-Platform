/**
 * New Diary Entry Step 3 — Workforce "Add Worker" picks from the farmer's
 * REGISTERED workers (Workforce module) instead of only adding a blank row.
 *
 * What must hold:
 * - "Add Worker" opens a picker that loads the roster only when opened.
 * - Picked workers become rows pre-filled with name + role. The wage is
 *   pre-filled only when the registered wage is in the row's unit (per hour);
 *   a daily/monthly wage is never converted (no guessed hours-per-day).
 * - A worker already in this entry is shown as already added and cannot be
 *   added twice.
 * - "Add someone else" still adds the old empty typed row.
 * - Loading, empty and error (+ Retry) states.
 * - The create body sends `workerId` only for a row picked from the registered
 *   workers (BR-273: that labour counts in the worker's payroll); a typed row
 *   has no `workerId` key. wageRatePaise stays integer paise (root CLAUDE.md §2.2).
 *
 * Plain Node + react-test-renderer, native modules and API modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Alert: { alert: () => undefined },
  Image: 'Image',
  Modal: 'Modal',
  Platform: { OS: 'ios', select: (obj: Record<string, unknown>) => obj['ios'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StatusBar: { currentHeight: 0 },
  StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {} },
  Switch: 'Switch',
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

vi.mock('@tohfa/mobile-ui', () => ({
  DatePicker: 'DatePicker',
  EmptyState: 'EmptyState',
  SafeAreaView: 'SafeAreaView',
  ScreenStatusBar: 'ScreenStatusBar',
  SkeletonScreen: 'SkeletonScreen',
}));

vi.mock('../native/documentPicker', () => ({ default: { pickSingle: vi.fn(), isCancel: vi.fn(), types: {} } }));
vi.mock('react-native-image-picker', () => ({ launchCamera: vi.fn() }));
vi.mock('../api/registration', () => ({ signUpload: vi.fn() }));
vi.mock('../api/uploader', () => ({ uploadWithResume: vi.fn() }));

const diaryApi = vi.hoisted(() => ({
  createDiaryEntry: vi.fn(),
  attachDiaryPhoto: vi.fn(),
}));
vi.mock('../api/farmDiary', () => diaryApi);

const workforceApi = vi.hoisted(() => ({
  listMyWorkers: vi.fn(),
}));
vi.mock('../api/workforce', () => workforceApi);

const farmsApi = vi.hoisted(() => ({
  getFarms: vi.fn(),
}));
vi.mock('../api/farms', () => farmsApi);

import { NewFarmDiaryEntryStep3Screen } from '../screens/farm/diary/NewFarmDiaryEntryStep3Screen';
import {
  isRegisteredWorkerAlreadyAdded,
  registeredWorkerPrefill,
} from '../screens/farm/diary/diaryWorkerPicker';
import type { Worker } from '../api/workforce';
import { setLocale, t } from '../../../i18n/farmer';

// ── helpers ──────────────────────────────────────────────────────────────

function textOf(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textOf).join('');
}

function allTexts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => textOf(n));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function render(el: React.ReactElement): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(el);
  });
  await flush();
  return tree;
}

const byLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === 'TouchableOpacity' && n.props['accessibilityLabel'] === label,
  );

const byTestId = (tree: renderer.ReactTestRenderer, testID: string) =>
  tree.root.findAll((n) => n.props['testID'] === testID && typeof n.type === 'string');

async function tap(node: ReactTestInstance | undefined): Promise<void> {
  if (!node) throw new Error('tap target not found');
  await act(async () => {
    (node.props['onPress'] as () => void)();
  });
  await flush();
}

function pickerModal(tree: renderer.ReactTestRenderer): ReactTestInstance {
  const found = tree.root.findAll(
    (n) => (n.type as unknown) === 'Modal' && n.props['testID'] === 'worker-picker-modal',
  );
  if (found.length !== 1) throw new Error(`expected one worker picker modal, found ${found.length}`);
  return found[0]!;
}

function pickerTexts(tree: renderer.ReactTestRenderer): string[] {
  return pickerModal(tree)
    .findAll((n) => (n.type as unknown) === 'Text')
    .map((n) => textOf(n));
}

const pickerOption = (tree: renderer.ReactTestRenderer, workerId: string) =>
  byTestId(tree, `worker-picker-option-${workerId}`)[0];

/** The editable name TextInputs of the worker rows, in order. */
function workerNameInputs(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll(
    (n) =>
      (n.type as unknown) === 'TextInput' &&
      n.props['placeholder'] === t('farmer.farmDiary.newEntry.step3.workerNamePlaceholder'),
  );
}

/** The wage TextInputs of the worker rows, in order (placeholder "0.00"). */
function wageInputs(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'TextInput' && n.props['placeholder'] === '0.00');
}

/** The hours TextInputs of the worker rows, in order (placeholder "0.0"). */
function hoursInputs(tree: renderer.ReactTestRenderer): ReactTestInstance[] {
  return tree.root.findAll((n) => (n.type as unknown) === 'TextInput' && n.props['placeholder'] === '0.0');
}

async function type(node: ReactTestInstance | undefined, value: string): Promise<void> {
  if (!node) throw new Error('input not found');
  await act(async () => {
    (node.props['onChangeText'] as (v: string) => void)(value);
  });
}

async function enableWorkforce(tree: renderer.ReactTestRenderer): Promise<void> {
  const sw = tree.root.find((n) => (n.type as unknown) === 'Switch');
  await act(async () => {
    (sw.props['onValueChange'] as (v: boolean) => void)(true);
  });
}

const addWorkerLabel = () => t('farmer.farmDiary.newEntry.step3.addWorkerButton');
const addManualLabel = () => t('farmer.farmDiary.newEntry.step3.addManualWorkerButton');
const addSelectedLabel = () => t('farmer.farmDiary.newEntry.step3.workerPickerAddSelected');

function worker(overrides: Partial<Worker> & Pick<Worker, 'id' | 'name'>): Worker {
  return {
    farmId: 'farm-1',
    roleTitle: null,
    dateOfBirth: null,
    gender: null,
    idProofUploadId: null,
    photoUploadId: null,
    bankAccountNo: null,
    ifscCode: null,
    upiId: null,
    payType: 'daily',
    payRatePaise: 50000,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: null,
    ...overrides,
  };
}

const RAVI = worker({ id: 'wk-ravi', name: 'Ravi Kumar', roleTitle: 'Harvester', payType: 'daily', payRatePaise: 50000 });
const MEENA = worker({ id: 'wk-meena', name: 'Meena', roleTitle: 'Supervisor', payType: 'monthly', payRatePaise: 1500000 });
const ARUN = worker({ id: 'wk-arun', name: 'Arun', roleTitle: null, payType: 'daily', payRatePaise: 40000 });

function renderStep3(onSave = vi.fn()): Promise<renderer.ReactTestRenderer> {
  return render(
    <NewFarmDiaryEntryStep3Screen
      appliesTo="FARM"
      categoryKey="farm_maintenance"
      subActivityKey="farm_maintenance.fencing_boundary_work"
      entryCategory="Maintenance"
      entrySubActivity="Fencing/boundary work"
      activityOn="2026-12-08"
      activityTime="09:15"
      onSave={onSave}
    />,
  );
}

async function openPicker(tree: renderer.ReactTestRenderer): Promise<void> {
  await tap(byLabel(tree, addWorkerLabel())[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
  farmsApi.getFarms.mockResolvedValue([{ id: 'farm-1', name: 'Home farm' }]);
  workforceApi.listMyWorkers.mockResolvedValue([RAVI, MEENA, ARUN]);
  diaryApi.createDiaryEntry.mockResolvedValue({ id: 'entry-1' });
});

// ── pure mapping ─────────────────────────────────────────────────────────

describe('registered worker -> diary row mapping', () => {
  it('pre-fills name and role; a daily or monthly wage is NOT carried into the per-hour row', () => {
    expect(registeredWorkerPrefill(RAVI)).toEqual({
      registeredWorkerId: 'wk-ravi',
      name: 'Ravi Kumar',
      role: 'Harvester',
      wageRatePaise: 0,
      wageRateInput: '',
    });
    expect(registeredWorkerPrefill(MEENA)).toMatchObject({ wageRatePaise: 0, wageRateInput: '' });
    expect(registeredWorkerPrefill(ARUN)).toMatchObject({ role: '' });
  });

  it('pre-fills the wage as integer paise only when the registered wage is per hour', () => {
    const hourly = worker({ id: 'wk-h', name: 'Hari', roleTitle: 'Picker', payType: 'hourly', payRatePaise: 8050 });
    const prefill = registeredWorkerPrefill(hourly);
    expect(prefill.wageRatePaise).toBe(8050);
    expect(Number.isInteger(prefill.wageRatePaise)).toBe(true);
    expect(prefill.wageRateInput).toBe('80.50');
  });

  it('a worker is already added when a row carries its id, or a row has the same name and role', () => {
    expect(isRegisteredWorkerAlreadyAdded([], RAVI)).toBe(false);
    expect(isRegisteredWorkerAlreadyAdded([{ registeredWorkerId: 'wk-ravi', name: 'Edited', role: '' }], RAVI)).toBe(true);
    expect(isRegisteredWorkerAlreadyAdded([{ name: ' ravi kumar ', role: 'harvester' }], RAVI)).toBe(true);
    expect(isRegisteredWorkerAlreadyAdded([{ name: 'Ravi Kumar', role: 'Supervisor' }], RAVI)).toBe(false);
    expect(isRegisteredWorkerAlreadyAdded([{ name: '', role: '' }], RAVI)).toBe(false);
  });
});

// ── the screen ───────────────────────────────────────────────────────────

describe('Step 3 Workforce: Add Worker picks from registered workers', () => {
  it('the picker opens on "Add Worker" and lists the registered workers with name and role (loaded only when opened)', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    expect(workforceApi.listMyWorkers).not.toHaveBeenCalled();
    expect(pickerModal(tree).props['visible']).toBe(false);

    await openPicker(tree);

    expect(pickerModal(tree).props['visible']).toBe(true);
    expect(farmsApi.getFarms).toHaveBeenCalledTimes(1);
    expect(workforceApi.listMyWorkers).toHaveBeenCalledWith('farm-1');
    const texts = pickerTexts(tree);
    expect(texts).toContain(t('farmer.farmDiary.newEntry.step3.workerPickerTitle'));
    expect(texts).toContain('Ravi Kumar');
    expect(texts).toContain('Harvester');
    expect(texts).toContain('Meena');
    expect(texts).toContain('Supervisor');
    expect(texts).toContain('Arun');
    // Opening the picker adds nothing by itself.
    expect(workerNameInputs(tree)).toHaveLength(0);
  });

  it('shows a loading state while the roster is on its way', async () => {
    let resolve!: (v: Worker[]) => void;
    workforceApi.listMyWorkers.mockReturnValue(new Promise<Worker[]>((r) => (resolve = r)));
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);

    expect(pickerModal(tree).findAll((n) => (n.type as unknown) === 'ActivityIndicator')).toHaveLength(1);
    expect(pickerTexts(tree)).toContain(t('farmer.common.loading'));

    await act(async () => resolve([RAVI]));
    await flush();
    expect(pickerModal(tree).findAll((n) => (n.type as unknown) === 'ActivityIndicator')).toHaveLength(0);
    expect(pickerTexts(tree)).toContain('Ravi Kumar');
  });

  it('picking two workers shows a tick on each and adds two rows pre-filled with name and role; the per-day/month wage is left empty', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);

    const addSelected = () => byTestId(tree, 'worker-picker-add-selected')[0]!;
    expect(addSelected().props['disabled']).toBe(true);

    await tap(pickerOption(tree, 'wk-ravi'));
    await tap(pickerOption(tree, 'wk-meena'));
    expect(pickerOption(tree, 'wk-ravi')!.props['accessibilityState']).toMatchObject({ checked: true });
    expect(pickerOption(tree, 'wk-meena')!.props['accessibilityState']).toMatchObject({ checked: true });
    expect(pickerOption(tree, 'wk-arun')!.props['accessibilityState']).toMatchObject({ checked: false });
    expect(byTestId(tree, 'worker-picker-tick-wk-ravi')).toHaveLength(1);
    expect(byTestId(tree, 'worker-picker-tick-wk-arun')).toHaveLength(0);

    // Tapping again un-picks.
    await tap(pickerOption(tree, 'wk-arun'));
    await tap(pickerOption(tree, 'wk-arun'));
    expect(pickerOption(tree, 'wk-arun')!.props['accessibilityState']).toMatchObject({ checked: false });

    expect(addSelected().props['disabled']).toBe(false);
    await tap(addSelected());

    expect(pickerModal(tree).props['visible']).toBe(false);
    expect(workerNameInputs(tree).map((n) => n.props['value'])).toEqual(['Ravi Kumar', 'Meena']);
    const texts = allTexts(tree);
    expect(texts).toContain('Harvester');
    expect(texts).toContain('Supervisor');
    // Registered wages are per day / per month; the row is per hour -> not guessed.
    expect(wageInputs(tree).map((n) => n.props['value'])).toEqual(['', '']);
    expect(hoursInputs(tree).map((n) => n.props['value'])).toEqual(['', '']);
  });

  it('an hourly registered wage is pre-filled and counts in the total cost exactly (integer paise)', async () => {
    const hourly = worker({ id: 'wk-h', name: 'Hari', roleTitle: 'Picker', payType: 'hourly', payRatePaise: 8050 });
    workforceApi.listMyWorkers.mockResolvedValue([hourly]);
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-h'));
    await tap(byTestId(tree, 'worker-picker-add-selected')[0]);

    expect(wageInputs(tree).map((n) => n.props['value'])).toEqual(['80.50']);
    await type(hoursInputs(tree)[0], '3');
    expect(allTexts(tree)).toContain('₹ 241.50');
  });

  it('a worker already in this entry is shown as already added, cannot be picked, and is not added twice', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-ravi'));
    await tap(byTestId(tree, 'worker-picker-add-selected')[0]);
    expect(workerNameInputs(tree)).toHaveLength(1);

    // Edit the pre-filled name: the row still remembers which registered worker it is.
    await type(workerNameInputs(tree)[0], 'Ravi K');

    await openPicker(tree);
    const ravi = pickerOption(tree, 'wk-ravi')!;
    expect(ravi.props['disabled']).toBe(true);
    expect(ravi.props['accessibilityState']).toMatchObject({ disabled: true });
    expect(pickerTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step3.workerPickerAlreadyAdded'));

    await tap(ravi);
    expect(pickerOption(tree, 'wk-ravi')!.props['accessibilityState']).toMatchObject({ checked: false });
    expect(byTestId(tree, 'worker-picker-add-selected')[0]!.props['disabled']).toBe(true);
    expect(workerNameInputs(tree)).toHaveLength(1);

    // A row the farmer typed with the same name and role also counts as added.
    await tap(byTestId(tree, 'worker-picker-cancel')[0]);
    expect(pickerModal(tree).props['visible']).toBe(false);
    await tap(byLabel(tree, addManualLabel())[0]);
    await type(workerNameInputs(tree)[1], 'Arun');
    await openPicker(tree);
    expect(pickerOption(tree, 'wk-arun')!.props['disabled']).toBe(true);
    expect(pickerOption(tree, 'wk-meena')!.props['disabled']).toBe(false);
  });

  it('"Add someone else" still adds the old empty typed row, without loading the roster', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await tap(byLabel(tree, addManualLabel())[0]);

    expect(workforceApi.listMyWorkers).not.toHaveBeenCalled();
    expect(pickerModal(tree).props['visible']).toBe(false);
    expect(workerNameInputs(tree).map((n) => n.props['value'])).toEqual(['']);
    expect(wageInputs(tree).map((n) => n.props['value'])).toEqual(['']);
    expect(hoursInputs(tree).map((n) => n.props['value'])).toEqual(['']);
  });

  it('empty roster: says there are no registered workers and still offers the manual option', async () => {
    workforceApi.listMyWorkers.mockResolvedValue([]);
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);

    expect(pickerTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step3.workerPickerEmpty'));
    await tap(byTestId(tree, 'worker-picker-add-manual')[0]);
    expect(pickerModal(tree).props['visible']).toBe(false);
    expect(workerNameInputs(tree).map((n) => n.props['value'])).toEqual(['']);
  });

  it('no farm yet counts as an empty roster (no workers call)', async () => {
    farmsApi.getFarms.mockResolvedValue([]);
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);
    expect(workforceApi.listMyWorkers).not.toHaveBeenCalled();
    expect(pickerTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step3.workerPickerEmpty'));
  });

  it('error: shows the error with Retry, and Retry loads the roster again', async () => {
    workforceApi.listMyWorkers.mockRejectedValueOnce(new Error('network down'));
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);

    expect(pickerTexts(tree)).toContain(t('farmer.farmDiary.newEntry.step3.workerPickerError'));
    expect(pickerTexts(tree)).not.toContain('Ravi Kumar');
    const retry = byTestId(tree, 'worker-picker-retry')[0]!;
    expect(retry.props['accessibilityLabel']).toBe(t('farmer.common.retry'));
    await tap(retry);

    expect(workforceApi.listMyWorkers).toHaveBeenCalledTimes(2);
    expect(pickerTexts(tree)).not.toContain(t('farmer.farmDiary.newEntry.step3.workerPickerError'));
    expect(pickerTexts(tree)).toContain('Ravi Kumar');
  });

  it('Cancel closes the picker and adds nothing', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-ravi'));
    await tap(byTestId(tree, 'worker-picker-cancel')[0]);
    expect(pickerModal(tree).props['visible']).toBe(false);
    expect(workerNameInputs(tree)).toHaveLength(0);
    expect(byTestId(tree, 'worker-picker-cancel')[0]!.props['accessibilityLabel']).toBe(t('farmer.common.cancel'));
  });

  it('BR-273: the create body sends workerId only for a row picked from the registered workers, with integer paise', async () => {
    const onSave = vi.fn();
    const tree = await renderStep3(onSave);
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-ravi'));
    await tap(byTestId(tree, 'worker-picker-add-selected')[0]);
    await tap(byLabel(tree, addManualLabel())[0]);

    await type(hoursInputs(tree)[0], '8');
    await type(wageInputs(tree)[0], '62.5');
    await type(workerNameInputs(tree)[1], 'Day helper');
    await type(hoursInputs(tree)[1], '4');
    await type(wageInputs(tree)[1], '50');

    const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
    await type(minutesInput, '30');
    await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]);

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as { workers: Record<string, unknown>[] };
    expect(body.workers).toEqual([
      // Picked from the roster: linked by id so the server can count it in that worker's payroll (BR-273).
      { workerId: 'wk-ravi', name: 'Ravi Kumar', role: 'Harvester', hoursWorked: 8, wageRatePaise: 6250, paymentStatus: 'PENDING' },
      // The server requires a role (min 1 character): a typed row with no role is sent as "Worker".
      { name: 'Day helper', role: t('farmer.farmDiary.newEntry.step3.defaultWorkerRole'), hoursWorked: 4, wageRatePaise: 5000, paymentStatus: 'PENDING' },
    ]);
    // The registered row carries exactly one extra key; the typed row has no workerId key at all
    // (not `workerId: undefined`), so it never reaches payroll.
    expect(Object.keys(body.workers[0]!).sort()).toEqual(['hoursWorked', 'name', 'paymentStatus', 'role', 'wageRatePaise', 'workerId']);
    expect(Object.keys(body.workers[1]!).sort()).toEqual(['hoursWorked', 'name', 'paymentStatus', 'role', 'wageRatePaise']);
    expect('workerId' in body.workers[1]!).toBe(false);
    for (const w of body.workers) {
      expect(Number.isInteger(w['wageRatePaise'])).toBe(true);
    }
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('BR-273: a picked worker whose name was edited is still sent with its workerId', async () => {
    const tree = await renderStep3();
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-ravi'));
    await tap(byTestId(tree, 'worker-picker-add-selected')[0]);
    await type(workerNameInputs(tree)[0], 'Ravi K');
    await type(hoursInputs(tree)[0], '2');
    await type(wageInputs(tree)[0], '100');
    const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
    await type(minutesInput, '30');
    await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]);

    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as { workers: Record<string, unknown>[] };
    expect(body.workers).toEqual([
      { workerId: 'wk-ravi', name: 'Ravi K', role: 'Harvester', hoursWorked: 2, wageRatePaise: 10000, paymentStatus: 'PENDING' },
    ]);
  });
});

describe('Step 3 Workforce: a worker without a role is still saved (server requires role >= 1 char)', () => {
  it('a registered worker with no role title is sent with the default role, never an empty string', async () => {
    const onSave = vi.fn();
    const tree = await renderStep3(onSave);
    await enableWorkforce(tree);
    await openPicker(tree);
    await tap(pickerOption(tree, 'wk-arun'));
    await tap(byTestId(tree, 'worker-picker-add-selected')[0]);
    await type(hoursInputs(tree)[0], '5');
    await type(wageInputs(tree)[0], '80');
    const minutesInput = tree.root.find((n) => n.props['testID'] === 'diary-field-minutes');
    await type(minutesInput, '30');
    await tap(byLabel(tree, t('farmer.farmDiary.newEntry.step3.saveEntryButton'))[0]);

    expect(diaryApi.createDiaryEntry).toHaveBeenCalledTimes(1);
    const body = diaryApi.createDiaryEntry.mock.calls[0]![0] as { workers: { role: string }[] };
    expect(body.workers).toHaveLength(1);
    expect(body.workers[0]!.role).toBe(t('farmer.farmDiary.newEntry.step3.defaultWorkerRole'));
    expect(body.workers[0]!.role.length).toBeGreaterThan(0);
  });
});

describe('i18n: every new worker-picker string exists in English and Tamil', () => {
  it('has the keys in both catalogues', () => {
    const en = farmerEn as Record<string, string>;
    const ta = farmerTa as Record<string, string>;
    for (const key of [
      'farmer.farmDiary.newEntry.step3.addManualWorkerButton',
      'farmer.farmDiary.newEntry.step3.workerPickerTitle',
      'farmer.farmDiary.newEntry.step3.workerPickerAddSelected',
      'farmer.farmDiary.newEntry.step3.workerPickerAlreadyAdded',
      'farmer.farmDiary.newEntry.step3.workerPickerEmpty',
      'farmer.farmDiary.newEntry.step3.workerPickerError',
    ]) {
      expect(en[key], `EN ${key}`).toBeTruthy();
      expect(ta[key], `TA ${key}`).toBeTruthy();
      expect(ta[key], `TA ${key} is translated`).not.toBe(en[key]);
    }
    expect(en['farmer.farmDiary.newEntry.step3.workerPickerEmpty']).toBe('You have no registered workers yet');
  });
});
