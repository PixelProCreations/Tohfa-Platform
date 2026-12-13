/**
 * New crop -> crop / zone / unit picker modals (newCrop/PickerModals.tsx).
 *
 * The crop picker used to render every crop master row as a plain child of a
 * non-scrolling panel. With ~30 crops the panel was taller than the screen:
 * the title and first crops were clipped above the top, the last ones below the
 * bottom, and it could not scroll, so some crops could not be chosen. The fix:
 * the title stays fixed and the option rows live inside a ScrollView whose
 * height is capped to a share of the window height. Short lists are unchanged
 * (the cap is a maxHeight, never a forced height).
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

const WINDOW_HEIGHT = 800;

vi.mock('react-native', () => ({
  Modal: 'Modal',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o['android'] ?? o['default'] },
  useWindowDimensions: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }),
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import { PickerModals } from '../screens/farm/crops/newCrop/PickerModals';
import { nt } from '../screens/farm/crops/newCrop/i18n';
import type { NewCropFormApi } from '../screens/farm/crops/newCrop/useNewCropForm';

const text = (n: ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(text).join('');

function form(crops: number, plots: number): NewCropFormApi {
  return {
    state: {
      showCropPicker: true,
      showZonePicker: true,
      showUnitPicker: false,
      selectedCropMasterId: null,
      selectedPlotId: null,
      quantityUnit: 'kg',
      cropMasterList: Array.from({ length: crops }, (_, i) => ({ id: `c${i}`, name: `Crop ${i}` })),
      plots: Array.from({ length: plots }, (_, i) => ({ id: `p${i}`, name: `Zone ${i}`, areaAcres: null })),
    },
    set: vi.fn(),
    selectCrop: vi.fn(),
    selectZone: vi.fn(),
  } as unknown as NewCropFormApi;
}

function render(f: NewCropFormApi): renderer.ReactTestRenderer {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(React.createElement(PickerModals, { form: f }));
  });
  return tree;
}

/** The visible modals, in source order: crop, unit, zone. */
const modals = (t: renderer.ReactTestRenderer) =>
  t.root.findAll((n) => (n.type as unknown) === 'Modal');

const scrollViews = (m: ReactTestInstance) =>
  m.findAll((n) => (n.type as unknown) === 'ScrollView');

function maxHeightOf(sv: ReactTestInstance): number | string | undefined {
  const flat = ([] as Array<Record<string, unknown> | undefined>)
    .concat(sv.props.style)
    .flat(Infinity as 1) as Array<Record<string, unknown> | undefined>;
  return flat.reduce<number | string | undefined>(
    (acc, s) => (s && s.maxHeight !== undefined ? (s.maxHeight as number | string) : acc),
    undefined,
  );
}

describe.each([30, 3])('crop picker with %i crops', (count) => {
  it('keeps the title outside a height-capped ScrollView that holds every option row', () => {
    const t = render(form(count, 2));
    const crop = modals(t)[0]!;
    const sv = scrollViews(crop);
    expect(sv).toHaveLength(1);

    const cap = maxHeightOf(sv[0]!);
    expect(typeof cap).toBe('number');
    expect(cap as number).toBeGreaterThan(0);
    expect(cap as number).toBeLessThan(WINDOW_HEIGHT);

    expect(sv[0]!.props.showsVerticalScrollIndicator).toBe(true);
    expect(sv[0]!.props.keyboardShouldPersistTaps).toBe('handled');

    // all rows inside the scroller; title is not
    expect(text(sv[0]!)).toContain(`Crop ${count - 1}`);
    expect(text(sv[0]!)).toContain('Crop 0');
    expect(text(sv[0]!)).not.toContain(nt('picker.selectCrop'));
    expect(text(crop)).toContain(nt('picker.selectCrop'));
  });

  it('does not force a height (panel hugs short lists)', () => {
    const t = render(form(count, 2));
    const sv = scrollViews(modals(t)[0]!)[0]!;
    const flat = ([] as unknown[]).concat(sv.props.style).flat(Infinity as 1) as Array<Record<string, unknown>>;
    expect(flat.some((s) => s && (s.height !== undefined || s.flex !== undefined))).toBe(false);
  });
});

describe('picker selection behaviour', () => {
  it('tapping a crop row still calls form.selectCrop with that crop', () => {
    const f = form(30, 2);
    const t = render(f);
    const sv = scrollViews(modals(t)[0]!)[0]!;
    const rows = sv.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(rows).toHaveLength(30);
    act(() => rows[29]!.props.onPress());
    expect(f.selectCrop).toHaveBeenCalledWith({ id: 'c29', name: 'Crop 29' });
  });

  it('zone picker rows are inside a capped ScrollView, title outside, and select via form.selectZone', () => {
    const f = form(3, 25);
    const t = render(f);
    const zone = modals(t)[2]!;
    const sv = scrollViews(zone);
    expect(sv).toHaveLength(1);
    expect(typeof maxHeightOf(sv[0]!)).toBe('number');
    expect(text(sv[0]!)).not.toContain(nt('picker.selectZone'));
    expect(text(zone)).toContain(nt('picker.selectZone'));
    const rows = sv[0]!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(rows).toHaveLength(25);
    act(() => rows[24]!.props.onPress());
    expect(f.selectZone).toHaveBeenCalledWith({ id: 'p24', name: 'Zone 24', areaAcres: null });
  });

  it('unit picker uses the same capped ScrollView and still sets the unit', () => {
    const f = form(3, 2);
    const t = render(f);
    const unit = modals(t)[1]!;
    const sv = scrollViews(unit);
    expect(sv).toHaveLength(1);
    expect(typeof maxHeightOf(sv[0]!)).toBe('number');
    const rows = sv[0]!.findAll((n) => (n.type as unknown) === 'TouchableOpacity');
    expect(rows.length).toBeGreaterThan(0);
    act(() => rows[0]!.props.onPress());
    expect(f.set).toHaveBeenCalledWith(expect.objectContaining({ showUnitPicker: false }));
  });
});
